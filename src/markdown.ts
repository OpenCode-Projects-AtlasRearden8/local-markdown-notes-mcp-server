import path from "node:path";
import matter from "gray-matter";

const WIKI_LINK_RE = /\[\[([^\]\n]+)\]\]/g;
const MARKDOWN_LINK_RE = /(!?)\[([^\]\n]*)\]\(([^)\n]+)\)/g;
const INLINE_TAG_RE = /(?<![\p{L}\p{N}_#])#([\p{L}\p{N}][\p{L}\p{N}_./-]*)/gu;
const VALID_TAG_RE = /^[\p{L}\p{N}][\p{L}\p{N}_./-]{0,63}$/u;

export interface ParsedMarkdown {
  data: Record<string, unknown>;
  body: string;
  parseError?: string;
}

export interface ParsedLink {
  kind: "wiki" | "markdown";
  raw: string;
  target: string;
  label?: string;
  line: number;
  context: string;
}

export interface LinkResolution {
  status: "resolved" | "unresolved" | "ambiguous";
  path?: string;
  candidates?: string[];
}

export interface LinkIndexEntry {
  path: string;
  title: string;
  aliases: string[];
  linkCount: number;
}

export function parseMarkdown(raw: string): ParsedMarkdown {
  try {
    const parsed = matter(raw);
    return {
      data: parsed.data ?? {},
      body: parsed.content,
    };
  } catch (error) {
    return {
      data: {},
      body: raw,
      parseError: error instanceof Error ? error.message : String(error),
    };
  }
}

export function serializeMarkdown(body: string, data: Record<string, unknown>): string {
  if (Object.keys(data).length === 0) {
    return ensureTrailingNewline(body);
  }
  return ensureTrailingNewline(matter.stringify(body, data));
}

export function ensureTrailingNewline(value: string): string {
  return value.endsWith("\n") ? value : `${value}\n`;
}

export function normalizeTag(raw: string): string | null {
  const tag = raw.trim().replace(/^#+/, "").toLowerCase();
  return VALID_TAG_RE.test(tag) ? tag : null;
}

export function normalizeTags(rawTags: Iterable<string>): string[] {
  const tags = new Set<string>();
  for (const raw of rawTags) {
    const tag = normalizeTag(raw);
    if (tag) {
      tags.add(tag);
    }
  }
  return [...tags].sort();
}

export function tagsFromFrontmatter(data: Record<string, unknown>): string[] {
  const value = data.tags ?? data.tag;
  const raw: string[] = [];
  if (typeof value === "string") {
    raw.push(...value.split(","));
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string") {
        raw.push(item);
      }
    }
  }
  return normalizeTags(raw);
}

function stripCode(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/~~~[\s\S]*?~~~/g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/`[^`\n]*`/g, (code) => code.replace(/[^\n]/g, " "));
}

export function tagsFromInline(body: string): string[] {
  const tags = new Set<string>();
  const text = stripCode(body);
  for (const match of text.matchAll(INLINE_TAG_RE)) {
    const tag = normalizeTag(match[1] ?? "");
    if (tag) {
      tags.add(tag);
    }
  }
  return [...tags].sort();
}

export function extractTags(data: Record<string, unknown>, body: string): string[] {
  return normalizeTags([...tagsFromFrontmatter(data), ...tagsFromInline(body)]);
}

function stringArray(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return [];
}

export function aliasesFromFrontmatter(data: Record<string, unknown>): string[] {
  return [...new Set([...stringArray(data.aliases), ...stringArray(data.alias)]
    .map((alias) => alias.trim())
    .filter(Boolean))];
}

export function displayTitle(
  data: Record<string, unknown>,
  body: string,
  relativePath: string,
): string {
  const frontmatterTitle = data.title;
  if (typeof frontmatterTitle === "string" && frontmatterTitle.trim()) {
    return cleanInline(frontmatterTitle.trim());
  }
  const heading = /^#[ \t]+(.+?)[ \t]*$/m.exec(stripCode(body));
  if (heading?.[1]?.trim()) {
    return cleanInline(heading[1].trim());
  }
  return path.posix.basename(relativePath, path.posix.extname(relativePath));
}

export function cleanInline(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text[i] === "\n") {
      line += 1;
    }
  }
  return line;
}

function contextAt(text: string, index: number): string {
  const start = text.lastIndexOf("\n", Math.max(0, index - 1)) + 1;
  const end = text.indexOf("\n", index);
  return text
    .slice(start, end === -1 ? text.length : end)
    .trim()
    .slice(0, 240);
}

function cleanLinkTarget(raw: string): string | undefined {
  let target = raw.trim();
  if (!target || target.startsWith("#")) {
    return undefined;
  }
  if (target.startsWith("<") && target.endsWith(">")) {
    target = target.slice(1, -1).trim();
  } else {
    target = target.split(/\s+/)[0] ?? "";
  }
  try {
    target = decodeURIComponent(target);
  } catch {
    // Keep the original value when it contains malformed percent escapes.
  }
  target = target.split("#")[0]?.split("?")[0]?.trim() ?? "";
  if (!target || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(target)) {
    return undefined;
  }
  return target;
}

export function extractLinks(body: string): ParsedLink[] {
  const text = stripCode(body);
  const links: ParsedLink[] = [];

  for (const match of text.matchAll(WIKI_LINK_RE)) {
    const inner = (match[1] ?? "").trim();
    const [targetPart, ...labelParts] = inner.split("|");
    let target = (targetPart ?? "").trim();
    if (!target || target.startsWith("#")) {
      continue;
    }
    target = target.split("#")[0]?.trim() ?? "";
    if (!target) {
      continue;
    }
    const raw = match[0];
    const label = labelParts.join("|").trim();
    const index = match.index ?? 0;
    links.push({
      kind: "wiki",
      raw,
      target,
      ...(label ? { label } : {}),
      line: lineNumberAt(text, index),
      context: contextAt(body, index),
    });
  }

  for (const match of text.matchAll(MARKDOWN_LINK_RE)) {
    if (match[1] === "!") {
      continue;
    }
    const rawTarget = match[3] ?? "";
    const target = cleanLinkTarget(rawTarget);
    if (!target || !/\.(?:md|markdown)$/i.test(target)) {
      continue;
    }
    const label = (match[2] ?? "").trim();
    const index = match.index ?? 0;
    links.push({
      kind: "markdown",
      raw: match[0],
      target,
      ...(label ? { label } : {}),
      line: lineNumberAt(text, index),
      context: contextAt(body, index),
    });
  }

  return links.sort((a, b) => a.line - b.line);
}

function pathCandidates(candidate: string): string[] {
  const normalized = candidate.trim().replaceAll("\\", "/").replace(/^\/+/, "");
  if (!normalized) {
    return [];
  }
  const extension = path.posix.extname(normalized).toLowerCase();
  if (extension === ".md" || extension === ".markdown") {
    return [normalized];
  }
  return [`${normalized}.md`, `${normalized}.markdown`];
}

export function resolveLink(
  sourcePath: string,
  link: ParsedLink,
  notesByPath: Map<string, LinkIndexEntry>,
  titleIndex: Map<string, string[]>,
  aliasIndex: Map<string, string[]>,
  stemIndex: Map<string, string[]>,
): LinkResolution {
  const candidates = new Set<string>();
  const addMatches = (matches: string[] | undefined) => {
    for (const match of matches ?? []) {
      candidates.add(match);
    }
  };

  if (link.kind === "markdown") {
    const sourceDirectory = path.posix.dirname(sourcePath);
    const rawPath = link.target.replaceAll("\\", "/");
    for (const candidate of pathCandidates(
      rawPath.startsWith("/") ? rawPath : path.posix.join(sourceDirectory, rawPath),
    )) {
      if (notesByPath.has(candidate)) {
        candidates.add(candidate);
      }
    }
  } else {
    for (const candidate of pathCandidates(link.target)) {
      if (notesByPath.has(candidate)) {
        candidates.add(candidate);
      }
    }
    const key = link.target.trim().toLowerCase();
    addMatches(titleIndex.get(key));
    addMatches(aliasIndex.get(key));
    addMatches(stemIndex.get(key));
  }

  if (candidates.size === 1) {
    const only = [...candidates][0];
    if (only) {
      return { status: "resolved", path: only };
    }
  }
  if (candidates.size > 1) {
    return { status: "ambiguous", candidates: [...candidates].sort() };
  }
  return { status: "unresolved" };
}
