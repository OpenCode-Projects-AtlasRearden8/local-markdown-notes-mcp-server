# Status

Last verified: 2026-11-25

## What was built

A local-only stdio MCP server, written in TypeScript for Node.js 20+, for a folder of plain Markdown notes.

- 11 MCP tools: `search_notes`, `list_notes`, `read_note`, `create_note`, `append_to_note`, `update_note_tags`, `get_backlinks`, `get_outgoing_links`, `list_tags`, `link_notes`, and `append_daily_note`.
- Search across titles, aliases, tags, paths, and note bodies, with tag filters, relevance scoring, quoted phrases, and snippets.
- Tags from YAML frontmatter and inline `#hashtags`, normalized to lowercase.
- Wiki links (`[[Note]]`, `[[folder/note]]`, `[[note|label]]`) and relative Markdown links (`[label](note.md)`), including fragments, titled links, and vault-relative paths.
- Backlink collection with source path, link text, line number, and context; outgoing-link resolution with broken and ambiguous links reported.
- Cross-linking tool that inserts a link under a `## Related` heading, preserves existing content, and avoids duplicates.
- Daily notes at `daily/YYYY-MM-DD.md` by default, with a date heading on first write and safe appends afterward.
- Path confinement to `NOTES_DIR`, including rejection of absolute paths, `..` segments, unsupported extensions, and symlink escapes. Existing notes are protected from overwrite by default.
- Configurable notes folder, daily folder, daily filename, and maximum note size via CLI flags or environment variables.
- No API keys, credentials, telemetry, or outbound network calls in the server.

## Review pass changes

- Added a dedicated configuration test suite for environment loading, CLI precedence, invalid flags, unsafe folders, daily formats, dates, and size limits.
- Expanded the stdio integration test to exercise all 11 tools through a real MCP client, including successful reads, appends, tag listing, and outgoing-link inspection.
- Added coverage for aliases, Markdown fragments, titled Markdown links, ambiguous title links, existing `## Related` sections, and maximum note size.
- Tightened `link_notes` input so labels cannot create malformed nested wiki links.
- Cleaned up cross-link insertion spacing while preserving existing Related content.
- Rewrote the README with a beginner-oriented quick start, example prompts, full tool reference, search behavior, setup troubleshooting, and expanded privacy and limitation notes.
- Expanded `--help` to list every flag and supported option.

## How to run

```bash
npm install
npm run build
NOTES_DIR=/absolute/path/to/notes node dist/index.js
```

Or configure an MCP client with the absolute path to `dist/index.js` and set `NOTES_DIR`. See `README.md` for a complete client configuration example, example prompts, and note conventions.

Useful commands:

```bash
npm start          # compiled server over stdio
npm run dev        # TypeScript server with tsx
npm test           # build, schema, config, unit, and stdio integration tests
npm run typecheck  # type check only
node dist/index.js --help
```

The notes directory is created if it does not exist. MCP traffic uses stdout; startup and error messages use stderr.

## Verification results

Verified from a clean dependency install (`rm -rf node_modules dist && npm ci`):

- `npm test` - passed, 24 of 24 tests:
  - 8 tool input schema tests
  - 4 configuration tests
  - 11 notes unit tests
  - 1 end-to-end MCP stdio integration test covering all 11 tools
- `npm run typecheck` - passed with no TypeScript errors.
- Build (`npm run build`) - passed; `dist/index.js` generated with a Node shebang.
- `node dist/index.js --help` and `node dist/index.js --version` - passed.
- `npm audit` - 0 vulnerabilities.
- `npm pack --dry-run` - package contents include the compiled server, README, and LICENSE.

## Known gaps

- Each tool call rescans the notes folder. This is simple and correct for normal personal vaults, but not optimized for very large repositories.
- Search is literal substring matching with simple scoring. There is no stemming, fuzzy matching, semantic search, or persistent index.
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
