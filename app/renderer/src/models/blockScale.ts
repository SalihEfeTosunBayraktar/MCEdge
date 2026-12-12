import * as THREE from "three";
import { t } from "../strings.ts";

import { effectiveScale } from "../../../../src/elements/blockScale.ts";

/**
 * The preview side of a block's scale (Q297), with the generator's rule from src/elements/blockScale.ts: the pivot is
 * the bottom centre of the cell (8, 0, 8 px), and a block the game does not scale (a base, a cross or another non-cube
 * built-in model, a Java model) shows 1.
 */
export type Scale3 = [number, number, number];

export const NO_SCALE: Scale3 = [1, 1, 1];

/** The scale the game uses for a block element draft. */
export const blockScaleOf = (draft: Record<string, unknown>): Scale3 => {
  const s = effectiveScale(draft);
  return [s.x, s.y, s.z];
};

/** A point in block pixels (0..16) scaled around (8, 0, 8), and back. */
export const scalePoint = (p: Scale3, s: Scale3): Scale3 => [8 + (p[0] - 8) * s[0], p[1] * s[1], 8 + (p[2] - 8) * s[2]];
export const unscalePoint = (p: Scale3, s: Scale3): Scale3 => [8 + (p[0] - 8) / s[0], p[1] / s[1], 8 + (p[2] - 8) / s[2]];

/** Scales an object whose coordinates are centred on the block (-8..8, as the preview scenes draw). */
export function applyScale(object: THREE.Object3D, s: Scale3): void {
  object.scale.set(...s);
  object.position.set(0, 8 * s[1] - 8, 0);
}

/** A block-sized (16 px) translucent cube with a "1 block" label, for comparing sizes; `dispose` frees its resources. */
export function referenceCube(): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const color = 0x4f9fe8;
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(16, 16, 16)), new THREE.LineBasicMaterial({ color }));
  const fill = new THREE.Mesh(new THREE.BoxGeometry(16, 16, 16), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, depthWrite: false }));
  const canvas = document.createElement("canvas");
  // Wide enough for "Full size block" / "Tam boyut blok" at full size; a longer translation is narrowed to fit.
  canvas.width = 512;
  canvas.height = 64;
  const g = canvas.getContext("2d")!;
  g.font = "bold 40px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  // A dark outline keeps the text readable on the light and the dark preview background.
  g.lineJoin = "round";
  g.lineWidth = 8;
  g.strokeStyle = "rgba(20, 30, 45, 0.85)";
  g.strokeText(t("model.oneBlock"), 256, 32, 500);
  g.fillStyle = "#8cc8ff";
  g.fillText(t("model.oneBlock"), 256, 32, 500);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // Sized on screen, not in the scene: the label stays readable however far the view is zoomed out.
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, sizeAttenuation: false }));
  label.scale.set(0.4, 0.05, 1);
  label.position.y = 10;
  label.renderOrder = 10;
  group.add(fill, edges, label);
  group.userData.reference = true;
  return {
    group,
    dispose: () => {
      edges.geometry.dispose();
      (edges.material as THREE.Material).dispose();
      fill.geometry.dispose();
      (fill.material as THREE.Material).dispose();
      texture.dispose();
      label.material.dispose();
      // Q377: every THREE.Sprite shares one geometry that lives as long as the app, and each renderer that drew it put a
      // dispose listener on it; that listener kept the closed preview's renderer, WebGL context and canvas alive. Disposing
      // the shared geometry removes those listeners (a renderer still in use uploads it again on its next draw).
      label.geometry.dispose();
    },
  };
}

/** Centre x of the reference cube beside a model: clear of the model and of the block's own cell. */
export const referenceX = (s: Scale3, reach = 8): number => Math.max(8 * s[0], reach) + 12;
