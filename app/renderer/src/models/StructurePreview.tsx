import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { StructureVoxels } from "../../../../src/resources/structureVoxels.ts";
import { api } from "../api.ts";
import { Icon } from "../components/Icon.tsx";
import { t, type StringKey } from "../strings.ts";
import { disposeStage } from "./disposeStage.ts";

/** Legend rows shown before "+ n more". */
const LEGEND = 8;

interface Props {
  dir: string;
  /** Project path of the template: structures/<name>.nbt. */
  path: string;
  height?: number;
}

/**
 * Q318: 3D preview of a structure template (Resources > Structures): its blocks as coloured cubes (one instanced mesh,
 * only the blocks that can be seen), drag to orbit, right-drag to pan, wheel to zoom, and a layer slider to look inside
 * (every layer up to the chosen one, or that layer alone). The file is read, unzipped and meshed in a worker.
 */
export function StructurePreview({ dir, path, height = 260 }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage>(undefined);
  const [voxels, setVoxels] = useState<StructureVoxels>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [rev, setRev] = useState(0);
  const [top, setTop] = useState(0);
  const [only, setOnly] = useState(false);

  // Reload when the file changes on disk (an agent, another editor).
  useEffect(() => api.onFsChange((change) => {
    if (change.dir === dir && change.paths.includes(path)) setRev((n) => n + 1);
  }), [dir, path]);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    stage.current = createStage(node);
    return () => (stage.current?.dispose(), (stage.current = undefined));
  }, []);

  useEffect(() => {
    let alive = true;
    let worker: Worker | undefined;
    setError(undefined);
    setLoading(true);
    void (async () => {
      try {
        const bytes = await api.readResourceBytes(dir, path);
        worker = new Worker(new URL("./structureWorker.ts", import.meta.url), { type: "module" });
        const result = await new Promise<{ voxels?: StructureVoxels; error?: string }>((resolve, reject) => {
          worker!.onmessage = (e) => resolve(e.data);
          worker!.onerror = () => reject(new Error("structure.invalid"));
          worker!.postMessage(bytes, [bytes.buffer]);
        });
        if (!alive) return;
        if (!result.voxels) throw new Error(result.error);
        setVoxels(result.voxels);
        setTop(result.voxels.size[1] - 1);
        stage.current?.show(result.voxels);
      } catch (e) {
        if (alive) (setVoxels(undefined), setError(t((e as Error).message.startsWith("structure.") ? (e as Error).message as StringKey : "structure.invalid")), stage.current?.show(undefined));
      } finally {
        worker?.terminate();
        if (alive) setLoading(false);
      }
    })();
    return () => void (alive = false);
  }, [dir, path, rev]);

  useEffect(() => stage.current?.setLayers(top, only), [top, only, voxels]);

  const total = voxels?.size[1] ?? 0;
  return (
    <div className="modelpreview structpreview">
      <div className="mpbar">
        <button type="button" className="abtn" title={t("model.resetView")} onClick={() => stage.current?.resetCamera()}>
          <Icon name="fit" size={14} />{t("model.resetView")}
        </button>
        <span className="dim mpmeta" title={t("structure.help")}>
          {voxels && t("structure.meta", { x: voxels.size[0], y: voxels.size[1], z: voxels.size[2], blocks: voxels.blocks, kinds: voxels.kinds.length })}
        </span>
      </div>
      <div ref={host} className="mpcanvas" style={{ height }} aria-label={t("structure.preview")} data-drawn={voxels?.drawn} />
      {loading && <p className="hint">{t("structure.loading")}</p>}
      {error && <p className="ferr">{error}</p>}
      {voxels && voxels.blocks === 0 && !error && <p className="fhelp">{t("structure.empty")}</p>}
      {voxels && total > 1 && (
        <div className="splayer">
          <label className="dim" htmlFor="structure-layer">{t("structure.layer")}</label>
          <input id="structure-layer" type="range" min={0} max={total - 1} value={top} onChange={(e) => setTop(Number(e.target.value))} />
          <span className="dim slvalue">{t("structure.layerValue", { layer: top + 1, total })}</span>
          <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />{t("structure.layerOnly")}</label>
        </div>
      )}
      {voxels && voxels.kinds.length > 0 && (
        <div className="slegend" aria-label={t("structure.palette")}>
          {voxels.kinds.slice(0, LEGEND).map((k) => (
            <div key={k.name} className="slrow"><i style={{ background: k.color }} /><code>{k.name.replace(/^minecraft:/, "")}</code><span className="dim">{k.count}</span></div>
          ))}
          {voxels.kinds.length > LEGEND && <p className="hint nomargin">{t("structure.more", { count: voxels.kinds.length - LEGEND })}</p>}
        </div>
      )}
      <p className="hint nomargin">{t("structure.help")}</p>
    </div>
  );
}

