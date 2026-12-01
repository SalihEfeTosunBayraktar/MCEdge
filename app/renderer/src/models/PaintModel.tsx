import { useEffect, useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { disposeStage } from "./disposeStage.ts";
import { facePixel, quadLocal, type UvFace, type UvMap } from "../../../../src/textures/uvFaces.ts";
import type { Pixels } from "../textures/pixels.ts";
import { t } from "../strings.ts";

export type Cell = [number, number];
interface Props {
  /** The bound model's UV map (Q348); its faces' quads are what is drawn and hit. */
  map: UvMap;
  /** The frame being edited, drawn on the model; changed in place by strokes, so it is uploaded on every render. */
  pixels: Pixels;
  height?: number;
  /** No painting (the select tool, a playing animation): a drag only turns the view. */
  disabled?: boolean;
  /** A press on the model at a texture pixel; `secondary` is the right button (erases, as on the canvas). */
  onPress(cell: Cell, secondary: boolean): void;
  /** The pressed pointer reached `cell`; `jump`: on another face than the last cell, so no line joins them. */
  onDrag(cell: Cell, jump: boolean): void;
  onRelease(): void;
  /** The texture pixel under the pointer, or undefined off the model. */
  onHover(cell: Cell | undefined): void;
}

/**
 * Q349: the bound model in 3D with the texture being edited, to paint on. Built from the UV map's face quads, so the
 * pixel a hit lands on is the one `facePixel` gives (mirror and uv rotation are in the quads' corners). A press on the
 * model goes to the editor's own press, drag and release, so tools, undo and save are the canvas's; a drag beside the
 * model turns the view, the wheel zooms. Same three.js setup and disposal as the model previews (ModelPreview).
 */
export function PaintModel(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage>(undefined);
  const live = useRef(props);
  live.current = props;
  useEffect(() => {
    stage.current = createStage(host.current!, live);
    return () => (stage.current?.dispose(), (stage.current = undefined));
  }, []);
  // Keyed by content: a save fetches the maps again, and the same model must keep the view where the user turned it.
  const mapKey = JSON.stringify(props.map);
  useEffect(() => stage.current?.setMap(live.current.map), [mapKey]);
  // Every render of the editor (each stroke) uploads the frame, so the model follows the canvas live.
  useLayoutEffect(() => stage.current?.setPixels(props.pixels));
  return <div ref={host} className="mpcanvas paint3d" style={{ height: props.height ?? 240 }} aria-label={t("paint.model3d")} data-paint={props.disabled ? "off" : "on"} />;
}

interface Stage {
  setMap(map: UvMap): void;
  setPixels(pixels: Pixels): void;
  dispose(): void;
}

function createStage(node: HTMLDivElement, live: { current: Props }): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  node.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 800);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  const group = new THREE.Group();
  scene.add(group);
  // The texture: one canvas the frame is put into; a new size makes a new texture.
  const bitmap = document.createElement("canvas");
  let texture: THREE.CanvasTexture | undefined;
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide });
  // A faint shell under every face, so the shape shows where the texture is still empty; the rays hit the shell.
  // Pushed back a little and drawn after the texture, so it never tints a painted pixel.
  const shell = new THREE.MeshBasicMaterial({ color: 0x8a8f98, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  let map: UvMap | undefined;
  let faces: UvFace[] = [];
  let shells: THREE.Mesh[] = [];
  let geometries: THREE.BufferGeometry[] = [];
  let radius = 16;

  const render = () => renderer.render(scene, camera);
  controls.addEventListener("change", render);
  const frame = () => {
    // Looking at the front (+z) from the upper right, the whole model in view.
    const distance = (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.05;
    camera.position.copy(new THREE.Vector3(0.55, 0.45, 1).normalize().multiplyScalar(distance));
    controls.target.set(0, 0, 0);
    controls.minDistance = radius * 0.6;
    controls.maxDistance = distance * 4;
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

  /**
   * The face and texture pixel under the pointer: the nearest hit whose pixel is not see-through (a hat over a head),
   * else the nearest. During a stroke "see-through" is read from the texture as the stroke found it, so a pixel the
   * eraser just cleared does not let the stroke fall through to a face behind it.
   */
  const ray = new THREE.Raycaster();
  let base: Uint8ClampedArray | undefined;
  const pick = (e: PointerEvent): { cell: Cell; face: number } | undefined => {
    const pixels = live.current.pixels, box = renderer.domElement.getBoundingClientRect();
    if (!map || !box.width || !box.height) return undefined;
    ray.setFromCamera(new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1), camera);
    let first: { cell: Cell; face: number } | undefined;
    for (const hit of ray.intersectObjects(shells, false)) {
      const face = hit.object.userData.face as number, f = faces[face];
      const [s, tt] = quadLocal(f.quad!, group.worldToLocal(hit.point.clone()).toArray());
      const cell = facePixel(f, map, s, tt, pixels.width, pixels.height);
      if (!cell) continue;
      first ??= { cell, face };
      if ((base ?? pixels.data)[(cell[1] * pixels.width + cell[0]) * 4 + 3] > 0) return { cell, face };
    }
    return first;
  };
  let stroke: { face: number } | undefined;
  let hovered = "";
  const hover = (cell: Cell | undefined) => {
    const key = cell ? cell.join(",") : "";
    if (key !== hovered) (hovered = key, live.current.onHover(cell));
  };
  // Capture phase on the host: a press on the model never reaches the orbit controls on the canvas.
  const down = (e: PointerEvent) => {
    if (live.current.disabled || (e.button !== 0 && e.button !== 2)) return;
    const hit = pick(e);
    if (!hit) return;
    e.stopPropagation();
    e.preventDefault();
    node.setPointerCapture(e.pointerId);
    stroke = { face: hit.face };
    base = new Uint8ClampedArray(live.current.pixels.data);
    live.current.onPress(hit.cell, e.button === 2);
  };
  const move = (e: PointerEvent) => {
    // While the view turns, nothing is picked.
    if (e.buttons && !stroke) return hover(undefined);
    const hit = pick(e);
    hover(hit?.cell);
    if (!stroke || !hit) return;
    e.stopPropagation();
    live.current.onDrag(hit.cell, hit.face !== stroke.face);
    stroke.face = hit.face;
  };
  const up = (e: PointerEvent) => {
    if (!stroke) return;
    e.stopPropagation();
    stroke = undefined;
    base = undefined;
    if (node.hasPointerCapture(e.pointerId)) node.releasePointerCapture(e.pointerId);
    live.current.onRelease();
  };
  const leave = () => !stroke && hover(undefined);
  const menu = (e: Event) => e.preventDefault();
  node.addEventListener("pointerdown", down, true);
  node.addEventListener("pointermove", move, true);
  node.addEventListener("pointerup", up, true);
  node.addEventListener("pointercancel", up, true);
  node.addEventListener("pointerleave", leave);
  node.addEventListener("contextmenu", menu);

  // For UI tests: the screen point of (s, t) on a face, where a press paints the pixel facePixel gives.
  (node as HTMLDivElement & { paintProbe?: unknown }).paintProbe = (part: string, faceName: string, s: number, tt: number) => {
    const f = faces.find((x) => x.part === part && x.face === faceName);
    if (!f?.quad) return undefined;
    const [a, b, , d] = f.quad.map((c) => new THREE.Vector3(...c));
    const p = group.localToWorld(a.clone().add(b.clone().sub(a).multiplyScalar(s)).add(d.clone().sub(a).multiplyScalar(tt))).project(camera);
    const box = renderer.domElement.getBoundingClientRect();
    return [box.left + ((p.x + 1) / 2) * box.width, box.top + ((1 - p.y) / 2) * box.height];
  };

  return {
    setMap(next) {
      map = next;
      group.clear();
      geometries.forEach((g) => g.dispose());
      faces = next.faces.filter((f) => f.quad);
      shells = [];
      geometries = faces.map((f, i) => {
        const q = f.quad!;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(q.flat(), 3));
        // The same corners as the hit mapping: top-left, top-right, bottom-right, bottom-left of the rectangle.
        const corners = [[f.x, f.y], [f.x + f.w, f.y], [f.x + f.w, f.y + f.h], [f.x, f.y + f.h]];
        geometry.setAttribute("uv", new THREE.Float32BufferAttribute(corners.flatMap(([u, v]) => [u / next.texW, 1 - v / next.texH]), 2));
        // Faces shaded by the way they look, as the game lights a model: tops brightest, sides darker.
        const n = new THREE.Vector3(...q[1]).sub(new THREE.Vector3(...q[0])).cross(new THREE.Vector3(...q[3]).sub(new THREE.Vector3(...q[0]))).normalize();
        const shade = Math.abs(n.y) > 0.7 ? 1 : Math.abs(n.z) >= Math.abs(n.x) ? 0.85 : 0.7;
        geometry.setAttribute("color", new THREE.Float32BufferAttribute(Array(12).fill(shade), 3));
        geometry.setIndex([0, 1, 2, 0, 2, 3]);
        const hit = new THREE.Mesh(geometry, shell);
        hit.userData.face = i;
        hit.renderOrder = 1;
        shells.push(hit);
        group.add(hit, new THREE.Mesh(geometry, material));
        return geometry;
      });
      node.dataset.faces = String(faces.length);
      // Centred on its bounds, framed whole.
      group.position.set(0, 0, 0);
      const bounds = new THREE.Box3().setFromObject(group);
      if (bounds.isEmpty()) return render();
      const sphere = bounds.getBoundingSphere(new THREE.Sphere());
      group.position.copy(sphere.center).negate();
      radius = Math.max(4, sphere.radius);
      frame();
    },
    setPixels(pixels) {
      if (!texture || bitmap.width !== pixels.width || bitmap.height !== pixels.height) {
        texture?.dispose();
        bitmap.width = pixels.width;
        bitmap.height = pixels.height;
        texture = new THREE.CanvasTexture(bitmap);
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.colorSpace = THREE.SRGBColorSpace;
        material.map = texture;
        material.needsUpdate = true;
      }
      bitmap.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0);
      texture.needsUpdate = true;
      render();
    },
    dispose() {
      observer.disconnect();
      node.removeEventListener("pointerdown", down, true);
      node.removeEventListener("pointermove", move, true);
      node.removeEventListener("pointerup", up, true);
      node.removeEventListener("pointercancel", up, true);
      node.removeEventListener("pointerleave", leave);
      node.removeEventListener("contextmenu", menu);
      geometries.forEach((g) => g.dispose());
      texture?.dispose();
      material.dispose();
      shell.dispose();
      disposeStage([controls], renderer);
    },
  };
}
