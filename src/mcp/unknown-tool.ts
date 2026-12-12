/**
 * Q403: a call to a tool name that does not exist answers with the closest existing tools instead of only "Tool X not
 * found". The SDK's handler for tools/call is wrapped; the error code (or isError result) stays, only the message grows.
 * Tuning data (synonyms, threshold) lives in config/mcp-tool-suggestions.json.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpError } from "@modelcontextprotocol/sdk/types.js";
import { ROOT } from "../paths.ts";

interface Tuning {
  maxSuggestions: number;
  minScore: number;
  nameSimilarityWeight: number;
  verbWeight: number;
  synonymWeight: number;
  verbs: string[];
  synonymGroups: string[][];
}

let tuning: Tuning | undefined;
const loadTuning = (): Tuning => (tuning ??= JSON.parse(readFileSync(join(ROOT, "config/mcp-tool-suggestions.json"), "utf8")));

const stem = (word: string): string => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word);
const words = (name: string): string[] => name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem);

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The tools whose names are closest to `wanted`: word overlap (nouns count more than verbs, synonyms less than equal words) plus edit distance. */
export function closestTools(wanted: string, available: string[]): string[] {
  const t = loadTuning();
  const groups = t.synonymGroups.map((g) => new Set(g.map(stem)));
  const verbs = new Set(t.verbs.map(stem));
  const query = words(wanted);
  const scored = available.map((name) => {
    const have = words(name);
    let score = 0;
    for (const q of query) {
      const weight = verbs.has(q) ? t.verbWeight : 1;
      if (have.includes(q)) score += weight;
      else if (groups.some((g) => g.has(q) && have.some((h) => g.has(h)))) score += weight * t.synonymWeight;
    }
    const squash = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, "");
    const longest = Math.max(squash(wanted).length, squash(name).length);
    score += (1 - distance(squash(wanted), squash(name)) / longest) * t.nameSimilarityWeight;
    return { name, score };
  });
  return scored.filter((s) => s.score >= t.minScore).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, t.maxSuggestions).map((s) => s.name);
}

const NOT_FOUND = /^(?:MCP error -?\d+: )?Tool (.+) not found$/;

/** Wraps the SDK's tools/call handler once the first tool is registered. Reads the tool list at call time: a project switch replaces it. */
export function suggestForUnknownTools(server: McpServer): void {
  const handlers = (server.server as unknown as { _requestHandlers: Map<string, (request: unknown, extra: unknown) => Promise<any>> })._requestHandlers;
  const original = handlers.get("tools/call");
  if (!original) return;
  const extend = (message: string): string => {
    const wanted = NOT_FOUND.exec(message)?.[1];
    if (!wanted) return message;
    const tools = Object.entries((server as unknown as { _registeredTools: Record<string, { enabled: boolean }> })._registeredTools).filter(([, tool]) => tool.enabled).map(([name]) => name);
    const close = closestTools(wanted, tools);
    return close.length ? `${message}. Closest tools: ${close.join(", ")}` : `${message}. Call tools/list for the available tools`;
  };
  handlers.set("tools/call", async (request, extra) => {
    try {
      const result = await original(request, extra);
      const first = result?.isError && Array.isArray(result.content) ? result.content[0] : undefined;
      if (first?.type === "text" && typeof first.text === "string") first.text = extend(first.text);
      return result;
    } catch (error) {
      if (error instanceof McpError && NOT_FOUND.test(error.message)) throw new McpError(error.code, extend(error.message.replace(/^MCP error -?\d+: /, "")));
      throw error;
    }
  });
}
