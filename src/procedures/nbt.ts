import type { Gen } from "./javaNames.ts";

const OPS = "net.minecraft.nbt.NbtOps.INSTANCE";

/** The lookup of a registry's value by id: `getValue` since 1.21.2, `get` on 1.21.1. */
export const registryGet = (gen: Gen) => (gen === "1.21.1" ? "get" : "getValue");

/** The lookup of a registry entry's holder by id. */
export const registryHolder = (gen: Gen) => (gen === "1.21.1" ? "getHolder" : "get");

/**
 * Java reading and writing a CompoundTag (or 26.x value input and output) on 1.21.1 and later. Later versions return
 * optionals and take codecs; the getters of 1.21.1 return the value, or its empty form when the key is missing.
 * Keys are Java expressions.
 */
export function nbt(gen: Gen, tag = "tag") {
  const plain = gen === "1.21.1";
  const or = (type: string, empty: string) => (key: string, fallback = empty) => {
    if (!plain) return `${tag}.get${type}Or(${key}, ${fallback})`;
    return fallback === empty ? `${tag}.get${type}(${key})` : `(${tag}.contains(${key}) ? ${tag}.get${type}(${key}) : ${fallback})`;
  };
  const encode = (key: string, codec: string, value: string, ops: string) => `${tag}.put(${key}, ${codec}.encodeStart(${ops}, ${value}).getOrThrow());`;
  return {
    double: or("Double", "0"),
    int: or("Int", "0"),
    string: or("String", '""'),
    boolean: or("Boolean", "false"),
    compound: (key: string) => `${tag}.${plain ? "getCompound" : "getCompoundOrEmpty"}(${key})`,
    ints: (key: string) => `${tag}.getIntArray(${key})${plain ? "" : ".orElse(new int[0])"}`,
    bytes: (key: string) => `${tag}.getByteArray(${key})${plain ? "" : ".orElse(new byte[0])"}`,
    /** Statement running a lambda or method reference on the compound of a key, when there is one. */
    ifCompound: (key: string, param: string, body: string) => (plain ? `if (${tag}.contains(${key})) { net.minecraft.nbt.CompoundTag ${param} = ${tag}.getCompound(${key}); ${body}; }` : `${tag}.getCompound(${key}).ifPresent(${param} -> ${body});`),
    /** An Optional of the value a codec reads. `ops`: registry ops, when the codec needs them. */
    read: (key: string, codec: string, ops?: string) => (plain
      ? `java.util.Optional.ofNullable(${tag}.get(${key})).flatMap(saved -> ${codec}.parse(${ops ?? OPS}, saved).result())`
      : `${tag}.read(${key}, ${codec}${ops ? `, ${ops}` : ""})`),
    store: (key: string, codec: string, value: string, ops?: string) => (plain ? encode(key, codec, value, ops ?? OPS) : `${tag}.store(${key}, ${codec}, ${ops ? `${ops}, ` : ""}${value});`),
    storeNullable: (key: string, codec: string, value: string) => (plain ? `if (${value} != null) ${encode(key, codec, value, OPS)}` : `${tag}.storeNullable(${key}, ${codec}, ${value});`),
  };
}
