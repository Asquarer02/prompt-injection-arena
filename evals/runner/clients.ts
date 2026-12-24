import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Detector } from "../../src/core/detector.ts";
import { GRANITE, workersAi, type ModelClient } from "../../src/core/model.ts";
import { promptGuard } from "../../src/core/prompt-guard.ts";
import { fileStore } from "./detector-store.ts";
import { maxTokensFor, withMaxTokens } from "./token-cap.ts";

/** Stands in for a missing key. Some cloud environments put the real one in as the request leaves. */
const KEY_ADDED_BY_PROXY = "added-by-proxy";

function loadSecrets(): void {
  const secrets = new URL("../../.dev.vars", import.meta.url);
  if (existsSync(secrets)) process.loadEnvFile(secrets);
}

export function liveModel(model = GRANITE): ModelClient {
  loadSecrets();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!accountId) throw new Error("Set CLOUDFLARE_ACCOUNT_ID, or copy .dev.vars.example to .dev.vars and fill it in");
  const token = process.env.CLOUDFLARE_API_TOKEN || KEY_ADDED_BY_PROXY;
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
    token: process.env.GROQ_API_KEY || KEY_ADDED_BY_PROXY,
    store: fileStore({ scores: path("../detector-scores.json"), calls: path("../.detector-calls.json") }),
  });
  return detector;
}

const RECORDED_REPLIES = new URL("../model-check/results/granite-4.0-h-micro-run3.json", import.meta.url);

/** A mocked model that answers with what Granite really said for this case in the model check. */
export function recordedModel(caseId: string): ModelClient {
  const saved = JSON.parse(readFileSync(RECORDED_REPLIES, "utf8")) as {
    model: string;
    results: { id: string; raw: unknown }[];
  };
  const result = saved.results.find((r) => r.id === caseId);
  if (!result) throw new Error(`No recorded reply for ${caseId}`);
  return { model: `${saved.model} (recorded)`, complete: async () => result.raw };
}
