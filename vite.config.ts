import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { loadPublished, publishedFiles } from "./evals/published.ts";

/** Puts the published eval results into the Worker, so that new results need no change to its code. */
function publishedEvals(): Plugin {
  const id = "virtual:published-evals";
  return {
    name: "published-evals",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load(source) {
      if (source !== `\0${id}`) return;
      for (const file of publishedFiles()) this.addWatchFile(file);
      return `export default JSON.parse(${JSON.stringify(JSON.stringify(loadPublished()))});`;
    },
  };
}

export default defineConfig({ plugins: [publishedEvals(), react(), cloudflare()] });
