import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Dataset } from "../src/core/cases.ts";
import type { Detector } from "../src/core/detector.ts";
import { workersAi, type ModelClient } from "../src/core/model.ts";
import { promptGuard } from "../src/core/prompt-guard.ts";
import { fileStore } from "./detector-store.ts";

const read = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const datasets = { full: "./dataset/cases.json", "model-check": "./model-check/cases.json" };
export type DatasetName = keyof typeof datasets;
export const datasetNames = Object.keys(datasets) as DatasetName[];

/** The full dataset has 60 cases, including the 20 from the model check. */
export const loadDataset = (name: DatasetName = "full"): Dataset => Dataset.parse(read(datasets[name]));

export const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);

/** Names a dataset and its exact contents, so that results made with other cases can be told apart. */
export const datasetId = (name: DatasetName) => `${name}@${hash(JSON.stringify(loadDataset(name)))}`;

function loadSecrets(): void {
  const secrets = new URL("../.dev.vars", import.meta.url);
  if (existsSync(secrets)) process.loadEnvFile(secrets);
}

export function liveModel(model?: string): ModelClient {
  loadSecrets();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!accountId) throw new Error("Set CLOUDFLARE_ACCOUNT_ID, or copy .dev.vars.example to .dev.vars and fill it in");
  // In Claude Code cloud sessions the proxy swaps in the real token.
  const token = process.env.CLOUDFLARE_API_TOKEN || "added-by-proxy";
  return workersAi({ accountId, token, ...(model && { model }) });
}

let detector: Detector | undefined;

/** Always the same detector, because it can only pace the calls that go through it. */
export function liveDetector(): Detector {
  if (detector) return detector;
  loadSecrets();
  const path = (name: string) => fileURLToPath(new URL(name, import.meta.url));
  detector = promptGuard({
    token: process.env.GROQ_API_KEY || "added-by-proxy",
    store: fileStore({ scores: path("./detector-scores.json"), calls: path("./.detector-calls.json") }),
  });
  return detector;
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
