# Status

Last verified: 2026-11-25

## What was built

A local-only stdio MCP server, written in TypeScript for Node.js 20+, for a folder of plain Markdown notes.

- 11 MCP tools: `search_notes`, `list_notes`, `read_note`, `create_note`, `append_to_note`, `update_note_tags`, `get_backlinks`, `get_outgoing_links`, `list_tags`, `link_notes`, and `append_daily_note`.
- Search across titles, aliases, tags, paths, and note bodies, with tag filters, relevance scoring, and snippets.
- Tags from YAML frontmatter and inline `#hashtags`, normalized to lowercase.
- Wiki links (`[[Note]]`, `[[folder/note]]`, `[[note|label]]`) and relative Markdown links (`[label](note.md)`).
- Backlink collection with source path, link text, line number, and context; outgoing-link resolution with broken and ambiguous links reported.
- Cross-linking tool that inserts a link under a `## Related` heading and avoids duplicates.
- Daily notes at `daily/YYYY-MM-DD.md` by default, with a date heading on first write and safe appends afterward.
- Path confinement to `NOTES_DIR`, including rejection of absolute paths, `..` segments, unsupported extensions, and symlink escapes. Existing notes are protected from overwrite by default.
- Configurable notes folder, daily folder, daily filename, and maximum note size via CLI flags or environment variables.
- No API keys, credentials, telemetry, or outbound network calls in the server.

## How to run

```bash
npm install
npm run build
NOTES_DIR=/absolute/path/to/notes node dist/index.js
```

Or configure an MCP client with the absolute path to `dist/index.js` and set `NOTES_DIR`. See `README.md` for a complete client configuration example and the notes conventions.

Useful commands:

```bash
npm start          # compiled server over stdio
npm run dev        # TypeScript server with tsx
npm test           # build, schema tests, unit tests, stdio integration test
npm run typecheck  # type check only
node dist/index.js --help
```

The notes directory is created if it does not exist. MCP traffic uses stdout; startup and error messages use stderr.

## Verification results

Verified from a clean dependency install (`rm -rf node_modules dist && npm ci`):

- `npm test` - passed, 15 of 15 tests:
  - 7 tool input schema tests
  - 7 notes unit tests
  - 1 end-to-end MCP stdio integration test
- `npm run typecheck` - passed with no TypeScript errors.
- Build (`npm run build`) - passed; `dist/index.js` generated with a Node shebang.
- `node dist/index.js --help` and `node dist/index.js --version` - passed.
- Integration test confirmed tool discovery, JSON results, note creation, tag updates, search, cross-linking, backlinks, daily-note writes, path-traversal rejection, and not-found errors through a real stdio MCP client.
- `npm audit` - 0 vulnerabilities.
- `npm pack --dry-run` - package contents include the compiled server, README, and LICENSE.

## Known gaps

- Each tool call rescans the notes folder. This is simple and correct for normal personal vaults, but not optimized for very large repositories.
- Search is literal substring matching with simple scoring. There is no stemming, fuzzy matching, semantic search, or index persistence.
- No delete, rename, move, or bulk-operation tools.
- Tag edits rewrite frontmatter through YAML serialization, so YAML comments and ordering may change.
- Ambiguous title links are reported rather than guessed, but there is no tool to resolve or repair them in bulk.
- Daily-note format accepts one filename pattern with a `YYYY-MM-DD` placeholder; custom subdirectory layouts inside the daily folder are not supported.
- No file watcher; external edits are picked up on the next tool call.
- Automated verification ran on Linux with Node.js 20.19.2. Path handling is written for cross-platform use, but Windows and macOS were not exercised in this environment.
- The server is intentionally local-only stdio; it does not provide HTTP or SSE transports.

## Repository notes

- License: MIT, Copyright (c) 2026 Asdale Dynamics, LLC.
- Git repository initialized locally with no remote configured. Nothing is published or pushed.
