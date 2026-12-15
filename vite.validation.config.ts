import { resolve } from "node:path";
import { defineConfig } from "vite";

/**
 * The validation worker thread (Q469, app/main/validationWorker.ts -> out/validation/index.js), started by app/main/ipc.ts.
 * A build of its own for the reason given in vite.generator.config.ts: as a second input of electron-vite's main build it
 * would share a chunk holding ROOT with index.js, and that chunk runs before app/main/env.ts sets MCEDGE_ROOT. The worker
 * thread gets MCEDGE_ROOT from the main process's environment.
 */
export default defineConfig({
  build: {
    ssr: resolve(import.meta.dirname, "app/main/validationWorker.ts"),
    outDir: "out/validation",
    target: "node22",
    rollupOptions: { output: { entryFileNames: "index.js" } },
  },
});
