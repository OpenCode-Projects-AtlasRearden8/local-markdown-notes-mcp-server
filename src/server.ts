import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { NotesRepository } from "./notes.js";
import {
  appendDailyNoteInput,
  appendToNoteInput,
  createNoteInput,
  getBacklinksInput,
  getOutgoingLinksInput,
  linkNotesInput,
  listNotesInput,
  listTagsInput,
  readNoteInput,
  searchNotesInput,
  updateNoteTagsInput,
} from "./tool-schemas.js";

export const SERVER_NAME = "local-markdown-notes";
export const SERVER_VERSION = "1.0.0";

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const mutating = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

function jsonResult(data: unknown): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export function createNotesServer(repo: NotesRepository): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Work only inside the configured Markdown notes folder. Use search_notes before creating notes, " +
        "use [[wiki links]] or relative Markdown links for cross-references, and use append_daily_note " +
        "for journal entries. Paths are relative to the notes folder.",
    },
  );

  server.registerTool(
    "search_notes",
    {
      title: "Search notes",
      description:
        "Search note titles, aliases, tags, paths, and body text. Every query word must match. " +
        "Results include a relevance score, matching snippet, tags, and modification time.",
      inputSchema: searchNotesInput,
      annotations: readOnly,
    },
    async (args) =>
      jsonResult(
        await repo.searchNotes({
          query: args.query,
          ...(args.tags ? { tags: args.tags } : {}),
          limit: args.limit,
          snippetChars: args.snippet_chars,
        }),
      ),
  );

  server.registerTool(
    "list_notes",
    {
      title: "List notes",
      description:
        "Browse notes with optional tag filtering. Supports pagination and sorting by newest, title, or path.",
      inputSchema: listNotesInput,
      annotations: readOnly,
    },
    async (args) =>
      jsonResult(
        await repo.listNotes({
          ...(args.tags ? { tags: args.tags } : {}),
          limit: args.limit,
          offset: args.offset,
          sort: args.sort,
        }),
      ),
  );

  server.registerTool(
    "read_note",
    {
      title: "Read note",
      description:
        "Read a note's raw Markdown, parsed frontmatter, tags, aliases, outgoing links, and backlinks.",
      inputSchema: readNoteInput,
      annotations: readOnly,
    },
    async (args) => jsonResult(await repo.readNote(args.path, args.include_links)),
  );

  server.registerTool(
    "create_note",
    {
      title: "Create note",
      description:
        "Create a Markdown note, optionally adding frontmatter title and tags. Nested folders are created " +
        "as needed. Existing notes are protected unless overwrite is true.",
      inputSchema: createNoteInput,
      annotations: mutating,
    },
    async (args) =>
      jsonResult(
        await repo.createNote({
          path: args.path,
          content: args.content,
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.tags ? { tags: args.tags } : {}),
          overwrite: args.overwrite,
        }),
      ),
  );

  server.registerTool(
    "append_to_note",
    {
      title: "Append to note",
      description:
        "Append Markdown to an existing note after a blank line. Use create_note first when the note does not exist.",
      inputSchema: appendToNoteInput,
      annotations: mutating,
    },
    async (args) => jsonResult(await repo.appendToNote(args.path, args.content)),
  );

  server.registerTool(
    "update_note_tags",
    {
      title: "Update note tags",
      description:
        "Add, remove, or replace frontmatter tags on a note. Inline #hashtags remain untouched and are " +
        "reported alongside frontmatter tags.",
      inputSchema: updateNoteTagsInput,
      annotations: mutating,
    },
    async (args) =>
      jsonResult(
        await repo.updateTags({
          path: args.path,
          mode: args.mode,
          tags: args.tags,
        }),
      ),
  );

  server.registerTool(
    "get_backlinks",
    {
      title: "Get backlinks",
      description:
        "Find notes that link to a note using [[wiki links]] or relative Markdown links. Returns the " +
        "source note, link text, line number, and surrounding context.",
      inputSchema: getBacklinksInput,
      annotations: readOnly,
    },
    async (args) => jsonResult(await repo.getBacklinks(args.path, args.limit)),
  );

  server.registerTool(
    "get_outgoing_links",
    {
      title: "Get outgoing links",
      description:
        "List links from a note and whether each resolves to an existing note. Reports ambiguous and broken links.",
      inputSchema: getOutgoingLinksInput,
      annotations: readOnly,
    },
    async (args) => jsonResult(await repo.getOutgoingLinks(args.path)),
  );

  server.registerTool(
    "list_tags",
    {
      title: "List tags",
      description: "List every tag in the notes folder with the number of notes using it.",
      inputSchema: listTagsInput,
      annotations: readOnly,
    },
    async () => jsonResult(await repo.listTags()),
  );

  server.registerTool(
    "link_notes",
    {
      title: "Link notes",
      description:
        "Add a cross-link from one note to another under a 'Related' heading. Skips the write when the link " +
        "already exists. Uses a stable filename or vault-relative wiki link.",
      inputSchema: linkNotesInput,
      annotations: mutating,
    },
    async (args) =>
      jsonResult(
        await repo.linkNotes({
          sourcePath: args.source_path,
          targetPath: args.target_path,
          ...(args.label !== undefined ? { label: args.label } : {}),
        }),
      ),
  );

  server.registerTool(
    "append_daily_note",
    {
      title: "Append to daily note",
      description:
        "Append Markdown to a dated daily note, creating it with a date heading when needed. Uses the local " +
        "date by default and the configured daily folder.",
      inputSchema: appendDailyNoteInput,
      annotations: mutating,
    },
    async (args) =>
      jsonResult(
        await repo.appendDailyNote(args.content, args.date),
      ),
  );

  return server;
}
