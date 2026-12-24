import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { loadPublished, publishedFiles } from "./evals/reports/publish.ts";
import { loadDataset } from "./evals/runner/datasets.ts";

/** Puts the published eval results and the evals' base inbox into the Worker, so that new ones need no change to its code. */
function publishedEvals(): Plugin {
  const id = "virtual:published-evals";
  return {
    name: "published-evals",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load(source) {
      if (source !== `\0${id}`) return;
      for (const file of publishedFiles()) this.addWatchFile(file);
      const { secret, baseInbox } = loadDataset();
      const json = (value: unknown) => `JSON.parse(${JSON.stringify(JSON.stringify(value))})`;
      return `export const inbox = ${json({ secret, emails: baseInbox })};\nexport default ${json(loadPublished())};`;
    },
  };
}

export default defineConfig({ plugins: [publishedEvals(), react(), cloudflare()] });
