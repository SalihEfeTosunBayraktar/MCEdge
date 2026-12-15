// Q459: check() must not overflow the stack on a large texture.
import { check } from "../../src/textures/pixelArt.ts";

const size = 1024;
const data = new Uint8Array(size * size * 4);
for (let i = 0; i < size * size; i++) data.set([(i * 7) % 256, (i * 13) % 256, (i * 29) % 256, 255], i * 4);
const issues = check({ width: size, height: size, data } as Parameters<typeof check>[0]);
console.log(`q459-pixel-check-large OK (${size}x${size}, ${issues.length} issues)`);
