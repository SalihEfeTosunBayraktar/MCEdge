import { lazy, Suspense, type ComponentProps } from "react";
import { t } from "../strings.ts";
import type { ProcedureWorkspace as LoadedWorkspace } from "./ProcedureWorkspace.tsx";

export type { WorkspaceApi } from "./ProcedureWorkspace.tsx";

/** Blockly is big: the workspace loads when the first procedure editor opens. */
const Workspace = lazy(() => import("./ProcedureWorkspace.tsx").then((m) => ({ default: m.ProcedureWorkspace })));

export function ProcedureWorkspace(props: ComponentProps<typeof LoadedWorkspace>) {
  return (
    <Suspense fallback={<p className="hint">{t("lazy.procedure")}</p>}>
      <Workspace {...props} />
    </Suspense>
  );
}
