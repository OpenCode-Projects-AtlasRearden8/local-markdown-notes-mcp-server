import { access, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { dailyNotePath, isValidDateString, localDateString, type ServerConfig } from "./config.js";
import { NoteError } from "./errors.js";
import {
  aliasesFromFrontmatter,
  displayTitle,
  ensureTrailingNewline,
  extractLinks,
  extractTags,
  normalizeTag,
  normalizeTags,
  parseMarkdown,
  resolveLink,
  serializeMarkdown,
  tagsFromFrontmatter,
  type LinkIndexEntry,
  type LinkResolution,
  type ParsedLink,
  type ParsedMarkdown,
} from "./markdown.js";
import {
  isMarkdownPath,
  normalizeNotePath,
  prepareWritableNotePath,
  resolveExistingNotePath,
  toPosixRelative,
} from "./paths.js";

const SKIPPED_DIRECTORIES = new Set([".git", ".obsidian", ".trash", "node_modules"]);

export interface Note {
  path: string;
  absolutePath: string;
  title: string;
  aliases: string[];
  tags: string[];
  body: string;
  raw: string;
  frontmatter: Record<string, unknown>;
  modifiedAt: string;
  sizeBytes: number;
  parseError?: string;
  links: ParsedLink[];
}

export interface NoteSummary {
  path: string;
  title: string;
  tags: string[];
  modified_at: string;
  size_bytes: number;
}

export interface ResolvedLink {
  kind: "wiki" | "markdown";
  raw: string;
  target: string;
  label?: string;
  line: number;
  context: string;
  status: LinkResolution["status"];
  resolved_path?: string;
  candidates?: string[];
}

export interface Backlink {
  source_path: string;
  source_title: string;
  link_text: string;
  label?: string;
  line: number;
  context: string;
}

export interface SearchResult extends NoteSummary {
  score: number;
  snippet: string;
}

interface NoteIndex {
  notes: Note[];
  byPath: Map<string, LinkIndexEntry>;
  titleIndex: Map<string, string[]>;
  aliasIndex: Map<string, string[]>;
  stemIndex: Map<string, string[]>;
}

export interface SearchOptions {
  query: string;
  tags?: string[];
  limit?: number;
  snippetChars?: number;
}

export interface ListOptions {
  tags?: string[];
  limit?: number;
  offset?: number;
  sort?: "updated" | "title" | "path";
}

export interface CreateOptions {
  path: string;
  content: string;
  title?: string;
  tags?: string[];
  overwrite?: boolean;
}

export interface UpdateTagsOptions {
  path: string;
  mode: "add" | "remove" | "replace";
  tags: string[];
}

export interface LinkOptions {
  sourcePath: string;
  targetPath: string;
  label?: string;
}

function addToIndex(index: Map<string, string[]>, key: string, value: string): void {
  const normalized = key.trim().toLowerCase();
  if (!normalized) {
    return;
  }
  const existing = index.get(normalized);
  if (existing) {
    if (!existing.includes(value)) {
      existing.push(value);
    }
  } else {
    index.set(normalized, [value]);
  }
}

function createIndex(notes: Note[]): NoteIndex {
  const byPath = new Map<string, LinkIndexEntry>();
  const titleIndex = new Map<string, string[]>();
  const aliasIndex = new Map<string, string[]>();
  const stemIndex = new Map<string, string[]>();

  for (const note of notes) {
    byPath.set(note.path, {
      path: note.path,
      title: note.title,
      aliases: note.aliases,
      linkCount: note.links.length,
    });
    addToIndex(titleIndex, note.title, note.path);
    const stem = path.posix.basename(note.path, path.posix.extname(note.path));
    addToIndex(stemIndex, stem, note.path);
    for (const alias of note.aliases) {
      addToIndex(aliasIndex, alias, note.path);
    }
  }

  return { notes, byPath, titleIndex, aliasIndex, stemIndex };
}

function summary(note: Note): NoteSummary {
  return {
    path: note.path,
    title: note.title,
    tags: note.tags,
    modified_at: note.modifiedAt,
    size_bytes: note.sizeBytes,
  };
}

function parseQuery(query: string): string[] {
  const tokens: string[] = [];
  for (const match of query.matchAll(/"([^"]+)"|(\S+)/g)) {
    const token = (match[1] ?? match[2] ?? "").trim().toLowerCase();
    if (token) {
      tokens.push(token);
    }
  }
  return [...new Set(tokens)].slice(0, 12);
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) {
    return 0;
  }
  let count = 0;
  let start = 0;
  for (;;) {
    const index = haystack.indexOf(needle, start);
    if (index === -1) {
      return count;
    }
    count += 1;
    start = index + needle.length;
    if (count >= 25) {
      return count;
    }
  }
}

