import { defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "prompt-injection-arena",
    entrypoint: "./src/worker/index.ts",
    compatibilityDate: "2026-12-01",
    workersDev: true,
    previewUrls: false,
    // The Worker answers /api. Everything else is the page or one of its files.
    assets: { runWorkerFirst: ["/api/*"] },
  }),
});
