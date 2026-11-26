import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

function parseToolResult(result: CallToolResult): Record<string, unknown> {
  assert.notEqual(result.isError, true, textOf(result));
  const first = result.content[0];
  assert.ok(first);
  assert.equal(first.type, "text");
  if (first.type !== "text") {
    throw new Error("Expected text tool result.");
  }
  return JSON.parse(first.text) as Record<string, unknown>;
}

function textOf(result: CallToolResult): string {
  return result.content
    .filter((item) => item.type === "text")
    .map((item) => (item.type === "text" ? item.text : ""))
    .join("\n");
}

test("stdio server lists tools and completes a note workflow", async (t) => {
  const notesDir = await mkdtemp(path.join(tmpdir(), "notes-mcp-stdio-"));
  const client = new Client({ name: "notes-mcp-test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve("dist/index.js")],
    cwd: process.cwd(),
    env: {
      ...process.env,
      NOTES_DIR: notesDir,
      DAILY_NOTE_DIR: "journal",
      DAILY_NOTE_FORMAT: "YYYY-MM-DD.md",
    },
    stderr: "pipe",
  });

  t.after(async () => {
    await client.close();
    await rm(notesDir, { recursive: true, force: true });
  });

  await client.connect(transport);

  const listing = await client.listTools();
  const names = listing.tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, [
    "append_daily_note",
    "append_to_note",
    "create_note",
    "get_backlinks",
    "get_outgoing_links",
    "link_notes",
    "list_notes",
    "list_tags",
    "read_note",
    "search_notes",
    "update_note_tags",
  ]);

  const searchTool = listing.tools.find((tool) => tool.name === "search_notes");
  assert.ok(searchTool);
  const searchProperties = searchTool.inputSchema.properties as Record<string, unknown>;
  assert.deepEqual(Object.keys(searchProperties).sort(), [
    "limit",
    "query",
    "snippet_chars",
    "tags",
  ]);
  assert.deepEqual(searchTool.inputSchema.required, ["query"]);

  const created = parseToolResult(
    await client.callTool({
      name: "create_note",
      arguments: {
        path: "inbox/first-note",
        content: "# First Note\n\nA friendly intro. #welcome",
        title: "First Note",
        tags: ["demo"],
      },
    }),
  );
  assert.equal(created.path, "inbox/first-note.md");

  parseToolResult(
    await client.callTool({
      name: "create_note",
      arguments: {
        path: "target",
        content: "# Target Note\n\nCross-link target.\n",
      },
    }),
  );

  const search = parseToolResult(
    await client.callTool({
      name: "search_notes",
      arguments: { query: "friendly", tags: ["demo"] },
    }),
  );
  assert.equal(search.total, 1);
  assert.equal((search.results as Array<Record<string, unknown>>)[0]?.path, "inbox/first-note.md");

  const listed = parseToolResult(
    await client.callTool({
      name: "list_notes",
      arguments: { tags: ["demo"], sort: "title" },
    }),
  );
  assert.equal(listed.total, 1);
  assert.equal((listed.notes as Array<Record<string, unknown>>)[0]?.path, "inbox/first-note.md");

  const linked = parseToolResult(
    await client.callTool({
      name: "link_notes",
      arguments: {
        source_path: "inbox/first-note.md",
        target_path: "target.md",
        label: "the target",
      },
    }),
  );
  assert.equal(linked.added, true);

  const backlinks = parseToolResult(
    await client.callTool({
      name: "get_backlinks",
      arguments: { path: "target.md" },
    }),
  );
  assert.equal(backlinks.total, 1);
  assert.equal(
    (backlinks.backlinks as Array<Record<string, unknown>>)[0]?.source_path,
    "inbox/first-note.md",
  );

  const outgoing = parseToolResult(
    await client.callTool({
      name: "get_outgoing_links",
      arguments: { path: "inbox/first-note.md" },
    }),
  );
  assert.equal(outgoing.total, 1);
  assert.equal(outgoing.broken, 0);
  assert.equal(
    (outgoing.links as Array<Record<string, unknown>>)[0]?.resolved_path,
    "target.md",
  );

  const read = parseToolResult(
    await client.callTool({
      name: "read_note",
      arguments: { path: "inbox/first-note.md" },
    }),
  );
  assert.equal(read.path, "inbox/first-note.md");
  assert.match(String(read.content), /# First Note/);
  assert.equal(read.backlink_count, 0);
  assert.equal((read.links as Array<Record<string, unknown>>).length, 1);

  const appended = parseToolResult(
    await client.callTool({
      name: "append_to_note",
      arguments: { path: "inbox/first-note.md", content: "- Follow-up note" },
    }),
  );
  assert.equal(appended.path, "inbox/first-note.md");
  const appendedContent = await readFile(
    path.join(notesDir, "inbox/first-note.md"),
    "utf8",
  );
  assert.match(appendedContent, /- Follow-up note\n$/);

  const tagUpdate = parseToolResult(
    await client.callTool({
      name: "update_note_tags",
      arguments: { path: "inbox/first-note.md", mode: "add", tags: ["important"] },
    }),
  );
  assert.deepEqual(tagUpdate.tags, ["demo", "important", "welcome"]);

  const allTags = parseToolResult(
    await client.callTool({ name: "list_tags", arguments: {} }),
  );
  const tagEntries = allTags.tags as Array<{ tag: string; count: number }>;
  assert.deepEqual(
    tagEntries.filter((entry) => ["demo", "important", "welcome"].includes(entry.tag))
      .map((entry) => entry.tag),
    ["demo", "important", "welcome"],
  );

  const daily = parseToolResult(
    await client.callTool({
      name: "append_daily_note",
      arguments: { content: "- Integration entry", date: "2026-11-25" },
    }),
  );
  assert.equal(daily.path, "journal/2026-11-25.md");
  assert.equal(daily.created, true);

  const dailyContent = await readFile(
    path.join(notesDir, "journal/2026-11-25.md"),
    "utf8",
  );
  assert.match(dailyContent, /^# 2026-11-25\n\n- Integration entry\n$/);

  const missing = await client.callTool({
    name: "read_note",
    arguments: { path: "does-not-exist.md" },
  });
  assert.equal(missing.isError, true);
  assert.match(textOf(missing), /Note not found/);

  const unsafe = await client.callTool({
    name: "create_note",
    arguments: { path: "../escape.md", content: "nope" },
  });
  assert.equal(unsafe.isError, true);
  assert.match(textOf(unsafe), /relative|\.\./);
});
