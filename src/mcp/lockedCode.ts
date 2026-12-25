import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { projectEngines } from "../engines/manager.ts";
import { listEngines } from "../engines/registry.ts";
import { codeEditElements, codeEditResults, conflictWarning, EDITS_DIR, readCodeEdits, writeCodeEdits } from "../generator/codeEdits.ts";
import { generateTarget } from "../generator/generate.ts";
import { LOCK_DIR, lockedChanges, lockedElements, lockElementCode, unlockElementCode } from "../generator/lockedCode.ts";
import { loadProject } from "../ir/storage.ts";
import type { ClaimEngine } from "../build/engineBusy.ts";

/** Locked generated code per element, code edits (Q411) and Build > Regenerate code, for agents (KUYRUK 131). */

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
type Guard = (fn: () => Promise<Text> | Text) => Promise<Text>;
const json = (value: unknown, isError = false): Text => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }], ...(isError ? { isError } : {}) });

export function registerLockedCodeTools(server: McpServer, root: string, guard: Guard, claimEngine: ClaimEngine): void {
  server.registerTool(
    "lock_element_code",
    {
      description: `Lock an element's generated code: the files the generator makes for it alone (its classes, models, loot table... not shared registries or lang files) are written once per engine into ${LOCK_DIR}/<type>/<id>/<engine>/ and from then on every generation uses them instead of fresh ones. `
        + "Edit them there (read_file / edit_file); they are versioned with the project. Rename is refused while locked. Returns the locked files per engine.",
      inputSchema: { type: z.string(), id: z.string() },
    },
    ({ type, id }) => guard(() => {
      const locked = lockElementCode(loadProject(root), root, type, id);
      return json({ ...locked, folder: `${LOCK_DIR}/${type}/${id}` });
    }),
  );
  server.registerTool(
    "unlock_element_code",
    {
      description: "Unlock an element's generated code so generation writes it fresh again. When a locked file differs from what the generator makes now, the element stays locked "
        + "and the differences are returned (per file: changed line count, the first changed line in both versions); call again with force to unlock and drop those edits.",
      inputSchema: { type: z.string(), id: z.string(), force: z.boolean().default(false) },
    },
    ({ type, id, force }) => guard(() => {
      const result = unlockElementCode(loadProject(root), root, type, id, force);
      return json({ ...result, changes: result.changes.filter((c) => c.status !== "same") }, !result.unlocked);
    }),
  );
  server.registerTool(
    "list_locked_code",
    {
      description: "Elements with locked generated code and their files per engine; with `changes`, also how each file differs from fresh generation (edited, same, gone).",
      inputSchema: { changes: z.boolean().default(false) },
    },
    ({ changes }) => guard(() => {
      const project = loadProject(root);
      return json(lockedElements(root).map((l) => ({
        ...l,
        exists: !!project.elements[l.type]?.some((e) => e.id === l.id),
        ...(changes ? { changes: lockedChanges(project, root, l.type, l.id).filter((c) => c.status !== "same") } : {}),
      })));
    }),
  );
  const edit = z.object({
    file: z.string().describe("Generated file relative to out/<engine>, e.g. src/main/java/com/x/entity/CarLivingEntity.java"),
    engines: z.array(z.string()).optional().describe("Engines it applies on; every engine that generates the file when omitted"),
    find: z.string().optional().describe("Generated text to replace (the anchor); must occur exactly `count` times"),
    replace: z.string().optional().describe("Its replacement (\"\" removes it); required with find"),
    count: z.number().int().min(1).optional().describe("How often find must occur (default 1); every occurrence is replaced"),
    append: z.string().optional().describe("Members added at the end of the class body, before the file's last closing brace"),
    note: z.string().optional(),
  });
  server.registerTool(
    "set_code_edits",
    {
      description: `Code edits (Q411): change a few lines of an element's generated code, or add members to a generated class, without locking the whole file (lock_element_code). `
        + `The edits are stored in ${EDITS_DIR}/<type>/<id>.json and re-applied to the freshly generated files on every generation, so the rest of the file keeps following the generator. `
        + "Each edit is either find/replace (find is generated text that must occur `count` times, default 1) or append (code put before the class's closing brace: new methods and fields). "
        + "Replaces the element's whole list (an empty list removes it). When the generated text under an edit changes, that edit is a conflict: none of the element's edits to that file apply and "
        + "generation warns; list_code_edits shows the nearest generated text as a diff. Read the generated file first (regenerate_code, then read_file out/<engine>/...). "
        + "Returns per edit and engine how it applies now (applied, conflict with reason, locked: the file comes from locked-code/, absent: the engine does not make the file); `check: false` skips that (it generates each engine).",
      inputSchema: { type: z.string(), id: z.string(), edits: z.array(edit), check: z.boolean().default(true) },
    },
    ({ type, id, edits, check }) => guard(() => {
      const project = loadProject(root);
      writeCodeEdits(project, root, type, id, edits);
      const results = check && edits.length ? codeEditResults(project, root, undefined, { type, id }) : [];
      return json({ type, id, file: `${EDITS_DIR}/${type}/${id}.json`, edits: edits.length, ...(check ? { results, conflicts: results.filter((r) => r.status === "conflict").map(conflictWarning) } : {}) },
        results.some((r) => r.status === "conflict"));
    }),
  );
  server.registerTool(
    "list_code_edits",
    {
      description: "Elements with code edits (Q411) and their edits; with `status`, how each applies on each engine from fresh generation (applied; conflict with reason notFound, count, overlap, noClassEnd, missing, withheld "
        + "and, for a vanished anchor, `near`: the nearest generated lines as a diff; locked; absent). `type`/`id` narrow it to one element, `engines` the status to some engines.",
      inputSchema: { type: z.string().optional(), id: z.string().optional(), status: z.boolean().default(false), engines: z.array(z.string()).optional() },
    },
    ({ type, id, status, engines }) => guard(() => {
      const project = loadProject(root);
      return json(codeEditElements(root).filter((e) => (!type || e.type === type) && (!id || e.id === id)).map((e) => ({
        ...e,
        exists: !!project.elements[e.type]?.some((x) => x.id === e.id),
        edits: readCodeEdits(root, e.type, e.id),
        ...(status ? { results: codeEditResults(project, root, engines, e) } : {}),
      })));
    }),
  );
  server.registerTool(
    "regenerate_code",
    {
      description: "Build > Regenerate code: generate the engines' Gradle projects into out/<engine> without building (locked elements keep their locked files, code edits are re-applied). "
        + "Returns per engine the skipped elements, the warnings (a code edit conflict is one), the locked files written and the code edits applied and in conflict.",
      inputSchema: { engines: z.array(z.string()).optional().describe("Engine ids; the project's active engines when omitted") },
    },
    ({ engines }) => guard(() => {
      const all = listEngines();
      const chosen = engines?.length ? all.filter((e) => engines.includes(e.id)) : projectEngines(loadProject(root).mod.engines);
      if (engines?.length && chosen.length !== engines.length) throw new Error(`unknown engine; one of ${all.map((e) => e.id).join(", ")}`);
      const project = loadProject(root);
      const locked = lockedElements(root);
      return json(chosen.map((engine) => {
        const release = claimEngine(engine.id);
        const { skipped, warnings, codeEdits } = (() => {
          try {
            return generateTarget(project, root, engine, join(root, "out", engine.id));
          } finally {
            release();
          }
        })();
        const lockedFiles = locked.flatMap((l) => l.engines.find((e) => e.engine === engine.id)?.files ?? []);
        const edits = codeEdits?.length ? { codeEdits: { applied: codeEdits.filter((r) => r.status === "applied").length, conflicts: codeEdits.filter((r) => r.status === "conflict").length } } : {};
        return { engine: engine.id, out: `out/${engine.id}`, skipped, warnings, lockedFiles: lockedFiles.length, ...edits };
      }));
    }),
  );
}
