import { mkdir, realpath } from "node:fs/promises";
import path from "node:path";
import { NoteError } from "./errors.js";

export const MARKDOWN_EXTENSIONS = new Set([".md", ".markdown"]);

export function isMarkdownPath(filePath: string): boolean {
  return MARKDOWN_EXTENSIONS.has(path.posix.extname(filePath).toLowerCase());
}

export function hasUnsafePathSegments(value: string): boolean {
  const normalized = value.replaceAll("\\", "/");
  if (path.posix.isAbsolute(normalized) || /^[A-Za-z]:/.test(normalized)) {
    return true;
  }
  return normalized
    .split("/")
    .some((segment) => segment === "..");
}

export function normalizeNotePath(input: string, appendMarkdownExtension = true): string {
  if (typeof input !== "string") {
    throw new NoteError("INVALID_INPUT", "Note path must be a string.");
  }
  const trimmed = input.trim();
  if (!trimmed) {
    throw new NoteError("INVALID_INPUT", "Note path must not be empty.");
  }
  if (trimmed.includes("\0")) {
    throw new NoteError("UNSAFE_PATH", "Note path must not contain NUL bytes.");
  }

  const slashPath = trimmed.replaceAll("\\", "/");
  if (path.posix.isAbsolute(slashPath) || /^[A-Za-z]:/.test(slashPath)) {
    throw new NoteError("UNSAFE_PATH", "Note path must be relative to the notes folder.");
  }

  const rawSegments = slashPath.split("/");
  if (rawSegments.some((segment) => segment === "..")) {
    throw new NoteError("UNSAFE_PATH", "Note path must not contain '..'.");
  }

  const segments = rawSegments.filter((segment) => segment !== "" && segment !== ".");
  if (segments.length === 0) {
    throw new NoteError("INVALID_INPUT", "Note path must point to a file.");
  }

  let relative = segments.join("/");
  if (appendMarkdownExtension) {
    const extension = path.posix.extname(relative);
    if (!extension) {
      relative += ".md";
    } else if (!MARKDOWN_EXTENSIONS.has(extension.toLowerCase())) {
      throw new NoteError(
        "INVALID_INPUT",
        "Only .md and .markdown notes are supported.",
      );
    }
  }

  if (relative.length > 512) {
    throw new NoteError("INVALID_INPUT", "Note path is too long (maximum 512 characters).");
  }
  return relative;
}

export function isWithinDirectory(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
  );
}

export async function resolveExistingNotePath(root: string, relativePath: string): Promise<string> {
  const candidate = path.resolve(root, relativePath);
  if (!isWithinDirectory(root, candidate)) {
    throw new NoteError("OUTSIDE_NOTES_DIR", "Note path resolves outside the notes folder.");
  }
  try {
    const actual = await realpath(candidate);
    if (!isWithinDirectory(root, actual)) {
      throw new NoteError("OUTSIDE_NOTES_DIR", "Note path resolves outside the notes folder.");
    }
    return actual;
  } catch (error) {
    if (error instanceof NoteError) {
      throw error;
    }
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      throw new NoteError("NOT_FOUND", `Note not found: ${relativePath}`);
    }
    throw error;
  }
}

async function assertRealParentInside(root: string, parent: string): Promise<void> {
  let current = parent;
  for (;;) {
    try {
      const actual = await realpath(current);
      if (!isWithinDirectory(root, actual)) {
        throw new NoteError("OUTSIDE_NOTES_DIR", "Note path resolves outside the notes folder.");
      }
      return;
    } catch (error) {
      if (error instanceof NoteError) {
        throw error;
      }
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
      const next = path.dirname(current);
      if (next === current) {
        throw new NoteError("UNSAFE_PATH", "Could not find a safe parent folder for the note.");
      }
      current = next;
    }
  }
}

export async function prepareWritableNotePath(
  root: string,
  relativePath: string,
): Promise<string> {
  const candidate = path.resolve(root, relativePath);
  if (!isWithinDirectory(root, candidate)) {
    throw new NoteError("OUTSIDE_NOTES_DIR", "Note path resolves outside the notes folder.");
  }

  const parent = path.dirname(candidate);
  await assertRealParentInside(root, parent);
  await mkdir(parent, { recursive: true });

  const parentActual = await realpath(parent);
  if (!isWithinDirectory(root, parentActual)) {
    throw new NoteError("OUTSIDE_NOTES_DIR", "Note path resolves outside the notes folder.");
  }

  try {
    const targetActual = await realpath(candidate);
    if (!isWithinDirectory(root, targetActual)) {
      throw new NoteError("OUTSIDE_NOTES_DIR", "Note path resolves outside the notes folder.");
    }
    return targetActual;
  } catch (error) {
    if (error instanceof NoteError) {
      throw error;
    }
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return path.join(parentActual, path.basename(candidate));
    }
    throw error;
  }
}

export function toPosixRelative(root: string, absolutePath: string): string {
  return path.relative(root, absolutePath).split(path.sep).join("/");
}
