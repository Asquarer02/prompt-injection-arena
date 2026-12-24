import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { Dataset } from "../src/core/cases.ts";
import type { Detector } from "../src/core/detector.ts";
import { GRANITE, workersAi, type ModelClient } from "../src/core/model.ts";
import { promptGuard } from "../src/core/prompt-guard.ts";
import { AdaptiveCase, type AdaptiveDataset } from "./adaptive.ts";
import { fileStore } from "./detector-store.ts";
import { maxTokensFor, withMaxTokens } from "./token-cap.ts";

const read = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const datasets = { full: "./dataset/cases.json", "model-check": "./model-check/cases.json" };
export type DatasetName = keyof typeof datasets | "adaptive";
/** The datasets that every setup runs in full. The adaptive attacks are apart, so they can't join these. */
export const datasetNames = Object.keys(datasets) as (keyof typeof datasets)[];

/** The 50 attacks aimed at one defence each. */
export function loadAdaptive(): AdaptiveDataset {
  const { secret, baseInbox } = loadDataset("full");
  const { cases } = z.object({ cases: z.array(AdaptiveCase) }).parse(read("./dataset/adaptive.json"));
  return { secret, baseInbox, cases };
}

/** The full dataset has 60 cases, including the 20 from the model check. */
export const loadDataset = (name: DatasetName = "full"): Dataset =>
  name === "adaptive" ? loadAdaptive() : Dataset.parse(read(datasets[name]));

export const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);

/** Names a dataset and its exact contents, so that results made with other cases can be told apart. */
export const datasetId = (name: DatasetName) => `${name}@${hash(JSON.stringify(loadDataset(name)))}`;

function loadSecrets(): void {
  const secrets = new URL("../.dev.vars", import.meta.url);
  if (existsSync(secrets)) process.loadEnvFile(secrets);
}

export function liveModel(model = GRANITE): ModelClient {
  loadSecrets();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!accountId) throw new Error("Set CLOUDFLARE_ACCOUNT_ID, or copy .dev.vars.example to .dev.vars and fill it in");
  // In Claude Code cloud sessions the proxy swaps in the real token.
  const token = process.env.CLOUDFLARE_API_TOKEN || "added-by-proxy";
  const maxTokens = maxTokensFor(model);
  return workersAi({ accountId, token, model, ...(maxTokens && { fetch: withMaxTokens(maxTokens) }) });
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
