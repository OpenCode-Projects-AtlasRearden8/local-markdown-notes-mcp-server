import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import type { ServerConfig } from "../src/config.js";
import { NoteError } from "../src/errors.js";
import { NotesRepository } from "../src/notes.js";

const pendingCleanup: string[] = [];

after(async () => {
  await Promise.all(
    pendingCleanup.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

async function setup(
  maxNoteBytes = 5 * 1024 * 1024,
): Promise<{ root: string; repo: NotesRepository }> {
  const root = await mkdtemp(path.join(tmpdir(), "notes-mcp-unit-"));
  pendingCleanup.push(root);
  const config: ServerConfig = {
    notesDir: root,
    dailyDir: "daily",
    dailyFormat: "YYYY-MM-DD.md",
    maxNoteBytes,
  };
  return { root, repo: new NotesRepository(config) };
}

async function writeNote(root: string, relativePath: string, content: string): Promise<void> {
  const absolute = path.join(root, relativePath);
  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, content, "utf8");
}

function rejectsWithCode(code: string) {
  return (error: unknown) => error instanceof NoteError && error.code === code;
}

test("parses frontmatter, inline tags, titles, and searches across metadata", async () => {
  const { root, repo } = await setup();
  await writeNote(
    root,
    "ai-basics.md",
    [
      "---",
      "title: AI Without Jargon",
      "tags:",
      "  - ai",
      "  - beginners",
      "---",
      "",
      "# AI Without Jargon",
      "",
      "A friendly guide to #local-ai and [[Prompt Patterns]].",
    ].join("\n"),
  );
  await writeNote(
    root,
    "prompt-patterns.md",
    "# Prompt Patterns\n\nUseful prompts for writing and planning.\n",
  );

  const index = await repo.loadIndex();
  assert.equal(index.notes.length, 2);
  const ai = index.notes.find((note) => note.path === "ai-basics.md");
  assert.ok(ai);
  assert.equal(ai.title, "AI Without Jargon");
  assert.deepEqual(ai.tags, ["ai", "beginners", "local-ai"]);

  const search = await repo.searchNotes({
    query: "friendly local-ai",
    tags: ["ai"],
    limit: 5,
  });
  assert.equal(search.total, 1);
  const results = search.results as Array<Record<string, unknown>>;
  assert.equal(results[0]?.path, "ai-basics.md");
  assert.match(String(results[0]?.snippet), /friendly guide/);

  const phrase = await repo.searchNotes({ query: '"friendly guide"' });
  assert.equal(phrase.total, 1);

  const withoutTag = await repo.searchNotes({ query: "friendly" });
  assert.equal(withoutTag.total, 1);
  const tagFilteredOut = await repo.searchNotes({ query: "friendly", tags: ["writing"] });
  assert.equal(tagFilteredOut.total, 0);

  const tags = await repo.listTags();
  assert.equal(tags.total_tags, 3);
  const tagList = tags.tags as Array<{ tag: string; count: number }>;
  assert.deepEqual(
    tagList.find((entry) => entry.tag === "ai"),
    { tag: "ai", count: 1 },
  );
});

test("resolves wiki and relative Markdown links and reports backlinks", async () => {
  const { root, repo } = await setup();
  await writeNote(root, "second-note.md", "# Second Note\n\nTarget one.\n");
  await writeNote(root, "third.md", "# Third\n\nTarget two.\n");
  await writeNote(
    root,
    "source.md",
    "# Source\n\nSee [[Second Note]] and [Third](third.md). Also [broken](missing.md).\n",
  );

  const outgoing = await repo.getOutgoingLinks("source.md");
  assert.equal(outgoing.total, 3);
  assert.equal(outgoing.broken, 1);
  const links = outgoing.links as Array<Record<string, unknown>>;
  assert.deepEqual(
    links.map((link) => [link.target, link.status, link.resolved_path ?? null]),
    [
      ["Second Note", "resolved", "second-note.md"],
      ["third.md", "resolved", "third.md"],
      ["missing.md", "unresolved", null],
    ],
  );

  const secondBacklinks = await repo.getBacklinks("second-note.md");
  assert.equal(secondBacklinks.total, 1);
  const entries = secondBacklinks.backlinks as Array<Record<string, unknown>>;
  assert.equal(entries[0]?.source_path, "source.md");

  const thirdBacklinks = await repo.getBacklinks("third.md");
  assert.equal(thirdBacklinks.total, 1);
  assert.equal((thirdBacklinks.backlinks as Array<Record<string, unknown>>)[0]?.line, 3);
});

test("creates notes, updates frontmatter tags, appends safely, and merges metadata", async () => {
  const { root, repo } = await setup();
  const created = await repo.createNote({
    path: "projects/plan",
    content: "---\nstatus: active\n---\n\n# Plan\n\nInitial body.\n",
    title: "Launch Plan",
    tags: ["Work", "#AI"],
  });
  assert.equal(created.path, "projects/plan.md");
  assert.equal(created.title, "Launch Plan");
  assert.deepEqual(created.tags, ["ai", "work"]);

  const read = await repo.readNote("projects/plan.md");
  assert.equal(read.title, "Launch Plan");
  assert.deepEqual(read.tags, ["ai", "work"]);
  const frontmatter = read.frontmatter as Record<string, unknown>;
  assert.equal(frontmatter.status, "active");

  const added = await repo.updateTags({
    path: "projects/plan.md",
    mode: "add",
    tags: ["urgent"],
  });
  assert.deepEqual(added.tags, ["ai", "urgent", "work"]);

  const removed = await repo.updateTags({
    path: "projects/plan.md",
    mode: "remove",
    tags: ["work"],
  });
  assert.deepEqual(removed.tags, ["ai", "urgent"]);

  await repo.appendToNote("projects/plan.md", "- Next step");
  const appended = await readFile(path.join(root, "projects/plan.md"), "utf8");
  assert.match(appended, /Initial body\.\n\n- Next step\n$/);

  await assert.rejects(
    () =>
      repo.createNote({
        path: "projects/plan.md",
        content: "Replacement",
      }),
    rejectsWithCode("ALREADY_EXISTS"),
  );

  const replaced = await repo.createNote({
    path: "projects/plan.md",
    content: "# Replaced\n",
    overwrite: true,
  });
  assert.equal(replaced.overwritten, true);
  assert.deepEqual(replaced.tags, []);
});

test("links notes under a Related section and is idempotent", async () => {
  const { root, repo } = await setup();
  await writeNote(root, "source.md", "# Source\n\nSome text.\n");
  await writeNote(root, "target.md", "# Target Note\n\nTarget body.\n");

  const linked = await repo.linkNotes({
    sourcePath: "source.md",
    targetPath: "target.md",
    label: "Target display",
  });
  assert.equal(linked.added, true);
  assert.equal(linked.created_related_section, true);
  assert.equal(linked.link, "[[target|Target display]]");

  const content = await readFile(path.join(root, "source.md"), "utf8");
  assert.match(content, /## Related/);
  assert.match(content, /\[\[target\|Target display\]\]/);

  const again = await repo.linkNotes({
    sourcePath: "source.md",
    targetPath: "target.md",
  });
  assert.equal(again.added, false);

  const backlinks = await repo.getBacklinks("target.md");
  assert.equal(backlinks.total, 1);
  assert.equal((backlinks.backlinks as Array<Record<string, unknown>>)[0]?.source_path, "source.md");
});

test("appends daily notes with a date heading and preserves prior entries", async () => {
  const { root, repo } = await setup();
  const first = await repo.appendDailyNote("First entry", "2026-11-25");
  assert.equal(first.path, "daily/2026-11-25.md");
  assert.equal(first.created, true);

  const second = await repo.appendDailyNote("- Second entry", "2026-11-25");
  assert.equal(second.created, false);

  const content = await readFile(path.join(root, "daily/2026-11-25.md"), "utf8");
  assert.match(content, /^# 2026-11-25\n\nFirst entry\n/);
  assert.match(content, /First entry\n\n- Second entry\n$/);

  await assert.rejects(
    () => repo.appendDailyNote("x", "2026-02-30"),
    rejectsWithCode("INVALID_INPUT"),
  );
});

test("rejects traversal, unsupported extensions, and symlink escapes", async () => {
  const { root, repo } = await setup();
  await assert.rejects(
    () => repo.createNote({ path: "../escape.md", content: "nope" }),
    rejectsWithCode("UNSAFE_PATH"),
  );
  await assert.rejects(
    () => repo.createNote({ path: "note.txt", content: "nope" }),
    rejectsWithCode("INVALID_INPUT"),
  );

  const outside = await mkdtemp(path.join(tmpdir(), "notes-mcp-outside-"));
  pendingCleanup.push(outside);
  await writeFile(path.join(outside, "secret.md"), "# Secret\n", "utf8");
  await symlink(path.join(outside, "secret.md"), path.join(root, "leak.md"));
  await assert.rejects(
    () => repo.readNote("leak.md"),
    rejectsWithCode("OUTSIDE_NOTES_DIR"),
  );

  await mkdir(path.join(outside, "dir"), { recursive: true });
  await symlink(path.join(outside, "dir"), path.join(root, "outside-dir"));
  await assert.rejects(
    () => repo.createNote({ path: "outside-dir/new.md", content: "nope" }),
    rejectsWithCode("OUTSIDE_NOTES_DIR"),
  );
});

test("resolves aliases, absolute vault paths, fragments, and titled Markdown links", async () => {
  const { root, repo } = await setup();
  await writeNote(
    root,
    "reference/real.md",
    "---\ntitle: Real Note\naliases: [Shared Alias]\n---\n\n# Real Note\n\nBody.\n",
  );
  await writeNote(root, "target.md", "# Target\n\n## Section\n\nText.\n");
  await writeNote(
    root,
    "mention.md",
    "# Mention\n\nSee [[Shared Alias]], [fragment](/target.md#section), and [titled](target.md \"Title\").\n",
  );

  const outgoing = await repo.getOutgoingLinks("mention.md");
  assert.equal(outgoing.total, 3);
  assert.equal(outgoing.broken, 0);
  const links = outgoing.links as Array<Record<string, unknown>>;
  assert.deepEqual(
    links.map((link) => [link.status, link.resolved_path]),
    [
      ["resolved", "reference/real.md"],
      ["resolved", "target.md"],
      ["resolved", "target.md"],
    ],
  );

  const aliasBacklinks = await repo.getBacklinks("reference/real.md");
  assert.equal(aliasBacklinks.total, 1);
  const targetBacklinks = await repo.getBacklinks("target.md");
  assert.equal(targetBacklinks.total, 2);

  const aliasSearch = await repo.searchNotes({ query: "shared alias" });
  assert.equal(aliasSearch.total, 2);
  assert.ok(
    (aliasSearch.results as Array<Record<string, unknown>>).some(
      (result) => result.path === "reference/real.md",
    ),
  );
});

test("reports ambiguous title links without creating false backlinks", async () => {
  const { root, repo } = await setup();
  await writeNote(root, "alpha/foo.md", "# Foo\n\nFirst.\n");
  await writeNote(root, "beta/foo.md", "# Foo\n\nSecond.\n");
  await writeNote(root, "linker.md", "# Linker\n\nSee [[Foo]].\n");

  const outgoing = await repo.getOutgoingLinks("linker.md");
  assert.equal(outgoing.broken, 1);
  const links = outgoing.links as Array<Record<string, unknown>>;
  assert.equal(links[0]?.status, "ambiguous");
  assert.deepEqual(links[0]?.candidates, ["alpha/foo.md", "beta/foo.md"]);

  assert.equal((await repo.getBacklinks("alpha/foo.md")).total, 0);
  assert.equal((await repo.getBacklinks("beta/foo.md")).total, 0);
});

test("adds links to an existing Related section without losing content", async () => {
  const { root, repo } = await setup();
  await writeNote(
    root,
    "source.md",
    "# Source\n\n## Related\n\n- [[Existing]]\n\n## Notes\n\nKeep me.\n",
  );
  await writeNote(root, "existing.md", "# Existing\n");
  await writeNote(root, "target.md", "# Target\n");

  const result = await repo.linkNotes({
    sourcePath: "source.md",
    targetPath: "target.md",
  });
  assert.equal(result.added, true);
  assert.equal(result.created_related_section, false);

  const content = await readFile(path.join(root, "source.md"), "utf8");
  assert.match(content, /## Related\n\n- \[\[target\|Target\]\]\n\n- \[\[Existing\]\]/);
  assert.match(content, /## Notes\n\nKeep me\.\n$/);
});

test("enforces the configured maximum note size", async () => {
  const { repo } = await setup(1024);
  await assert.rejects(
    () => repo.createNote({ path: "large.md", content: "x".repeat(2048) }),
    rejectsWithCode("FILE_TOO_LARGE"),
  );
});

test("lists notes with tag filters, pagination, and sorting", async () => {
  const { root, repo } = await setup();
  await writeNote(root, "b.md", "---\ntags: [alpha]\n---\n# Beta\n");
  await writeNote(root, "a.md", "---\ntags: [alpha, beta]\n---\n# Alpha\n");
  await writeNote(root, "c.md", "# Gamma\n");

  const alpha = await repo.listNotes({ tags: ["alpha"], sort: "title" });
  assert.equal(alpha.total, 2);
  const notes = alpha.notes as Array<Record<string, unknown>>;
  assert.deepEqual(notes.map((note) => note.path), ["a.md", "b.md"]);

  const page = await repo.listNotes({ sort: "path", limit: 1, offset: 1 });
  assert.equal(page.total, 3);
  assert.equal(page.returned, 1);
  assert.equal((page.notes as Array<Record<string, unknown>>)[0]?.path, "b.md");
});
