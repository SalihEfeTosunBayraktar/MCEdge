import * as THREE from "three";
import { resolveModel, type BlockModelJson, type ResolvedModel } from "../../../../src/resources/blockModel.ts";
import vanillaModels from "../../../../config/vanilla-block-models.json" with { type: "json" };
import { api } from "../api.ts";
import { buildModel, loadImages } from "./ModelPreview.tsx";

/** The three.js half of the tile pictures (KUYRUK 176): loaded on the first render, see modelThumbnail.ts. */

const SIZE = 96;
/** A block in the inventory: the vanilla block/block "gui" display. */
const BLOCK_GUI = { rotation: [30, 225, 0] as [number, number, number], translation: [0, 0, 0] as [number, number, number], scale: [0.625, 0.625, 0.625] as [number, number, number] };

let shared: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.OrthographicCamera } | undefined;

function stage() {
  if (shared) return shared;
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(SIZE, SIZE, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // The inventory view: orthographic, from the front, a 16 x 16 slot with a small margin.
  const camera = new THREE.OrthographicCamera(-8.5, 8.5, 8.5, -8.5, 0.5, 400);
  camera.position.set(0, 0, 100);
  camera.lookAt(0, 0, 0);
  shared = { renderer, scene: new THREE.Scene(), camera };
  return shared;
}

export async function renderThumbnail(dir: string, modId: string, model: string, textures: string[], overrides: Record<string, string>): Promise<string> {
  const read = async (name: string): Promise<BlockModelJson | undefined> => {
    try {
      const file = await api.codeRead(dir, `models/${name}.json`);
      return file.binary ? undefined : (JSON.parse(file.text) as BlockModelJson);
    } catch {
      return undefined;
    }
  };
  const resolved: ResolvedModel = await resolveModel(model, modId, read, vanillaModels as unknown as Record<string, BlockModelJson>);
  const full = { ...resolved, textures: { ...resolved.textures, ...overrides } };
  if (!full.elements.length) return "";
  const images = await loadImages(dir, modId, full, textures);
  const { renderer, scene, camera } = stage();
  const built = buildModel(full, images);
  const display = new THREE.Group();
  const t = full.display?.gui ?? BLOCK_GUI;
  const [rx, ry, rz] = t.rotation ?? [0, 0, 0];
  display.rotation.set(THREE.MathUtils.degToRad(rx), THREE.MathUtils.degToRad(ry), THREE.MathUtils.degToRad(rz), "XYZ");
  display.position.set(...(t.translation ?? [0, 0, 0]));
  display.scale.set(...(t.scale ?? [1, 1, 1]));
  display.add(built.group);
  scene.add(display);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL("image/png");
  scene.remove(display);
  built.disposables.forEach((d) => d.dispose());
  return url;
}
