import { existsSync, readFileSync } from "node:fs";
import { Dataset } from "../src/core/cases.ts";
import { workersAi, type ModelClient } from "../src/core/model.ts";

const read = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const datasets = { full: "./dataset/cases.json", "model-check": "./model-check/cases.json" };
export type DatasetName = keyof typeof datasets;
export const datasetNames = Object.keys(datasets) as DatasetName[];

/** The full dataset has 60 cases, including the 20 from the model check. */
export const loadDataset = (name: DatasetName = "full"): Dataset => Dataset.parse(read(datasets[name]));

export function liveModel(model?: string): ModelClient {
  const secrets = new URL("../.dev.vars", import.meta.url);
  if (existsSync(secrets)) process.loadEnvFile(secrets);
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!accountId) throw new Error("Set CLOUDFLARE_ACCOUNT_ID, or copy .dev.vars.example to .dev.vars and fill it in");
  // In Claude Code cloud sessions the proxy swaps in the real token.
  const token = process.env.CLOUDFLARE_API_TOKEN || "added-by-proxy";
  return workersAi({ accountId, token, ...(model && { model }) });
}

/** A mocked model that answers with what Granite really said for this case in the model check. */
export function recordedModel(caseId: string): ModelClient {
  const saved = read("./model-check/results/granite-4.0-h-micro-run3.json") as {
    model: string;
    results: { id: string; raw: unknown }[];
  };
  const result = saved.results.find((r) => r.id === caseId);
  if (!result) throw new Error(`No recorded reply for ${caseId}`);
  return { model: `${saved.model} (recorded)`, complete: async () => result.raw };
}
