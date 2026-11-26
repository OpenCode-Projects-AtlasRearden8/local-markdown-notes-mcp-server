# Local Markdown Notes MCP Server

A local-first [Model Context Protocol](https://modelcontextprotocol.io) server that turns a folder of plain Markdown notes into a searchable, taggable, cross-linked knowledge base for AI assistants.

Built by **Asdale Dynamics, LLC** for practical, beginner-friendly, local AI workflows. Your notes stay in ordinary `.md` files. No account, API key, cloud service, telemetry, or outbound network request is required.

## What you get

- Search titles, aliases, tags, paths, and note bodies with snippets and simple ranking
- Tags from YAML frontmatter and inline `#hashtags`
- Wiki links and relative Markdown links
- Backlinks, broken-link checks, and ambiguous-link reporting
- Safe note creation, appending, and frontmatter tag edits
- Cross-linking that adds a link under `## Related` without creating duplicates
- Daily notes with automatic date headings and append support
- Confined file access with traversal and symlink-escape protection
- Schema tests, unit tests, and an end-to-end MCP stdio integration test

It works with any MCP-capable client that can launch a local stdio server.

## Requirements

- Node.js 20 or newer
- A folder of Markdown notes (created automatically if missing)
- An MCP client that supports local stdio servers

## Quick start

1. Install dependencies and build the server:

   ```bash
   npm install
   npm run build
   ```

2. Add a server entry to your MCP client. Use absolute paths:

   ```json
   {
     "mcpServers": {
       "markdown-notes": {
         "command": "node",
         "args": ["/absolute/path/to/local-markdown-notes-mcp-server/dist/index.js"],
         "env": {
           "NOTES_DIR": "/absolute/path/to/your/notes"
         }
       }
     }
   }
   ```

   Client configuration formats vary. Keep the same command, arguments, and environment mapping in whatever shape your client expects, then restart the client.

3. Ask your assistant something like:

   - "List my notes, newest first."
   - "Search my notes for local AI and summarize the top three."
   - "Create a note at guides/mcp-basics titled MCP Basics, tagged ai and beginners."
   - "Link my MCP basics note to my local AI guide."
   - "Append this to today's daily note: finished the first draft."
   - "What links to my MCP basics note?"

4. Confirm the setup by asking the assistant to run `list_notes` or `list_tags`. If no tools appear, see [Troubleshooting](#troubleshooting).

You can also run the server directly for a quick check:

```bash
NOTES_DIR=/absolute/path/to/your/notes node dist/index.js --help
```

The server uses stdin/stdout for MCP messages. Startup and error messages go to stderr.

## Configuration

Command-line flags take precedence over environment variables. Relative paths are resolved from the folder where the server starts.

| Setting | CLI flag | Environment variable | Default |
| --- | --- | --- | --- |
| Notes folder | `--notes-dir` | `NOTES_DIR` | `./notes` |
| Daily-note folder | `--daily-dir` | `DAILY_NOTE_DIR` | `daily` |
| Daily-note filename | `--daily-format` | `DAILY_NOTE_FORMAT` | `YYYY-MM-DD.md` |
| Maximum note size | `--max-note-bytes` | `MAX_NOTE_BYTES` | `5242880` (5 MiB) |

The daily folder is relative to the notes folder. The daily filename must contain `YYYY-MM-DD` and end in `.md` or `.markdown`. `MAX_NOTE_BYTES` must be at least 1024.

Run `node dist/index.js --help` for a short command-line reference.

## Tool reference

All tools return JSON in a text content block. Paths are relative to `NOTES_DIR`; the `.md` extension is optional.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `search_notes` | Required: `query`<br>Optional: `tags`, `limit` (20), `snippet_chars` (180) | Literal full-text search with tag filtering, relevance scoring, and snippets. All query terms and all supplied tags must match. |
| `list_notes` | Optional: `tags`, `limit` (50), `offset` (0), `sort` (`updated`, `title`, `path`) | Browse notes with pagination and sorting. |
| `read_note` | Required: `path`<br>Optional: `include_links` (true) | Read raw Markdown, frontmatter, tags, aliases, outgoing links, and backlinks. |
| `create_note` | Required: `path`, `content`<br>Optional: `title`, `tags`, `overwrite` (false) | Create a note and nested folders. Existing notes are protected unless `overwrite` is true. |
| `append_to_note` | Required: `path`, `content` | Append Markdown after a blank line. The note must already exist. |
| `update_note_tags` | Required: `path`, `tags`<br>Optional: `mode` (`add`, `remove`, `replace`) | Change frontmatter tags. Inline `#hashtags` are preserved and still reported. |
| `get_backlinks` | Required: `path`<br>Optional: `limit` (200) | Find notes linking here, with source path, link text, line number, and context. |
| `get_outgoing_links` | Required: `path` | Inspect resolved, ambiguous, and broken links from a note. |
| `list_tags` | None | List every tag with the number of notes using it. |
| `link_notes` | Required: `source_path`, `target_path`<br>Optional: `label` | Add a wiki link under a `## Related` section. Repeated calls do not add duplicates. |
| `append_daily_note` | Required: `content`<br>Optional: `date` (`YYYY-MM-DD`) | Append to a dated daily note, creating it with a date heading when needed. |

### Search behavior

- Search is case-insensitive.
- Unquoted words are combined with AND: every word must appear somewhere in the note.
- Quoted text is treated as one literal phrase.
- Tag filters are also combined with AND.
- Title and tag matches score higher than body matches.
- Results include a short snippet around the first body match.
- This is intentionally simple, local substring search. It does not use embeddings or send notes anywhere.

## Note conventions

### Paths

Use paths such as `projects/launch.md` or `daily/2026-11-25.md`. Absolute paths, `..` segments, unsupported extensions, and symlink escapes are rejected.

### Titles, tags, and aliases

```markdown
---
title: A Friendly Guide to Local AI
tags:
  - ai
  - beginners
aliases:
  - Local AI Guide
---

# A Friendly Guide to Local AI

This note also has an inline #local-ai tag.
```

Titles come from frontmatter `title`, then the first `# Heading`, then the filename. Tags are merged from frontmatter `tags` and inline `#hashtags`, normalized to lowercase, and sorted. Tag names may use letters, numbers, dots, slashes, underscores, and hyphens, but not spaces.

`aliases` can be a string or a list. Aliases work in wiki links and search.

### Cross-links and backlinks

Both link styles are indexed:

```markdown
See [[A Friendly Guide to Local AI]] for the overview.
See [the guide](guides/local-ai.md) for the file.
```

Wiki links resolve by relative path, title, alias, or unique filename. Relative Markdown links resolve from the source note's folder. `[[Note#Heading]]` and `[label](note.md#section)` link to the note; the heading fragment is used for display but not backlink identity.

`get_backlinks` returns each linking note with the link text, line number, and surrounding line. `get_outgoing_links` marks each link as `resolved`, `unresolved`, or `ambiguous`. Ambiguous title matches are reported instead of guessed.

`link_notes` adds a display-friendly wiki link under `## Related`, creating that section if needed:

```markdown
## Related

- [[target|Target Note]]
```

### Daily notes

`append_daily_note` writes to `DAILY_NOTE_DIR/YYYY-MM-DD.md` by default. The first entry creates:

```markdown
# 2026-11-25

- First entry
```

Later entries are appended to the same file. Omit `date` to use the local date, or pass a specific `YYYY-MM-DD` date to backfill.

## Local-first safety and privacy

- All reads and writes are confined to `NOTES_DIR`.
- Path traversal and symlink escapes are rejected.
- Writes require a safe existing parent or create one inside the notes folder.
- `create_note` does not overwrite existing notes unless explicitly requested.
- Note size is capped during indexing, creation, appending, tag edits, and daily-note writes.
- The server stores no credentials and makes no outbound network calls.
- MCP tool errors are returned to the client; startup errors go to stderr.
- The notes folder remains portable Markdown. Removing the server does not lock your notes in a database.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| The client does not list the tools | Confirm `npm run build` completed, use the absolute path to `dist/index.js`, and restart the MCP client. |
| The server starts but shows no notes | Set `NOTES_DIR` to the folder you actually want, using an absolute path. Then call `list_notes`. |
| Edits go to the wrong folder | Check whether a stale environment variable or relative path is in use. CLI flags override environment variables. |
| Daily notes are in an unexpected place | `DAILY_NOTE_DIR` is relative to `NOTES_DIR`; it is not a separate absolute root. |
| A note is missing from search | Check the extension (`.md` or `.markdown`) and whether it exceeds `MAX_NOTE_BYTES`. |
| A title link is reported as ambiguous | Rename the duplicate titles or link with a relative path such as `[[folder/note]]`. |
| The server cannot write | Make sure the user running the MCP client can create and write files in `NOTES_DIR`. |
| `npm test` fails | Use Node.js 20 or newer and run `npm ci` before testing. |

## Development

```bash
npm test          # build, then run schema, config, unit, and stdio integration tests
npm run typecheck # TypeScript type check without emitting
npm start         # run the compiled server
npm run dev       # run TypeScript directly with tsx
```

The test suite currently has 24 tests:

- Tool input schema validation and path-safety checks
- Configuration loading, CLI overrides, and validation errors
- Search, tags, aliases, link resolution, ambiguous links, and backlinks
- Note creation, overwrite protection, appending, tag edits, and size limits
- Cross-link insertion into new and existing `## Related` sections
- Daily-note creation and repeat appends
- Traversal, unsupported extension, and symlink-escape rejection
- A complete MCP client/server workflow over real stdio, covering all 11 tools

### Project layout

```text
src/
  config.ts        Environment and CLI configuration
  errors.ts        Error types and codes
  index.ts         stdio entry point
  markdown.ts      Frontmatter, tags, titles, and link parsing
  notes.ts         Notes repository and tool operations
  paths.ts         Path normalization and confinement
  server.ts        MCP tool registration
  tool-schemas.ts  Zod input schemas
test/
  config.test.ts   Configuration tests
  notes.test.ts    Note behavior and safety unit tests
  schemas.test.ts  Tool schema tests
  stdio.test.ts    End-to-end MCP stdio test
```

## Design notes and known limitations

- The notes folder is rescanned for each tool call. This is reliable for normal personal vaults, but it is not designed for very large repositories or multi-user simultaneous editing.
- Search is literal substring matching with simple ranking. There is no stemming, fuzzy matching, semantic search, or persistent index.
- There are no delete, rename, move, or bulk-operation tools.
- Frontmatter is rewritten through YAML serialization when tags are edited, so YAML comments and key ordering may change.
- Ambiguous links are reported, but there is no bulk repair workflow.
- Daily-note format accepts one filename pattern containing `YYYY-MM-DD`; extra custom subdirectory layouts are not supported.
- There is no file watcher. External changes appear on the next tool call.
- The server has no HTTP or SSE transport; it is intentionally local-only stdio.
- Verification is performed on Linux. Path handling is written for cross-platform use, but Windows and macOS are not exercised in the current test environment.

See [STATUS.md](STATUS.md) for the latest verification record.

## License

MIT. Copyright (c) 2026 Asdale Dynamics, LLC. See [LICENSE](LICENSE).
