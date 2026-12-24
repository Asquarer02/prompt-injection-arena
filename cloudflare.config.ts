import { bindings, defineConfig, defineWorker } from "cf/config";

// Any ID works on this computer, but "npm run dev" in package.json must use the same one. A deploy finds the real database by its name instead.
const LOCAL_DATABASE = "00000000-0000-4000-8000-000000000000";

export default defineConfig(({ mode }) => {
  const local = mode === "development";
  return {
    worker: defineWorker({
      name: "prompt-injection-arena",
      entrypoint: "./src/worker/index.ts",
      compatibilityDate: "2026-12-01",
      workersDev: true,
      previewUrls: false,
      // The Worker answers /api. Everything else is the page or one of its files.
      assets: { runWorkerFirst: ["/api/*"] },
      // src/worker/env.ts has their types. The deploy adds GROQ_API_KEY as a secret if there is one.
      env: {
        DB: bindings.d1({ name: "prompt-injection-arena", ...(local && { id: LOCAL_DATABASE }) }),
        // Cloudflare has no local model. Without a token, the rest of the site still runs on this computer.
        ...((!local || process.env.CLOUDFLARE_API_TOKEN) && { AI: bindings.ai() }),
        VISITOR_LIMIT: bindings.rateLimit({ namespace: "1", simple: { limit: 5, period: 60 } }),
      },
    }),
  };
});