function makeSnippet(body: string, tokens: string[], maxChars: number): string {
  const normalizedBody = body.toLowerCase();
  let bestIndex = -1;
  for (const token of tokens) {
    const index = normalizedBody.indexOf(token);
    if (index !== -1 && (bestIndex === -1 || index < bestIndex)) {
      bestIndex = index;
    }
  }

  if (bestIndex === -1) {
    const compact = body.replace(/\s+/g, " ").trim();
    return compact.length > maxChars ? `${compact.slice(0, maxChars - 1)}…` : compact;
  }

  const start = Math.max(0, bestIndex - Math.floor(maxChars / 3));
  const end = Math.min(body.length, start + maxChars);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < body.length ? "…" : "";
  const snippet = body
    .slice(start, end)
    .replace(/\s+/g, " ")
    .trim();
  return `${prefix}${snippet}${suffix}`;
}

function requireValidTags(tags: string[]): string[] {
  const normalized: string[] = [];
  for (const raw of tags) {
    const tag = normalizeTag(raw);
    if (!tag) {
      throw new NoteError(
        "INVALID_INPUT",
        `Invalid tag '${raw}'. Use letters, numbers, dots, slashes, underscores, or hyphens (no spaces).`,
      );
    }
    normalized.push(tag);
  }
  return normalizeTags(normalized);
}

function insertRelatedLink(raw: string, linkLine: string): { content: string; created: boolean } {
  const relatedHeading = /^##[ \t]+Related[ \t]*$/im.exec(raw);
  if (relatedHeading) {
    const headingEnd = raw.indexOf("\n", relatedHeading.index);
    if (headingEnd === -1) {
      return { content: `${ensureTrailingNewline(raw)}\n${linkLine}\n`, created: false };
    }
    const before = raw.slice(0, headingEnd + 1);
    const after = raw.slice(headingEnd + 1).replace(/^\n+/, "");
    const lead = before.endsWith("\n\n") ? "" : "\n";
    return {
      content: ensureTrailingNewline(
        `${before}${lead}${linkLine}\n${after ? `\n${after}` : ""}`,
      ),
      created: false,
    };
  }

  const base = ensureTrailingNewline(raw);
  return {
    content: `${base}\n## Related\n\n${linkLine}\n`,
    created: true,
  };
}

async function fileExists(absolutePath: string): Promise<boolean> {
  try {
    await access(absolutePath);
    return true;
  } catch {
    return false;
  }
}

export class NotesRepository {
  constructor(readonly config: ServerConfig) {}

