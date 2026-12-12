/**
 * Q318: unzips, parses and meshes a structure template off the UI thread. A large structure takes a while to read; the
 * window keeps answering meanwhile, and the result's arrays are transferred, not copied.
 */
import { parseStructure } from "../../../../src/resources/structureNbt.ts";
import { buildVoxels } from "../../../../src/resources/structureVoxels.ts";

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  // A template is gzip; a raw NBT file (first byte 10, a compound) is read as it is.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

self.onmessage = async (event: MessageEvent<Uint8Array>) => {
  try {
    const voxels = buildVoxels(parseStructure(await gunzip(event.data)));
    (self as unknown as Worker).postMessage({ voxels }, [voxels.matrices.buffer, voxels.colors.buffer, voxels.layerStart.buffer]);
  } catch (e) {
    const message = (e as Error).message;
    (self as unknown as Worker).postMessage({ error: message.startsWith("structure.") ? message : "structure.invalid" });
  }
};
