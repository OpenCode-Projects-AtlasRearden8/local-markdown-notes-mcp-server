import assert from "node:assert/strict";
import test from "node:test";
import {
  TOOL_INPUT_SCHEMAS,
  appendDailyNoteInput,
  createNoteInput,
  linkNotesInput,
  notePathSchema,
  readNoteInput,
  searchNotesInput,
  tagSchema,
  updateNoteTagsInput,
} from "../src/tool-schemas.js";

test("all expected tools expose an input schema", () => {
  assert.deepEqual(Object.keys(TOOL_INPUT_SCHEMAS).sort(), [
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
});

test("search schema applies defaults and validates fields", () => {
  const parsed = searchNotesInput.parse({ query: "  local ai  " });
  assert.equal(parsed.query, "local ai");
  assert.equal(parsed.limit, 20);
  assert.equal(parsed.snippet_chars, 180);

  assert.equal(searchNotesInput.safeParse({ query: "   " }).success, false);
  assert.equal(searchNotesInput.safeParse({ query: "ai", limit: 0 }).success, false);
  assert.equal(searchNotesInput.safeParse({ query: "ai", limit: 101 }).success, false);
  assert.equal(searchNotesInput.safeParse({ query: "ai", tags: ["two words"] }).success, false);
});

test("tag schema accepts equivalent canonical forms but rejects spaces", () => {
  assert.equal(tagSchema.safeParse("ai").success, true);
  assert.equal(tagSchema.safeParse("#Local-AI").success, true);
  assert.equal(tagSchema.safeParse("reading/2026").success, true);
  assert.equal(tagSchema.safeParse("two words").success, false);
  assert.equal(tagSchema.safeParse("").success, false);
});

test("note path schema blocks absolute and traversal paths", () => {
  assert.equal(notePathSchema.safeParse("folder/note.md").success, true);
  assert.equal(notePathSchema.safeParse("folder\\note").success, true);
  assert.equal(notePathSchema.safeParse("../secret.md").success, false);
  assert.equal(notePathSchema.safeParse("folder/../../secret.md").success, false);
  assert.equal(notePathSchema.safeParse("/etc/passwd").success, false);
  assert.equal(notePathSchema.safeParse("C:\\secret.md").success, false);
});

test("create and read schemas provide safe defaults", () => {
  const created = createNoteInput.parse({ path: "inbox/idea", content: "Hello" });
  assert.equal(created.overwrite, false);

  const read = readNoteInput.parse({ path: "inbox/idea" });
  assert.equal(read.include_links, true);
});

test("tag update schema requires one of the supported modes", () => {
  assert.equal(
    updateNoteTagsInput.safeParse({ path: "note.md", tags: ["ai"] }).success,
    true,
  );
  assert.equal(
    updateNoteTagsInput.safeParse({ path: "note.md", mode: "merge", tags: ["ai"] }).success,
    false,
  );
});

test("daily note schema accepts only real calendar dates", () => {
  assert.equal(
    appendDailyNoteInput.safeParse({ content: "Entry", date: "2026-11-25" }).success,
    true,
  );
  assert.equal(
    appendDailyNoteInput.safeParse({ content: "Entry", date: "2026-02-30" }).success,
    false,
  );
  assert.equal(
    appendDailyNoteInput.safeParse({ content: "Entry", date: "11/25/2026" }).success,
    false,
  );
  assert.equal(appendDailyNoteInput.safeParse({ content: "Entry" }).success, true);
});

test("link labels cannot contain nested wiki-link brackets", () => {
  assert.equal(
    linkNotesInput.safeParse({
      source_path: "source.md",
      target_path: "target.md",
      label: "Read [[this]]",
    }).success,
    false,
  );
  assert.equal(
    linkNotesInput.safeParse({
      source_path: "source.md",
      target_path: "target.md",
      label: "Read this",
    }).success,
    true,
  );
});
