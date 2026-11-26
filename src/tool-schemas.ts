import { z } from "zod";
import { isValidDateString } from "./config.js";
import { normalizeTag } from "./markdown.js";
import { hasUnsafePathSegments } from "./paths.js";

export const notePathSchema = z
  .string()
  .trim()
  .min(1, "Note path is required.")
  .max(512, "Note path must be 512 characters or fewer.")
  .refine((value) => !hasUnsafePathSegments(value), {
    message: "Note path must be relative and must not contain '..'.",
  })
  .describe("Path relative to the notes folder, such as 'projects/launch.md'. The .md extension is optional.");

export const tagSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((value) => normalizeTag(value) !== null, {
    message: "Tags may use letters, numbers, dots, slashes, underscores, or hyphens (no spaces).",
  })
  .describe("A tag such as 'ai', 'client-work', or 'reading/2026'. Spaces are not allowed.");

export const tagsSchema = z
  .array(tagSchema)
  .max(30)
  .describe("Tags to match or apply. All supplied tags are required when filtering.");

export const searchNotesInput = z.object({
  query: z
    .string()
    .trim()
    .min(1, "Search query is required.")
    .max(300)
    .describe("Words to find. All words must appear in a note; quoted phrases are supported."),
  tags: tagsSchema.optional(),
  limit: z.number().int().min(1).max(100).default(20).describe("Maximum results to return."),
  snippet_chars: z
    .number()
    .int()
    .min(40)
    .max(400)
    .default(180)
    .describe("Approximate snippet length for each result."),
});

export const listNotesInput = z.object({
  tags: tagsSchema.optional(),
  limit: z.number().int().min(1).max(200).default(50),
  offset: z.number().int().min(0).default(0),
  sort: z
    .enum(["updated", "title", "path"])
    .default("updated")
    .describe("Sort order: newest modified, title, or path."),
});

export const readNoteInput = z.object({
  path: notePathSchema,
  include_links: z
    .boolean()
    .default(true)
    .describe("Include outgoing links and backlinks with the note content."),
});

export const createNoteInput = z.object({
  path: notePathSchema,
  content: z
    .string()
    .max(5_000_000)
    .describe("Markdown body. Existing frontmatter is preserved and merged with title/tags."),
  title: z.string().trim().min(1).max(300).optional().describe("Optional frontmatter title."),
  tags: tagsSchema.optional().describe("Tags to merge into frontmatter."),
  overwrite: z
    .boolean()
    .default(false)
    .describe("Replace an existing note. Defaults to false to prevent accidental data loss."),
});

export const appendToNoteInput = z.object({
  path: notePathSchema,
  content: z
    .string()
    .min(1, "Content to append is required.")
    .max(5_000_000)
    .describe("Markdown to append after a blank line."),
});

export const updateNoteTagsInput = z.object({
  path: notePathSchema,
  mode: z
    .enum(["add", "remove", "replace"])
    .default("add")
    .describe("Add tags, remove tags, or replace all frontmatter tags."),
  tags: tagsSchema.describe("Tags to add, remove, or use as the replacement set."),
});

export const getBacklinksInput = z.object({
  path: notePathSchema,
  limit: z.number().int().min(1).max(1000).default(200),
});

export const getOutgoingLinksInput = z.object({
  path: notePathSchema,
});

export const listTagsInput = z.object({});

export const linkNotesInput = z.object({
  source_path: notePathSchema.describe("Note that will receive the link."),
  target_path: notePathSchema.describe("Note to link to."),
  label: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine((value) => !/[\r\n]/.test(value) && !value.includes("[[") && !value.includes("]]"), {
      message: "Link label must be a single line without nested wiki-link brackets.",
    })
    .optional()
    .describe("Optional display label. Defaults to the target note title."),
});

export const appendDailyNoteInput = z.object({
  content: z
    .string()
    .min(1, "Content to append is required.")
    .max(5_000_000)
    .describe("Markdown to append to the daily note."),
  date: z
    .string()
    .refine((value) => isValidDateString(value), {
      message: "Date must be a real calendar date in YYYY-MM-DD format.",
    })
    .optional()
    .describe("Local date in YYYY-MM-DD format. Defaults to today."),
});

export const TOOL_INPUT_SCHEMAS = {
  search_notes: searchNotesInput,
  list_notes: listNotesInput,
  read_note: readNoteInput,
  create_note: createNoteInput,
  append_to_note: appendToNoteInput,
  update_note_tags: updateNoteTagsInput,
  get_backlinks: getBacklinksInput,
  get_outgoing_links: getOutgoingLinksInput,
  list_tags: listTagsInput,
  link_notes: linkNotesInput,
  append_daily_note: appendDailyNoteInput,
} as const;

export type ToolName = keyof typeof TOOL_INPUT_SCHEMAS;
