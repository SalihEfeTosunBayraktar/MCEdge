import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { round } from "../../../../src/elements/seats.ts";
import type { Element, ProjectSnapshot } from "../../../shared/api.ts";
import { api } from "../api.ts";
import { Icon } from "../components/Icon.tsx";
import { LightNote } from "../components/LightNote.tsx";
import { usePerformance } from "../preferences.ts";
import { t } from "../strings.ts";
import { disposeStage } from "./disposeStage.ts";
import { bbBounds, buildEntityModel, type EntityModelBuild } from "./EntityModel.ts";
import { sittingFigure } from "./SeatPreview.tsx";

/**
 * Seat preview of a living entity (Q408): the entity's Blockbench model (models/<name>.bbmodel with its texture) unanimated,
 * its hit box outlined, and a sitting player on every row of its Seats list, the driver first (orange marker), at the
 * height the game seats a rider: the seat is the point the rider's attachment sits on, its feet 0.6 blocks below. The
 * seats are in blocks from the feet, X to the entity's right, Z forward; the model's front is Blockbench's north (-z), so a
 * seat (x, y, z) is the Blockbench point (16 x, 16 y, -16 z). A model that is not a .bbmodel (a built-in or Java model) is
 * shown as its hit box. The rows are edited in the form beside it; the figures follow at once.
 */

interface Seat { x: number; y: number; z: number }

/** The seat rows as numbers; a row without a number keeps the field's default. */
export function entitySeats(draft: Element): Seat[] {
  const rows = Array.isArray(draft.seats) ? (draft.seats as Record<string, unknown>[]) : [];
  const n = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  return rows.map((r) => ({ x: n(r?.x, 0), y: n(r?.y, 1), z: n(r?.z, 0) }));
}

interface Stage {
  showModel(build: EntityModelBuild | undefined): void;
  showBox(width: number, height: number): void;
  showSeats(seats: Seat[], driver: number): void;
  resetCamera(): void;
  dispose(): void;
}

function createStage(node: HTMLDivElement): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  node.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 2000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.minDistance = 16;
  controls.maxDistance = 700;
  const model = new THREE.Group();
  const box = new THREE.Group();
  const seats = new THREE.Group();
  scene.add(model, box, seats);
  // The entity's front (north, -z) is marked by an arrow on the ground in front of it.
  const front = new THREE.Mesh(new THREE.ConeGeometry(3, 8, 3), new THREE.MeshBasicMaterial({ color: 0x8a8f98, transparent: true, opacity: 0.6 }));
  front.rotation.x = -Math.PI / 2;
  scene.add(front);
  let built: EntityModelBuild | undefined;
  let frame = { x: 0, y: 16, z: 0, size: 32 };
  const render = () => renderer.render(scene, camera);
  controls.addEventListener("change", render);
  const resetCamera = () => {
    const f = Math.max(frame.size, 24) / 16;
    camera.position.set(frame.x - 30 * f, frame.y + 22 * f, frame.z - 38 * f);
    controls.target.set(frame.x, frame.y, frame.z);
    controls.update();
    render();
  };
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = node;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(node);
  const clear = (group: THREE.Object3D) => {
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      (Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []).forEach((m) => m.dispose());
    });
    (group as THREE.Group).clear();
  };
  // Lets UI tests find a seat on screen: client coordinates of seat n's point.
  (node as HTMLDivElement & { seatStage?: unknown }).seatStage = {
    project(x: number, y: number, z: number) {
      const v = new THREE.Vector3(16 * x, 16 * y, -16 * z).project(camera);
      const r = renderer.domElement.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },
  };
  return {
    showModel(next) {
      model.clear();
      built?.dispose();
      built = next;
      if (next) model.add(next.group);
      render();
    },
    showBox(width, height) {
      clear(box);
      const w = width * 16, h = height * 16;
      const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, w)), new THREE.LineBasicMaterial({ color: 0x5fbf7f, transparent: true, opacity: 0.7 }));
      outline.position.set(0, h / 2, 0);
      box.add(outline);
      front.position.set(0, 0.5, -w / 2 - 8);
      const next = { x: 0, y: h / 2, z: 0, size: Math.max(w, h, ...(built ? [] : [16])) };
      if (JSON.stringify(next) !== JSON.stringify(frame)) {
        frame = next;
        resetCamera();
      } else render();
    },
    showSeats(list, driver) {
      clear(seats);
      node.dataset.figures = String(list.length);
      list.forEach((s, i) => {
        const seat = new THREE.Group();
        seat.position.set(16 * s.x, 16 * s.y, -16 * s.z);
        seat.add(sittingFigure(1));
        const mark = new THREE.Mesh(new THREE.CircleGeometry(1.6, 20), new THREE.MeshBasicMaterial({ color: i === driver ? 0xf0a020 : 0xffffff, side: THREE.DoubleSide, depthTest: false, transparent: true }));
        mark.rotation.x = -Math.PI / 2;
        mark.position.y = 0.05;
        mark.renderOrder = 10;
        seat.add(mark);
        seats.add(seat);
      });
      render();
    },
    resetCamera,
    dispose() {
      observer.disconnect();
      built?.dispose();
      clear(seats);
      clear(box);
      disposeStage([controls], renderer);
    },
  };
}

