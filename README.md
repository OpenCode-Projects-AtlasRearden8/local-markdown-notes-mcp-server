# Local Markdown Notes MCP Server

A local-first [Model Context Protocol](https://modelcontextprotocol.io) server that turns a folder of plain Markdown notes into a searchable, taggable, cross-linked knowledge base for AI assistants.

Built by **Asdale Dynamics, LLC** for practical, beginner-friendly, local AI workflows. No API keys. No cloud service. No telemetry. Just your notes.

## Why this exists

Most note tools are either locked inside a proprietary app or require a cloud account. This server keeps a normal folder of Markdown files as the source of truth and exposes small, well-described tools that an AI assistant can use safely:

- Full-text search with tags and snippets
- Frontmatter tags plus inline `#hashtags`
- Wiki links and relative Markdown links
- Backlinks and broken-link detection
- Note creation, appending, and tag edits
- Daily-note append with automatic date headings
- Path-confined writes with traversal and symlink protection

It works with any MCP-capable client that can launch a local stdio server.

## Requirements

- Node.js 20 or newer
- A folder of Markdown notes (the server creates it if needed)

## Install and build

From this folder:

```bash
npm install
npm run build
```

The compiled entry point is `dist/index.js`.

## Configure your MCP client

Add a local stdio server entry that points at the built file and your notes folder. For example:

```json
{
  "mcpServers": {
    "markdown-notes": {
      "command": "node",
      "args": ["/absolute/path/to/local-markdown-notes-mcp-server/dist/index.js"],
      "env": {
        "NOTES_DIR": "/absolute/path/to/your/notes",
        "DAILY_NOTE_DIR": "daily",
        "DAILY_NOTE_FORMAT": "YYYY-MM-DD.md"
      }
    }
  }
}
```

You can also pass the folder on the command line:

```bash
node dist/index.js --notes-dir /absolute/path/to/your/notes
```

The server uses stdin/stdout for MCP messages. Status and startup messages go to stderr.

## Configuration

| Setting | CLI flag | Environment variable | Default |
| --- | --- | --- | --- |
| Notes folder | `--notes-dir` | `NOTES_DIR` | `./notes` |
| Daily-note folder | `--daily-dir` | `DAILY_NOTE_DIR` | `daily` |
| Daily-note filename | `--daily-format` | `DAILY_NOTE_FORMAT` | `YYYY-MM-DD.md` |
| Maximum note size | `--max-note-bytes` | `MAX_NOTE_BYTES` | `5242880` (5 MiB) |

The daily folder is relative to the notes folder. The daily filename must contain `YYYY-MM-DD` and end in `.md` or `.markdown`.

Run `node dist/index.js --help` for a quick reference.

## Tools

All tools return JSON in a text content block.

| Tool | Purpose |
| --- | --- |
| `search_notes` | Search titles, aliases, tags, paths, and body text. Every query word must match; quoted phrases work. |
| `list_notes` | Browse notes with tag filters, pagination, and sorting. |
| `read_note` | Read raw Markdown, frontmatter, tags, aliases, outgoing links, and backlinks. |
| `create_note` | Create a note, optionally with title and tags. Nested folders are created automatically. |
| `append_to_note` | Append Markdown to an existing note after a blank line. |
| `update_note_tags` | Add, remove, or replace frontmatter tags. |
| `get_backlinks` | Find notes that link to a note, including line numbers and context. |
| `get_outgoing_links` | Inspect resolved, ambiguous, and broken links from a note. |
| `list_tags` | List all tags with per-tag note counts. |
| `link_notes` | Add a cross-link under a `## Related` section; safe to call repeatedly. |
| `append_daily_note` | Append to a dated note, creating it with a date heading when needed. |

## Note conventions

### Paths

Tool paths are relative to `NOTES_DIR`, such as `projects/launch.md`. The `.md` extension is optional. Absolute paths, `..` segments, unsupported extensions, and symlink escapes are rejected.

### Title, tags, and aliases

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

Titles come from frontmatter `title`, then the first `# Heading`, then the filename. Tags are merged from frontmatter `tags` and inline `#hashtags`, normalized to lowercase, and sorted. Tag filtering requires every supplied tag.

### Cross-links

Both styles are indexed:

```markdown
See [[A Friendly Guide to Local AI]] for the overview.
See [the guide](guides/local-ai.md) for the file.
```

Wiki links resolve by relative path, title, alias, or unique filename. Backlinks include the source note, link text, line number, and surrounding context.

### Daily notes

`append_daily_note` writes to `DAILY_NOTE_DIR/YYYY-MM-DD.md` by default. The first entry creates:

```markdown
# 2026-11-25

- First entry
```

Later entries are appended to the same file. Pass `date` to backfill a specific day.

## Local-first safety

- All reads and writes are confined to `NOTES_DIR`.
- Path traversal and symlink escapes are rejected.
- `create_note` does not overwrite existing notes unless `overwrite: true` is supplied.
- Note size is capped by `MAX_NOTE_BYTES`.
- The server makes no outbound network requests and stores no credentials.
- Error messages are returned as MCP tool errors; startup errors go to stderr.

## Development

```bash
npm test          # builds, then runs schema, unit, and stdio integration tests
npm run typecheck # TypeScript type check without emitting
npm start         # run the compiled server
npm run dev       # run TypeScript directly with tsx
```

Test coverage includes tool input schemas, Markdown parsing, tag edits, search, backlinks, daily notes, path safety, and a full MCP client/server session over stdio using a temporary notes folder.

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
  notes.test.ts    Unit tests for note behavior
  schemas.test.ts  Tool schema tests
  stdio.test.ts    End-to-end MCP stdio test
```

## Known limitations

- The notes folder is rescanned for each tool call. This is reliable for typical personal vaults but is not designed for very large repositories.
- Search is literal substring matching with simple ranking; there is no stemming, fuzzy matching, or semantic search.
- There are no delete, rename, or move tools.
- Frontmatter is rewritten using YAML serialization when tags are edited. Key order and comments in frontmatter may change.
- Backlink resolution is deterministic and flags ambiguous title matches rather than guessing.

See [STATUS.md](STATUS.md) for the current verification record.

## License

MIT. Copyright (c) 2026 Asdale Dynamics, LLC. See [LICENSE](LICENSE).
