import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import {
  dailyNotePath,
  isValidDateString,
  loadConfig,
  localDateString,
  validateDailyFormat,
  validateRelativeDirectory,
} from "../src/config.js";
import { NoteError } from "../src/errors.js";

const pendingCleanup: string[] = [];

after(async () => {
  await Promise.all(
    pendingCleanup.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

async function makeNotesDir(): Promise<string> {
  const folder = await mkdtemp(path.join(tmpdir(), "notes-mcp-config-"));
  pendingCleanup.push(folder);
  return folder;
}

function isConfigError(error: unknown): boolean {
  return error instanceof NoteError && error.code === "CONFIG_ERROR";
}

test("loads notes folder and daily settings from environment", async () => {
  const notesDir = await makeNotesDir();
  const config = await loadConfig([], {
    NOTES_DIR: notesDir,
    DAILY_NOTE_DIR: "journal",
    DAILY_NOTE_FORMAT: "Day-YYYY-MM-DD.md",
    MAX_NOTE_BYTES: "2048",
  });
  assert.equal(config.notesDir, path.resolve(notesDir));
  assert.equal(config.dailyDir, "journal");
  assert.equal(config.dailyFormat, "Day-YYYY-MM-DD.md");
  assert.equal(config.maxNoteBytes, 2048);
  assert.equal(dailyNotePath(config, "2026-11-25"), "journal/Day-2026-11-25.md");
});

test("command-line flags override environment values", async () => {
  const notesDir = await makeNotesDir();
  const config = await loadConfig(
    [
      `--notes-dir=${notesDir}`,
      "--daily-dir",
      "inbox",
      "--daily-format=YYYY-MM-DD.markdown",
      "--max-note-bytes",
      "4096",
    ],
    {
      NOTES_DIR: "/ignored",
      DAILY_NOTE_DIR: "ignored",
      DAILY_NOTE_FORMAT: "ignored.md",
      MAX_NOTE_BYTES: "999999",
    },
  );
  assert.equal(config.notesDir, path.resolve(notesDir));
  assert.equal(config.dailyDir, "inbox");
  assert.equal(config.dailyFormat, "YYYY-MM-DD.markdown");
  assert.equal(config.maxNoteBytes, 4096);
});

test("rejects unknown flags, missing values, and unsafe configuration", async () => {
  const notesDir = await makeNotesDir();
  await assert.rejects(
    () => loadConfig(["--wat"], { NOTES_DIR: notesDir }),
    isConfigError,
  );
  await assert.rejects(
    () => loadConfig(["--notes-dir"], { NOTES_DIR: notesDir }),
    isConfigError,
  );
  await assert.rejects(
    () => loadConfig([], { NOTES_DIR: notesDir, DAILY_NOTE_DIR: "../outside" }),
    isConfigError,
  );
  await assert.rejects(
    () => loadConfig([], { NOTES_DIR: notesDir, DAILY_NOTE_DIR: "/absolute" }),
    isConfigError,
  );
  await assert.rejects(
    () => loadConfig([], { NOTES_DIR: notesDir, DAILY_NOTE_FORMAT: "daily.md" }),
    isConfigError,
  );
  await assert.rejects(
    () => loadConfig([], { NOTES_DIR: notesDir, MAX_NOTE_BYTES: "12" }),
    isConfigError,
  );
});

test("validates daily paths, formats, dates, and local date formatting", () => {
  assert.equal(validateRelativeDirectory(".", "Daily folder"), ".");
  assert.equal(validateRelativeDirectory("notes\\daily", "Daily folder"), "notes/daily");
  assert.equal(validateDailyFormat("YYYY-MM-DD.md"), "YYYY-MM-DD.md");

  assert.equal(isValidDateString("2026-11-25"), true);
  assert.equal(isValidDateString("2028-02-29"), true);
  assert.equal(isValidDateString("2026-02-29"), false);
  assert.equal(isValidDateString("2026-13-01"), false);
  assert.equal(localDateString(new Date(2026, 10, 25)), "2026-11-25");
});
