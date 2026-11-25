export type NoteErrorCode =
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "ALREADY_EXISTS"
  | "OUTSIDE_NOTES_DIR"
  | "UNSAFE_PATH"
  | "FILE_TOO_LARGE"
  | "PARSE_ERROR"
  | "CONFIG_ERROR";

export class NoteError extends Error {
  readonly code: NoteErrorCode;

  constructor(code: NoteErrorCode, message: string) {
    super(message);
    this.name = "NoteError";
    this.code = code;
  }
}
