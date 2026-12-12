import { decodeUserError } from "../../../src/userError.ts";
import { LANGUAGES, t, type StringKey } from "./strings.ts";

/** What a failed IPC call says in the UI language: a main-process UserError by its key (Q337), anything else as its raw message. */
export const reason = (e: unknown): string => {
  const raw = String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, "");
  const user = decodeUserError(raw);
  if (!user) return raw;
  return user.key in LANGUAGES.en.strings ? t(user.key as StringKey, user.values) : user.message;
};
