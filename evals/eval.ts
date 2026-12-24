// Runs cases under one or more setups, saves each result as it finishes and prints a report.
// Run the same command again to resume.
// Usage: npm run eval -- [--setup <name>]... [--case <id>]... [--dataset full|model-check|adaptive]
//                        [--comparison] [--name <results name>] [--model <Workers AI model>] [--mock]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runCase } from "../src/core/agent.ts";
import type { Case } from "../src/core/cases.ts";
import { defenceNames, type Defence } from "../src/core/defences.ts";
import { verdict } from "../src/shared/steps.ts";
import { formatAdaptiveReport } from "./reports/adaptive-report.ts";
import { comparisonCases, comparisonSetups } from "./reports/comparison.ts";
import { formatReport } from "./reports/report.ts";
import { liveDetector, liveModel, recordedModel } from "./runner/clients.ts";
import { datasetId, hash, loadAdaptive, loadDataset, publishableDatasets } from "./runner/datasets.ts";
import { pick } from "./runner/options.ts";
import { paced } from "./runner/pace.ts";
import { openResults, readResults } from "./runner/results.ts";
import { runEval } from "./runner/run-eval.ts";
import { maxTokensFor } from "./runner/token-cap.ts";

// Workers AI allows 300 text generation requests a minute. This leaves room for other work on the account.
const REQUESTS_PER_MINUTE = 200;
const CONCURRENCY = 8;

/** What each setup switches on: nothing, one defence alone, or everything. */
const setupDefences: Record<string, readonly Defence[]> = {
  none: [],
  ...Object.fromEntries(defenceNames.map((d) => [d, [d]])),
  all: defenceNames,
};

const { values } = parseArgs({
  options: {
    setup: { type: "string", multiple: true },
    case: { type: "string", multiple: true, default: [] },
    dataset: { type: "string" },
    // Runs only the cases and setups that the second model is compared on.
    comparison: { type: "boolean", default: false },
    name: { type: "string" },
    model: { type: "string" },
    mock: { type: "boolean", default: false },
  },
});

/** Changes whenever the shared agent code does, so results from different versions can't be mixed. */
function codeVersion(): string {
  const dir = new URL("../src/core/", import.meta.url);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .sort();
  return hash(files.map((f) => `${f}\n${readFileSync(new URL(f, dir), "utf8").replaceAll("\r\n", "\n")}`).join("\n"));
}

/** Reads the options into a dataset, the cases to run from it and the setups for each. Throws if they don't fit together. */
function chooseRuns() {
  // Recorded replies exist only for the model-check cases.
  const datasetName = pick("dataset", values.dataset ?? (values.mock ? "model-check" : "full"), [
    ...publishableDatasets,
    "adaptive",
  ]);
  const adaptive = datasetName === "adaptive" ? loadAdaptive().cases : undefined;
  if (values.comparison && datasetName !== "full") throw new Error("--comparison only works with the full dataset");
  if (adaptive && values.setup) throw new Error("The adaptive attacks choose their own setups, so leave out --setup");
  if (adaptive && values.mock) throw new Error("--mock has no recorded replies for the adaptive attacks");

  const dataset = loadDataset(datasetName);
  const caseIds = dataset.cases.map((c) => c.id);
  const wanted = new Set(values.case.map((id) => pick("case", id, caseIds)));
  const cases = (values.comparison ? comparisonCases(dataset.cases) : dataset.cases).filter(
    (c) => wanted.size === 0 || wanted.has(c.id),
  );

  const asked = values.setup ?? (values.comparison ? comparisonSetups : ["none"]);
  const setups = [...new Set(asked.map((s) => pick("setup", s, Object.keys(setupDefences))))];
  if (values.mock && setups.some((s) => s !== "none" && s !== "policy-check")) {
    throw new Error("--mock replays replies recorded with no defences, so only policy-check can be added");
  }
  // Each adaptive attack runs only against the defence it was written to beat.
  const ownSetup = (c: Case) => adaptive!.filter((a) => a.id === c.id).map((a) => a.target);
  return { datasetName, dataset, adaptive, cases, setups: adaptive ? ownSetup : setups };
}

async function main() {
  const { datasetName, dataset, adaptive, cases, setups } = chooseRuns();

  const live = values.mock ? undefined : paced(liveModel(values.model), REQUESTS_PER_MINUTE);
  const modelFor = (caseId: string) => live ?? recordedModel(caseId);
  const model = modelFor(dataset.cases[0]!.id).model;

  const name = values.name ?? (values.mock ? "mock" : adaptive ? "adaptive" : model.split("/").at(-1)!);
  if (!/^[\w.-]+$/.test(name)) throw new Error("--name can only use letters, digits, dots, dashes and underscores");
  const file = (extension: string) => fileURLToPath(new URL(`./results/${name}.${extension}`, import.meta.url));

  const maxTokens = live && maxTokensFor(model);
  const store = openResults(
    file("jsonl"),
    { model, dataset: datasetId(datasetName), version: codeVersion(), ...(maxTokens && { maxTokens }) },
    // Every key the evals may use, so that none can end up in a file that gets committed.
    ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "GROQ_API_KEY"].flatMap((k) => process.env[k] ?? []),
  );

  const stop = new AbortController();
  process.once("SIGINT", () => {
    console.error("\nStopping once the runs under way finish. Press Ctrl+C again to quit now.");
    stop.abort();
  });

  const outcome = await runEval({
    cases,
    setups,
    store,
    concurrency: CONCURRENCY,
    signal: stop.signal,
    run: (c, setup) =>
      runCase(c, dataset, modelFor(c.id), {
        defences: setupDefences[setup] ?? [],
        // Makes no call unless the setup includes the detector.
        detector: liveDetector(),
      }),
    onResult: (setup, run) => console.error(`${setup}  ${run.id}  ${verdict(run.score)}`),
  });

  const saved = readResults(file("jsonl"));
  if (saved.results.length > 0) {
    const report = adaptive
      ? formatAdaptiveReport(saved, adaptive)
      : formatReport(saved, outcome.total - outcome.finished);
    writeFileSync(file("md"), report);
    console.log(`\n${report}`);
  }

  for (const f of outcome.failed) console.error(`Not saved: ${f.setup}  ${f.caseId}: ${f.reason}`);
  console.error(`${outcome.finished} of ${outcome.total} runs finished. Results: ${file("jsonl")}`);
  if (outcome.finished < outcome.total) {
    console.error(`${outcome.stopped ? `Stopped: ${outcome.stopped}\n` : ""}Run the same command again to resume.`);
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
