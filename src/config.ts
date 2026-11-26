import { mkdir, realpath } from "node:fs/promises";
import path from "node:path";
import { NoteError } from "./errors.js";

export interface ServerConfig {
  notesDir: string;
  dailyDir: string;
  dailyFormat: string;
  maxNoteBytes: number;
}

export const DEFAULT_DAILY_DIR = "daily";
export const DEFAULT_DAILY_FORMAT = "YYYY-MM-DD.md";
export const DEFAULT_MAX_NOTE_BYTES = 5 * 1024 * 1024;

const VALUE_FLAGS = new Set([
  "--notes-dir",
  "--daily-dir",
  "--daily-format",
  "--max-note-bytes",
]);

function assertSupportedArgs(args: string[]): void {
  for (const arg of args) {
    if (!arg.startsWith("-")) {
      continue;
    }
    const name = arg.split("=")[0] ?? arg;
    if (!VALUE_FLAGS.has(name)) {
      throw new NoteError(
        "CONFIG_ERROR",
        `Unknown option '${arg}'. Run with --help to see supported options.`,
      );
    }
  }
}

function flagValue(args: string[], name: string): string | undefined {
  const withEquals = args.find((arg) => arg.startsWith(`${name}=`));
  if (withEquals) {
    const value = withEquals.slice(name.length + 1);
    if (!value) {
      throw new NoteError("CONFIG_ERROR", `${name} requires a value.`);
    }
    return value;
  }
  const index = args.indexOf(name);
  if (index >= 0) {
    const value = args[index + 1];
    if (!value || value.startsWith("-")) {
      throw new NoteError("CONFIG_ERROR", `${name} requires a value.`);
    }
    return value;
  }
  return undefined;
}

export function validateRelativeDirectory(value: string, label: string): string {
  if (!value.trim()) {
    throw new NoteError("CONFIG_ERROR", `${label} must not be empty.`);
  }
  const normalized = value.trim().replaceAll("\\", "/");
  if (path.posix.isAbsolute(normalized) || /^[A-Za-z]:/.test(normalized)) {
    throw new NoteError("CONFIG_ERROR", `${label} must be relative to the notes folder.`);
  }
  const segments = normalized.split("/").filter((segment) => segment !== "" && segment !== ".");
  if (segments.some((segment) => segment === "..")) {
    throw new NoteError("CONFIG_ERROR", `${label} must not contain '..'.`);
  }
  return segments.length > 0 ? segments.join("/") : ".";
}

export function validateDailyFormat(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new NoteError("CONFIG_ERROR", "Daily note format must not be empty.");
  }
  if (trimmed.includes("/") || trimmed.includes("\\")) {
    throw new NoteError("CONFIG_ERROR", "Daily note format must be a filename, not a path.");
  }
  if (!trimmed.includes("YYYY-MM-DD")) {
    throw new NoteError("CONFIG_ERROR", "Daily note format must include the YYYY-MM-DD placeholder.");
  }
  if (!trimmed.endsWith(".md") && !trimmed.endsWith(".markdown")) {
    throw new NoteError("CONFIG_ERROR", "Daily note format must end in .md or .markdown.");
  }
  return trimmed;
}

export function localDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function dailyNotePath(config: ServerConfig, date: string): string {
  const filename = config.dailyFormat.replaceAll("YYYY-MM-DD", date);
  return config.dailyDir === "." ? filename : `${config.dailyDir}/${filename}`;
}

export async function loadConfig(
  args = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): Promise<ServerConfig> {
  assertSupportedArgs(args);
  const rawNotesDir =
    flagValue(args, "--notes-dir") ??
    env.NOTES_DIR ??
    "./notes";
  const rawDailyDir =
    flagValue(args, "--daily-dir") ??
    env.DAILY_NOTE_DIR ??
    DEFAULT_DAILY_DIR;
  const rawDailyFormat =
    flagValue(args, "--daily-format") ??
    env.DAILY_NOTE_FORMAT ??
    DEFAULT_DAILY_FORMAT;
  const rawMaxBytes =
    flagValue(args, "--max-note-bytes") ??
    env.MAX_NOTE_BYTES ??
    String(DEFAULT_MAX_NOTE_BYTES);

  if (!rawNotesDir.trim()) {
    throw new NoteError("CONFIG_ERROR", "Notes folder must not be empty.");
  }

  const resolvedNotesDir = path.resolve(rawNotesDir);
  await mkdir(resolvedNotesDir, { recursive: true });
  const notesDir = await realpath(resolvedNotesDir);

  const maxNoteBytes = Number(rawMaxBytes);
  if (!Number.isSafeInteger(maxNoteBytes) || maxNoteBytes < 1024) {
    throw new NoteError("CONFIG_ERROR", "MAX_NOTE_BYTES must be an integer of at least 1024.");
  }

  return {
    notesDir,
    dailyDir: validateRelativeDirectory(rawDailyDir, "Daily note folder"),
    dailyFormat: validateDailyFormat(rawDailyFormat),
    maxNoteBytes,
  };
}

export function usage(): string {
  return [
    "Local Markdown Notes MCP server (stdio)",
    "",
    "Usage:",
    "  markdown-notes-mcp [--notes-dir PATH] [--daily-dir PATH]",
    "                     [--daily-format NAME] [--max-note-bytes BYTES]",
    "",
    "Options:",
    "  --notes-dir PATH         Folder containing Markdown notes (default: ./notes)",
    "  --daily-dir PATH         Daily note folder inside NOTES_DIR (default: daily)",
    "  --daily-format NAME      Daily filename with YYYY-MM-DD (default: YYYY-MM-DD.md)",
    "  --max-note-bytes BYTES   Largest note file to index (default: 5242880)",
    "  -h, --help               Show this help",
    "  -v, --version            Show the version",
    "",
    "Environment:",
    "  NOTES_DIR         Folder containing Markdown notes (default: ./notes)",
    "  DAILY_NOTE_DIR    Daily note folder relative to NOTES_DIR (default: daily)",
    "  DAILY_NOTE_FORMAT Daily note filename; must include YYYY-MM-DD (default: YYYY-MM-DD.md)",
    "  MAX_NOTE_BYTES    Largest note file to index (default: 5242880)",
    "",
    "The server only accesses files inside NOTES_DIR and never makes network requests.",
  ].join("\n");
}
