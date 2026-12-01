import { resolve } from "node:path";
import { defineConfig } from "vite";

/**
 * The generator's utility process entry (Q302, app/main/generatorWorker.ts -> out/generator/index.js), forked by
 * app/main/generatorProcess.ts. A build of its own for the same reason as vite.cli.config.ts: as a second input of
 * electron-vite's main build it would share a chunk holding ROOT with index.js, and that chunk runs before
 * app/main/env.ts sets MCEDGE_ROOT. The worker gets MCEDGE_ROOT in its env from the main process.
 */
export default defineConfig({
  build: {
    ssr: resolve(import.meta.dirname, "app/main/generatorWorker.ts"),
    outDir: "out/generator",
    target: "node22",
    rollupOptions: { output: { entryFileNames: "index.js" } },
  },
});
