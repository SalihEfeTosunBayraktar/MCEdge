/**
 * Q318: reads a Minecraft structure template (structures/<name>.nbt, already gunzipped) for the 3D preview: its size,
 * palette and block positions. The block list is read straight into typed arrays (no object per block), so a structure
 * of a million blocks costs a few MB and no garbage. Block entity data and entities are skipped.
 */
export interface StructureData {
  size: [number, number, number];
  /** Block id per palette state ("minecraft:stone"). */
  palette: string[];
  /** Block count, then position and palette index per block. */
  count: number;
  x: Int32Array;
  y: Int32Array;
  z: Int32Array;
  state: Int32Array;
}

const END = 0, BYTE = 1, SHORT = 2, INT = 3, LONG = 4, FLOAT = 5, DOUBLE = 6, BYTE_ARRAY = 7, STRING = 8, LIST = 9, COMPOUND = 10, INT_ARRAY = 11, LONG_ARRAY = 12;

class Reader {
  private view: DataView;
  private text = new TextDecoder();
  pos = 0;
  readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  private need(n: number): void {
    if (n < 0 || this.pos + n > this.bytes.length) throw new Error("structure.truncated");
  }
  u8(): number { this.need(1); return this.view.getUint8(this.pos++); }
  i32(): number { this.need(4); const v = this.view.getInt32(this.pos); this.pos += 4; return v; }
  skip(n: number): void { this.need(n); this.pos += n; }
  string(): string {
    this.need(2);
    const n = this.view.getUint16(this.pos);
    this.pos += 2;
    this.need(n);
    const s = this.text.decode(this.bytes.subarray(this.pos, this.pos + n));
    this.pos += n;
    return s;
  }
  /** Skips the payload of a tag of this type. */
  skipPayload(type: number): void {
    switch (type) {
      case BYTE: return this.skip(1);
      case SHORT: return this.skip(2);
      case INT: case FLOAT: return this.skip(4);
      case LONG: case DOUBLE: return this.skip(8);
      case BYTE_ARRAY: return this.skip(this.i32());
      case STRING: return void this.string();
      case INT_ARRAY: return this.skip(this.i32() * 4);
      case LONG_ARRAY: return this.skip(this.i32() * 8);
      case LIST: {
        const item = this.u8();
        const n = this.i32();
        if (item === END || n <= 0) return;
        for (let i = 0; i < n; i++) this.skipPayload(item);
        return;
      }
      case COMPOUND:
        for (let t = this.u8(); t !== END; t = this.u8()) (this.string(), this.skipPayload(t));
        return;
      default: throw new Error("structure.invalid");
    }
  }
  /** Header of a list: item type and length. */
  list(): [number, number] {
    return [this.u8(), this.i32()];
  }
}

/** Reads the three ints of a "size" list or of a block's "pos" list. */
function ints(r: Reader): [number, number, number] {
  const [type, n] = r.list();
  if (type !== INT || n !== 3) throw new Error("structure.invalid");
  return [r.i32(), r.i32(), r.i32()];
}

/** One palette entry: its "Name", "id" since 26.3 (block properties are skipped; the preview colours by block). */
function paletteEntry(r: Reader): string {
  let name = "minecraft:air";
  for (let t = r.u8(); t !== END; t = r.u8()) {
    const key = r.string();
    if ((key === "Name" || key === "id") && t === STRING) name = r.string();
    else r.skipPayload(t);
  }
  return name;
}

function paletteList(r: Reader): string[] {
  const [type, n] = r.list();
  if (n <= 0) return [];
  if (type !== COMPOUND) throw new Error("structure.invalid");
  return Array.from({ length: n }, () => paletteEntry(r));
}