function VehicleSeatPreviewLive({ snapshot, draft }: { snapshot: ProjectSnapshot; draft: Element }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage>(undefined);
  const [note, setNote] = useState<string>();
  const [rev, setRev] = useState(0);
  const seats = entitySeats(draft);
  const seatsKey = JSON.stringify(seats);
  const name = typeof draft.mobModelName === "string" ? draft.mobModelName : "";
  const modelFile = `models/${name}.bbmodel`;
  const hasModel = !!name && snapshot.models.includes(modelFile);
  const texturePath = typeof draft.mobModelTexture === "string" ? draft.mobModelTexture : "";
  const width = Number(draft.modelWidth) || 0.6, height = Number(draft.modelHeight) || 1.8;
  const translucent = draft.translucentRender === true;

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    stage.current = createStage(node);
    return () => (stage.current?.dispose(), (stage.current = undefined));
  }, []);
  useEffect(() => api.onFsChange((change) => {
    if (change.dir === snapshot.dir && change.paths.some((p) => p.startsWith("models/") || p.startsWith("textures/"))) setRev((n) => n + 1);
  }), [snapshot.dir]);

  // The .bbmodel with the entity's texture (its own embedded texture when the field names none that exists).
  useEffect(() => {
    let alive = true;
    void (async () => {
      if (!hasModel) {
        stage.current?.showModel(undefined);
        setNote(t(name && !["Biped", "Chicken", "Cod", "Cow", "Creeper", "Ghast", "Ocelot", "Pig", "Piglin", "Salmon", "Silverfish", "Slime", "Spider", "Villager", "Witch"].includes(name) ? "seat.entityNoModel" : "seat.entityBuiltin"));
        return;
      }
      try {
        const json = JSON.parse(new TextDecoder().decode(await api.readResourceBytes(snapshot.dir, modelFile))) as Record<string, unknown>;
        let image: HTMLImageElement | undefined;
        const embedded = ((json.textures ?? []) as { source?: string }[])[0]?.source;
        for (const source of [snapshot.textures.includes(texturePath) ? () => api.readTexture(snapshot.dir, texturePath) : undefined, embedded ? async () => embedded : undefined]) {
          if (!source) continue;
          const candidate = new Image();
          candidate.src = await source();
          await candidate.decode();
          image = candidate;
          break;
        }
        if (!alive) return;
        stage.current?.showModel(buildEntityModel(json, image, translucent));
        const bounds = bbBounds(json);
        setNote(bounds ? undefined : t("seat.entityNoModel"));
      } catch (e) {
        if (alive) setNote((e as Error).message);
      }
    })();
    return () => void (alive = false);
  }, [snapshot.dir, snapshot.textures, hasModel, modelFile, name, texturePath, translucent, rev]);
  useEffect(() => stage.current?.showBox(width, height), [width, height]);
  useEffect(() => stage.current?.showSeats(JSON.parse(seatsKey) as Seat[], 0), [seatsKey]);

  return (
    <aside className="formpreview seatpreview entityseat" aria-label={t("seat.preview")} style={{ display: "flex", flexBasis: 320 }}>
      <div className="pvtitle">{t("seat.preview")}</div>
      <div className="modelpreview">
        <div className="mpbar">
          <button type="button" className="abtn" title={t("model.resetView")} onClick={() => stage.current?.resetCamera()}>
            <Icon name="fit" size={14} />{t("model.resetView")}
          </button>
        </div>
        <div ref={host} className="mpcanvas seatcanvas" style={{ height: 300 }} aria-label={t("seat.preview")} data-seats={seatsKey} />
      </div>
      {note && <p className="fhelp">{note}</p>}
      {seats.length ? (
        <ol className="seatlist" style={{ margin: 0, paddingLeft: 18 }}>
          {seats.map((s, i) => (
            <li key={i}>{t("seat.entityRow", { who: t(i === 0 ? "seat.driver" : "seat.passenger"), x: round(s.x), height: round(s.y), z: round(s.z) })}</li>
          ))}
        </ol>
      ) : <p className="fhelp">{t("seat.entityNone")}</p>}
      <p className="fhelp">{t("seat.entityHint")}</p>
    </aside>
  );
}

/** The 3D view, or a note while light mode has 3D off (Q250). */
export function VehicleSeatPreview(props: Parameters<typeof VehicleSeatPreviewLive>[0]) {
  return usePerformance().render3d ? <VehicleSeatPreviewLive {...props} /> : <LightNote />;
}