interface Stage {
  show(voxels: StructureVoxels | undefined): void;
  /** Layers 0..top are drawn, or only layer `top`. */
  setLayers(top: number, only: boolean): void;
  resetCamera(): void;
  dispose(): void;
}

/** The three.js scene of one preview; renders on demand (orbit, resize, new structure, layer change). */
function createStage(node: HTMLDivElement): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  node.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 2000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  scene.add(new THREE.AmbientLight(0xffffff, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-3, 5, -2);
  scene.add(sun);

  const cube = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshLambertMaterial();
  const outline = new THREE.LineBasicMaterial({ color: 0x8a8f98, transparent: true, opacity: 0.45 });
  let current: StructureVoxels | undefined;
  let all: THREE.InstancedMesh | undefined;
  let slice: THREE.InstancedMesh | undefined;
  let box: THREE.LineSegments | undefined;
  let framing = { cx: 0, cy: 0, cz: 0, f: 1 };

  const render = () => renderer.render(scene, camera);
  controls.addEventListener("change", render);
  const resetCamera = () => {
    camera.position.set(framing.cx - 1.1 * framing.f, framing.cy + 0.9 * framing.f, framing.cz - 1.1 * framing.f);
    controls.target.set(framing.cx, framing.cy, framing.cz);
    controls.minDistance = 2;
    controls.maxDistance = framing.f * 6;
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

  /** An instanced mesh over blocks from..to of the drawn list (views on the same arrays, nothing copied). */
  const meshOf = (from: number, to: number) => {
    const v = current!;
    const mesh = new THREE.InstancedMesh(cube, material, to - from);
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(v.matrices.subarray(from * 16, to * 16), 16);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(v.colors.subarray(from * 3, to * 3), 3);
    mesh.frustumCulled = false;
    return mesh;
  };
  const clear = () => {
    for (const mesh of [all, slice]) if (mesh) (scene.remove(mesh), mesh.dispose());
    if (box) (scene.remove(box), box.geometry.dispose());
    all = slice = box = undefined;
  };

  return {
    show(voxels) {
      clear();
      current = voxels;
      if (voxels) {
        const [sx, sy, sz] = voxels.size;
        // Cell (x, y, z) is the cube centred on it, so the structure spans -0.5 .. size - 0.5.
        all = meshOf(0, voxels.drawn);
        scene.add(all);
        box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(sx, sy, sz)), outline);
        box.position.set((sx - 1) / 2, (sy - 1) / 2, (sz - 1) / 2);
        scene.add(box);
        framing = { cx: (sx - 1) / 2, cy: (sy - 1) / 2, cz: (sz - 1) / 2, f: Math.max(sx, sy, sz, 4) * 1.15 };
      }
      resetCamera();
    },
    setLayers(top, only) {
      if (!current || !all) return;
      const start = current.layerStart;
      const upper = Math.min(top, current.size[1] - 1);
      if (slice) (scene.remove(slice), slice.dispose(), (slice = undefined));
      if (only) {
        slice = meshOf(start[upper], start[upper + 1]);
        scene.add(slice);
        all.visible = false;
      } else {
        all.visible = true;
        all.count = start[upper + 1];
      }
      render();
    },
    resetCamera,
    dispose() {
      observer.disconnect();
      controls.removeEventListener("change", render);
      clear();
      cube.dispose();
      material.dispose();
      outline.dispose();
      disposeStage([controls], renderer);
    },
  };
}
