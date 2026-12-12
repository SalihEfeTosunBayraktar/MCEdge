import { lazy, Suspense, type ComponentProps } from "react";
import { LightNote } from "../components/LightNote.tsx";
import { usePerformance } from "../preferences.ts";
import { t } from "../strings.ts";
import type { BlockFacesCube as LoadedFaces } from "./BlockFaces.tsx";
import type { ModelPreview as LoadedModel } from "./ModelPreview.tsx";
import type { PaintModel as LoadedPaint } from "./PaintModel.tsx";
import type { SeatPreview as LoadedSeat } from "./SeatPreview.tsx";
import type { StructurePreview as LoadedStructure } from "./StructurePreview.tsx";
import type { VehicleSeatPreview as LoadedVehicleSeat } from "./VehicleSeatPreview.tsx";

/**
 * three.js is big: the 3D views load when the first one is shown. Each wrapper checks light mode first, so a 3D-off
 * session never loads the chunk (Q250).
 */
const Model = lazy(() => import("./ModelPreview.tsx").then((m) => ({ default: m.ModelPreview })));
const Faces = lazy(() => import("./BlockFaces.tsx").then((m) => ({ default: m.BlockFacesCube })));
const Seat = lazy(() => import("./SeatPreview.tsx").then((m) => ({ default: m.SeatPreview })));
const VehicleSeat = lazy(() => import("./VehicleSeatPreview.tsx").then((m) => ({ default: m.VehicleSeatPreview })));
const Structure = lazy(() => import("./StructurePreview.tsx").then((m) => ({ default: m.StructurePreview })));
const Paint = lazy(() => import("./PaintModel.tsx").then((m) => ({ default: m.PaintModel })));

const Loading = () => <p className="hint">{t("lazy.view3d")}</p>;

export function ModelPreview(props: ComponentProps<typeof LoadedModel>) {
  return usePerformance().render3d ? <Suspense fallback={<Loading />}><Model {...props} /></Suspense> : <LightNote />;
}

export function BlockFacesCube(props: ComponentProps<typeof LoadedFaces>) {
  return usePerformance().render3d ? <Suspense fallback={<Loading />}><Faces {...props} /></Suspense> : <LightNote />;
}

export function SeatPreview(props: ComponentProps<typeof LoadedSeat>) {
  return usePerformance().render3d ? <Suspense fallback={<Loading />}><Seat {...props} /></Suspense> : <LightNote />;
}

/** Q408: the seat preview of a living entity with its Blockbench model. */
export function VehicleSeatPreview(props: ComponentProps<typeof LoadedVehicleSeat>) {
  return usePerformance().render3d ? <Suspense fallback={<Loading />}><VehicleSeat {...props} /></Suspense> : <LightNote />;
}

/** Q349: the texture editor's paint-on-the-model view. */
export function PaintModel(props: ComponentProps<typeof LoadedPaint>) {
  return usePerformance().render3d ? <Suspense fallback={<Loading />}><Paint {...props} /></Suspense> : <LightNote />;
}

/** Q318: the 3D preview of a structure template in Resources > Structures. */
export function StructurePreview(props: ComponentProps<typeof LoadedStructure>) {
  return usePerformance().render3d ? <Suspense fallback={<Loading />}><Structure {...props} /></Suspense> : <LightNote />;
}