  private async listMarkdownFiles(directory = this.config.notesDir): Promise<string[]> {
    const entries = await readdir(directory, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) {
          files.push(...(await this.listMarkdownFiles(absolute)));
        }
      } else if (entry.isFile() && isMarkdownPath(entry.name)) {
        files.push(absolute);
      }
    }
    return files.sort((a, b) => a.localeCompare(b));
  }

  private async buildNote(absolutePath: string): Promise<Note | undefined> {
    const info = await stat(absolutePath);
    if (info.size > this.config.maxNoteBytes) {
      return undefined;
    }
    const raw = await readFile(absolutePath, "utf8");
    const parsed = parseMarkdown(raw);
    const relativePath = toPosixRelative(this.config.notesDir, absolutePath);
    const note: Note = {
      path: relativePath,
      absolutePath,
      title: displayTitle(parsed.data, parsed.body, relativePath),
      aliases: aliasesFromFrontmatter(parsed.data),
      tags: extractTags(parsed.data, parsed.body),
      body: parsed.body,
      raw,
      frontmatter: parsed.data,
      modifiedAt: info.mtime.toISOString(),
      sizeBytes: info.size,
      links: extractLinks(parsed.body),
    };
    if (parsed.parseError) {
      note.parseError = parsed.parseError;
    }
    return note;
  }

  async loadIndex(): Promise<NoteIndex> {
    const files = await this.listMarkdownFiles();
    const notes: Note[] = [];
    for (const file of files) {
      try {
        const note = await this.buildNote(file);
        if (note) {
          notes.push(note);
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          throw error;
        }
      }
    }
    return createIndex(notes);
  }

  async getNote(notePath: string, index?: NoteIndex): Promise<Note> {
    const relativePath = normalizeNotePath(notePath);
    if (index) {
      const existing = index.notes.find((note) => note.path === relativePath);
      if (existing) {
        return existing;
      }
    }
    const absolutePath = await resolveExistingNotePath(this.config.notesDir, relativePath);
    const info = await stat(absolutePath);
    if (info.size > this.config.maxNoteBytes) {
      throw new NoteError(
        "FILE_TOO_LARGE",
        `Note exceeds MAX_NOTE_BYTES (${this.config.maxNoteBytes} bytes).`,
      );
    }
    const note = await this.buildNote(absolutePath);
    if (!note) {
      throw new NoteError("NOT_FOUND", `Note not found: ${relativePath}`);
    }
    return note;
  }

  private resolveLinks(note: Note, index: NoteIndex): ResolvedLink[] {
    return note.links.map((link) => {
      const resolution = resolveLink(
        note.path,
        link,
        index.byPath,
        index.titleIndex,
        index.aliasIndex,
        index.stemIndex,
      );
      return {
        kind: link.kind,
        raw: link.raw,
        target: link.target,
        ...(link.label ? { label: link.label } : {}),
        line: link.line,
        context: link.context,
        status: resolution.status,
        ...(resolution.path ? { resolved_path: resolution.path } : {}),
        ...(resolution.candidates ? { candidates: resolution.candidates } : {}),
      };
    });
  }

  private collectBacklinks(target: Note, index: NoteIndex): Backlink[] {
    const backlinks: Backlink[] = [];
    for (const source of index.notes) {
      for (const link of source.links) {
        const resolution = resolveLink(
          source.path,
          link,
          index.byPath,
          index.titleIndex,
          index.aliasIndex,
          index.stemIndex,
        );
        if (resolution.status === "resolved" && resolution.path === target.path) {
          backlinks.push({
            source_path: source.path,
            source_title: source.title,
            link_text: link.raw,
            ...(link.label ? { label: link.label } : {}),
            line: link.line,
            context: link.context,
          });
        }
      }
    }
    return backlinks.sort(
      (a, b) => a.source_path.localeCompare(b.source_path) || a.line - b.line,
    );
  }

  async listNotes(options: ListOptions = {}): Promise<Record<string, unknown>> {
    let notes = (await this.loadIndex()).notes;
    const tags = requireValidTags(options.tags ?? []);
    if (tags.length > 0) {
      notes = notes.filter((note) => tags.every((tag) => note.tags.includes(tag)));
    }

    const total = notes.length;
    const sort = options.sort ?? "updated";
    notes.sort((a, b) => {
      if (sort === "title") {
        return a.title.localeCompare(b.title) || a.path.localeCompare(b.path);
      }
      if (sort === "path") {
        return a.path.localeCompare(b.path);
      }
      return b.modifiedAt.localeCompare(a.modifiedAt) || a.path.localeCompare(b.path);
    });

    const offset = options.offset ?? 0;
    const limit = options.limit ?? 50;
    const page = notes.slice(offset, offset + limit).map(summary);
    return {
      total,
      offset,
      returned: page.length,
      notes: page,
    };
  }

  async searchNotes(options: SearchOptions): Promise<Record<string, unknown>> {
    const tokens = parseQuery(options.query);
    if (tokens.length === 0) {
      throw new NoteError("INVALID_INPUT", "Search query must contain at least one word.");
    }
    const tags = requireValidTags(options.tags ?? []);
    const limit = options.limit ?? 20;
    const snippetChars = options.snippetChars ?? 180;

    let notes = (await this.loadIndex()).notes;
    if (tags.length > 0) {
      notes = notes.filter((note) => tags.every((tag) => note.tags.includes(tag)));
    }

    const fullQuery = options.query.trim().toLowerCase();
    const results: SearchResult[] = [];

    for (const note of notes) {
      const title = note.title.toLowerCase();
      const noteTags = note.tags.join(" ");
      const pathText = note.path.toLowerCase();
      const body = note.body.toLowerCase();
      const haystack = `${title}\n${noteTags}\n${pathText}\n${note.aliases.join(" ").toLowerCase()}\n${body}`;
      if (!tokens.every((token) => haystack.includes(token))) {
        continue;
      }

      let score = 0;
      if (title === fullQuery) {
        score += 120;
      } else if (title.includes(fullQuery)) {
        score += 45;
      }
      if (noteTags.includes(fullQuery)) {
        score += 20;
      }
      for (const token of tokens) {
        if (title.includes(token)) {
          score += 24;
        }
        if (noteTags.includes(token)) {
          score += 10;
        }
        if (pathText.includes(token)) {
          score += 4;
        }
        score += Math.min(countOccurrences(body, token), 20) * 2;
      }

      results.push({
        ...summary(note),
        score,
        snippet: makeSnippet(note.body, tokens, snippetChars),
      });
    }

    results.sort(
      (a, b) =>
        b.score - a.score ||
        b.modified_at.localeCompare(a.modified_at) ||
        a.path.localeCompare(b.path),
    );

    return {
      query: options.query,
      tags,
      total: results.length,
      returned: Math.min(results.length, limit),
      results: results.slice(0, limit),
    };
  }

  async listTags(): Promise<Record<string, unknown>> {
    const notes = (await this.loadIndex()).notes;
    const counts = new Map<string, number>();
    for (const note of notes) {
      for (const tag of note.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    const tags = [...counts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
    return {
      total_tags: tags.length,
      total_notes: notes.length,
      tags,
    };
  }

  async readNote(notePath: string, includeLinks = true): Promise<Record<string, unknown>> {
    const index = await this.loadIndex();
    const note = await this.getNote(notePath, index);
    const base: Record<string, unknown> = {
      path: note.path,
      title: note.title,
      aliases: note.aliases,
      tags: note.tags,
      frontmatter: note.frontmatter,
      content: note.raw,
      modified_at: note.modifiedAt,
      size_bytes: note.sizeBytes,
    };
    if (note.parseError) {
      base.parse_error = note.parseError;
    }
    if (includeLinks) {
      const backlinks = this.collectBacklinks(note, index);
      base.links = this.resolveLinks(note, index);
      base.backlinks = backlinks;
      base.backlink_count = backlinks.length;
    }
    return base;
  }

  async getBacklinks(notePath: string, limit = 200): Promise<Record<string, unknown>> {
    const index = await this.loadIndex();
    const note = await this.getNote(notePath, index);
    const backlinks = this.collectBacklinks(note, index);
    return {
      path: note.path,
      title: note.title,
      total: backlinks.length,
      returned: Math.min(backlinks.length, limit),
      backlinks: backlinks.slice(0, limit),
    };
  }

  async getOutgoingLinks(notePath: string): Promise<Record<string, unknown>> {
    const index = await this.loadIndex();
    const note = await this.getNote(notePath, index);
    const links = this.resolveLinks(note, index);
    return {
      path: note.path,
      title: note.title,
      total: links.length,
      broken: links.filter((link) => link.status !== "resolved").length,
      links,
    };
  }

  async createNote(options: CreateOptions): Promise<Record<string, unknown>> {
    const relativePath = normalizeNotePath(options.path);
    const absolutePath = await prepareWritableNotePath(this.config.notesDir, relativePath);
    const exists = await fileExists(absolutePath);
    if (exists && !options.overwrite) {
      throw new NoteError(
        "ALREADY_EXISTS",
        `Note already exists: ${relativePath}. Pass overwrite=true to replace it.`,
      );
    }

    let content = options.content;
    if (Buffer.byteLength(content, "utf8") > this.config.maxNoteBytes) {
      throw new NoteError(
        "FILE_TOO_LARGE",
        `Content exceeds MAX_NOTE_BYTES (${this.config.maxNoteBytes} bytes).`,
      );
    }

    const wantsMetadata = options.title !== undefined || (options.tags?.length ?? 0) > 0;
    if (wantsMetadata) {
      const parsed = parseMarkdown(content);
      if (parsed.parseError) {
        throw new NoteError(
          "PARSE_ERROR",
          `Cannot update frontmatter because it is invalid: ${parsed.parseError}`,
        );
      }
      const data = { ...parsed.data };
      if (options.title !== undefined) {
        data.title = options.title.trim();
      }
      if (options.tags?.length) {
        data.tags = normalizeTags([
          ...tagsFromFrontmatter(data),
          ...requireValidTags(options.tags),
        ]);
      }
      content = serializeMarkdown(parsed.body, data);
    } else {
      content = ensureTrailingNewline(content);
    }

    if (Buffer.byteLength(content, "utf8") > this.config.maxNoteBytes) {
      throw new NoteError(
        "FILE_TOO_LARGE",
        `Note would exceed MAX_NOTE_BYTES (${this.config.maxNoteBytes} bytes).`,
      );
    }

    await writeFile(absolutePath, content, "utf8");
    const note = await this.getNote(relativePath);
    return {
      created: !exists,
      overwritten: exists,
      path: note.path,
      title: note.title,
      tags: note.tags,
      size_bytes: note.sizeBytes,
    };
  }

  async appendToNote(
    notePath: string,
    content: string,
  ): Promise<Record<string, unknown>> {
    const note = await this.getNote(notePath);
    if (Buffer.byteLength(content, "utf8") > this.config.maxNoteBytes) {
      throw new NoteError(
        "FILE_TOO_LARGE",
        `Content exceeds MAX_NOTE_BYTES (${this.config.maxNoteBytes} bytes).`,
      );
    }
    if (note.sizeBytes + Buffer.byteLength(content, "utf8") > this.config.maxNoteBytes) {
      throw new NoteError(
        "FILE_TOO_LARGE",
        `Appending would exceed MAX_NOTE_BYTES (${this.config.maxNoteBytes} bytes).`,
      );
    }

    const normalizedContent = content.replace(/\r\n/g, "\n").replace(/^\n+/, "");
    const separator = note.raw.endsWith("\n\n") ? "" : note.raw.endsWith("\n") ? "\n" : "\n\n";
    const updated = `${note.raw}${separator}${normalizedContent}`;
    await writeFile(note.absolutePath, ensureTrailingNewline(updated), "utf8");
    const saved = await this.getNote(notePath);
    return {
      path: saved.path,
      title: saved.title,
      appended_chars: normalizedContent.length,
      size_bytes: saved.sizeBytes,
    };
  }

  async updateTags(options: UpdateTagsOptions): Promise<Record<string, unknown>> {
    const note = await this.getNote(options.path);
    if (note.parseError) {
      throw new NoteError(
        "PARSE_ERROR",
        `Cannot update frontmatter because it is invalid: ${note.parseError}`,
      );
    }
    const requested = requireValidTags(options.tags);
    if (options.mode !== "replace" && requested.length === 0) {
      throw new NoteError("INVALID_INPUT", `At least one tag is required for mode '${options.mode}'.`);
    }
    const existing = tagsFromFrontmatter(note.frontmatter);
    let next: string[];
    if (options.mode === "add") {
      next = normalizeTags([...existing, ...requested]);
    } else if (options.mode === "remove") {
      const remove = new Set(requested);
      next = existing.filter((tag) => !remove.has(tag));
    } else {
      next = requested;
    }

    const data = { ...note.frontmatter };
    if (next.length > 0) {
      data.tags = next;
    } else {
      delete data.tags;
      delete data.tag;
    }
    const updated = serializeMarkdown(note.body, data);
    if (Buffer.byteLength(updated, "utf8") > this.config.maxNoteBytes) {
      throw new NoteError(
        "FILE_TOO_LARGE",
        `Updated note would exceed MAX_NOTE_BYTES (${this.config.maxNoteBytes} bytes).`,
      );
    }
    await writeFile(note.absolutePath, updated, "utf8");
    const saved = await this.getNote(note.path);
    return {
      path: saved.path,
      mode: options.mode,
      tags: saved.tags,
      frontmatter_tags: tagsFromFrontmatter(saved.frontmatter),
    };
  }

  async linkNotes(options: LinkOptions): Promise<Record<string, unknown>> {
    const index = await this.loadIndex();
    const source = await this.getNote(options.sourcePath, index);
    const target = await this.getNote(options.targetPath, index);
    if (source.path === target.path) {
      throw new NoteError("INVALID_INPUT", "A note cannot link to itself.");
    }

    const existingResolved = source.links.some((link) => {
      const resolution = resolveLink(
        source.path,
        link,
        index.byPath,
        index.titleIndex,
        index.aliasIndex,
        index.stemIndex,
      );
      return resolution.status === "resolved" && resolution.path === target.path;
    });
    if (existingResolved) {
      return {
        source_path: source.path,
        target_path: target.path,
        added: false,
        reason: "The source note already links to the target note.",
      };
    }

    const targetStem = path.posix.basename(target.path, path.posix.extname(target.path));
    const stemMatches = index.stemIndex.get(targetStem.toLowerCase()) ?? [];
    const reference = stemMatches.length === 1 ? targetStem : target.path.replace(/\.(?:md|markdown)$/i, "");
    if (reference.includes("|") || reference.includes("]]") || reference.includes("\n")) {
      throw new NoteError("INVALID_INPUT", "The target filename cannot be represented as a wiki link.");
    }
    const label = options.label?.trim();
    if (label && (label.includes("[[") || label.includes("]]"))) {
      throw new NoteError("INVALID_INPUT", "Link label must not contain nested wiki-link brackets.");
    }
    const linkText = label ? `[[${reference}|${label}]]` : `[[${reference}|${target.title}]]`;
    const prefixed = `- ${linkText}`;
    const { content, created } = insertRelatedLink(source.raw, prefixed);
    await writeFile(source.absolutePath, content, "utf8");

    return {
      source_path: source.path,
      target_path: target.path,
      target_title: target.title,
      link: linkText,
      added: true,
      created_related_section: created,
    };
  }

  async appendDailyNote(
    content: string,
    date: string = localDateString(),
  ): Promise<Record<string, unknown>> {
    if (!isValidDateString(date)) {
      throw new NoteError("INVALID_INPUT", `Invalid date '${date}'. Use YYYY-MM-DD.`);
    }
    if (!content.trim()) {
      throw new NoteError("INVALID_INPUT", "Daily note content must not be empty.");
    }
    if (Buffer.byteLength(content, "utf8") > this.config.maxNoteBytes) {
      throw new NoteError(
        "FILE_TOO_LARGE",
        `Content exceeds MAX_NOTE_BYTES (${this.config.maxNoteBytes} bytes).`,
      );
    }

    const relativePath = dailyNotePath(this.config, date);
    const absolutePath = await prepareWritableNotePath(this.config.notesDir, relativePath);
    const exists = await fileExists(absolutePath);
    const normalizedContent = content.replace(/\r\n/g, "\n").trim();

    if (!exists) {
      const initial = `# ${date}\n\n${normalizedContent}\n`;
      if (Buffer.byteLength(initial, "utf8") > this.config.maxNoteBytes) {
        throw new NoteError(
          "FILE_TOO_LARGE",
          `Daily note would exceed MAX_NOTE_BYTES (${this.config.maxNoteBytes} bytes).`,
        );
      }
      await writeFile(absolutePath, initial, "utf8");
    } else {
      const current = await readFile(absolutePath, "utf8");
      const separator = current.endsWith("\n\n") ? "" : current.endsWith("\n") ? "\n" : "\n\n";
      const updated = ensureTrailingNewline(`${current}${separator}${normalizedContent}`);
      if (Buffer.byteLength(updated, "utf8") > this.config.maxNoteBytes) {
        throw new NoteError(
          "FILE_TOO_LARGE",
          `Daily note would exceed MAX_NOTE_BYTES (${this.config.maxNoteBytes} bytes).`,
        );
      }
      await writeFile(absolutePath, updated, "utf8");
    }

    const note = await this.getNote(relativePath);
    return {
      date,
      path: note.path,
      created: !exists,
      title: note.title,
      size_bytes: note.sizeBytes,
    };
  }
}
