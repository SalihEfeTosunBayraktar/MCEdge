import en from "../config/ui-strings/en.json" with { type: "json" };

/** Keys of the errors a person can hit; their texts are in config/ui-strings (`error.*`), one per UI language. */
export type ErrorKey = Extract<keyof typeof en, `error.${string}`>;
export type ErrorValues = Record<string, string | number>;

/** Fills {placeholders} of a template. */
export const fillText = (template: string, values: ErrorValues = {}): string =>
  template.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));

/**
 * An error the UI shows in its own language (Q337): a message key and its values. `message` is the English text, so the
 * MCP tools, the CLI and the logs read the same sentence as before; the main process sends `key` and `values` to the
 * window (app/main/userErrors.ts), which formats them in the UI language (app/renderer/src/ipcError.ts).
 */
export class UserError extends Error {
  readonly key: ErrorKey;
  readonly values: ErrorValues;
  constructor(key: ErrorKey, values: ErrorValues = {}) {
    super(fillText(en[key], values));
    this.name = "UserError";
    this.key = key;
    this.values = values;
  }
}

/** Prefix of a UserError inside an IPC error message: Electron carries only the message text across. */
export const USER_ERROR_MARK = "\u0001mcedge-error:";

export const encodeUserError = (key: string, values: ErrorValues, message: string): string =>
  `${USER_ERROR_MARK}${JSON.stringify({ k: key, v: values, m: message })}`;

/** The parts of an encoded message, or undefined for an ordinary message. */
export function decodeUserError(message: string): { key: string; values: ErrorValues; message: string } | undefined {
  if (!message.startsWith(USER_ERROR_MARK)) return undefined;
  try {
    const { k, v, m } = JSON.parse(message.slice(USER_ERROR_MARK.length)) as { k: string; v: ErrorValues; m: string };
    return { key: k, values: v ?? {}, message: m };
  } catch {
    return undefined;
  }
}

/** File system failures a person causes (a read-only file, a full disk), by Node error code. */
const FS_KEYS: Record<string, ErrorKey> = {
  EACCES: "error.fs.denied",
  EPERM: "error.fs.denied",
  EROFS: "error.fs.denied",
  ENOSPC: "error.fs.full",
  EBUSY: "error.fs.busy",
  ENOENT: "error.fs.missing",
};

/** The UserError a plain Node file system error stands for, or undefined. */
export function fsUserError(error: unknown): UserError | undefined {
  const { code, path } = (error ?? {}) as { code?: unknown; path?: unknown };
  const key = typeof code === "string" ? FS_KEYS[code] : undefined;
  return key && typeof path === "string" ? new UserError(key, { path }) : undefined;
}