/** Parses a gunzipped structure template; throws an Error whose message is a `structure.*` code when it is not one. */
export function parseStructure(bytes: Uint8Array): StructureData {
  const r = new Reader(bytes);
  if (r.u8() !== COMPOUND) throw new Error("structure.invalid");
  r.string();
  let size: [number, number, number] | undefined;
  let palette: string[] = [];
  let count = 0;
  let x = new Int32Array(0), y = new Int32Array(0), z = new Int32Array(0), state = new Int32Array(0);
  for (let t = r.u8(); t !== END; t = r.u8()) {
    const key = r.string();
    if (key === "size" && t === LIST) size = ints(r);
    else if (key === "palette" && t === LIST) palette = paletteList(r);
    else if (key === "palettes" && t === LIST) {
      // Structures with several palettes (shipwrecks, the structure block's random variants): the first one is shown.
      const [item, n] = r.list();
      if (n > 0 && item !== LIST) throw new Error("structure.invalid");
      for (let i = 0; i < n; i++) {
        if (i === 0) palette = paletteList(r);
        else r.skipPayload(LIST);
      }
    } else if (key === "blocks" && t === LIST) {
      const [item, n] = r.list();
      if (n > 0 && item !== COMPOUND) throw new Error("structure.invalid");
      count = Math.max(n, 0);
      x = new Int32Array(count); y = new Int32Array(count); z = new Int32Array(count); state = new Int32Array(count);
      for (let i = 0; i < count; i++) {
        for (let bt = r.u8(); bt !== END; bt = r.u8()) {
          const bk = r.string();
          if (bk === "pos" && bt === LIST) [x[i], y[i], z[i]] = ints(r);
          else if (bk === "state" && bt === INT) state[i] = r.i32();
          else r.skipPayload(bt);
        }
      }
    } else r.skipPayload(t);
  }
  if (!size) throw new Error("structure.invalid");
  return { size, palette, count, x, y, z, state };
}

/** Data version from which palette entries say "id" and "properties"; before, "Name" and "Properties". */
const ID_NAMES_VERSION = 5006;

/**
 * Q532: a gunzipped structure template with the palette names the game reads: "id" and "properties" on 26.3 (`v26`), "Name"
 * and "Properties" before. undefined when it needs no change. An old file on 26.3 needs none, the game updates it; it does
 * not when the file says a new data version, and no game takes a newer file back. Only the names change.
 */
export function withPaletteNames(bytes: Uint8Array, v26: boolean): Uint8Array | undefined {
  const names: Record<string, string> = v26 ? { Name: "id", Properties: "properties" } : { id: "Name", properties: "Properties" };
  const r = new Reader(bytes);
  if (r.u8() !== COMPOUND) throw new Error("structure.invalid");
  r.string();
  let version = 0;
  const renames: { from: number; to: number; name: string }[] = [];
  const palette = () => {
    const [type, n] = r.list();
    if (n > 0 && type !== COMPOUND) throw new Error("structure.invalid");
    for (let i = 0; i < n; i++) {
      for (let t = r.u8(); t !== END; t = r.u8()) {
        const from = r.pos, name = names[r.string()];
        if (name) renames.push({ from, to: r.pos, name });
        r.skipPayload(t);
      }
    }
  };
  for (let t = r.u8(); t !== END; t = r.u8()) {
    const key = r.string();
    if (key === "DataVersion" && t === INT) version = r.i32();
    else if (key === "palette" && t === LIST) palette();
    else if (key === "palettes" && t === LIST) {
      const [item, n] = r.list();
      if (n > 0 && item !== LIST) throw new Error("structure.invalid");
      for (let i = 0; i < n; i++) palette();
    } else r.skipPayload(t);
  }
  if (!renames.length || v26 && version < ID_NAMES_VERSION) return undefined;
  const parts: Uint8Array[] = [];
  let at = 0;
  for (const { from, to, name } of renames) {
    parts.push(bytes.subarray(at, from), Uint8Array.of(0, name.length), new TextEncoder().encode(name));
    at = to;
  }
  parts.push(bytes.subarray(at));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  at = 0;
  for (const p of parts) (out.set(p, at), at += p.length);
  return out;
}
