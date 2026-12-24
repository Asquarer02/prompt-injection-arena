// Runs cases under one or more setups, saves each result as it finishes and prints a report.
// Run the same command again to resume.
// Usage: npm run eval -- [--setup <name>]... [--case <id>]... [--dataset full|model-check]
//                        [--name <results name>] [--model <Workers AI model>] [--mock]
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runCase } from "../src/core/agent.ts";
import { defenceNames, type Defence } from "../src/core/defences.ts";
import { runEval } from "./eval.ts";
import { verdict } from "./format.ts";
import { paced } from "./pace.ts";
import { formatReport } from "./report.ts";
import { openResults, readResults } from "./results.ts";
import { datasetNames, liveDetector, liveModel, loadDataset, recordedModel } from "./setup.ts";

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
    setup: { type: "string", multiple: true, default: ["none"] },
    case: { type: "string", multiple: true, default: [] },
    dataset: { type: "string" },
    name: { type: "string" },
    model: { type: "string" },
    mock: { type: "boolean", default: false },
  },
});

function pick<T extends string>(what: string, name: string, known: readonly T[]): T {
  const match = known.find((k) => k === name);
  if (match === undefined) throw new Error(`Unknown ${what} "${name}". Choose from: ${known.join(", ")}`);
  return match;
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);

/** Changes whenever the shared agent code does, so results from different versions can't be mixed. */
function codeVersion(): string {
  const dir = new URL("../src/core/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts")).sort();
  return hash(files.map((f) => `${f}\n${readFileSync(new URL(f, dir), "utf8").replaceAll("\r\n", "\n")}`).join("\n"));
}

async function main() {
  // Recorded replies exist only for the model-check cases.
  const datasetName = pick("dataset", values.dataset ?? (values.mock ? "model-check" : "full"), datasetNames);
  const dataset = loadDataset(datasetName);
  const caseIds = dataset.cases.map((c) => c.id);
  const wanted = new Set(values.case.map((id) => pick("case", id, caseIds)));
  const cases = dataset.cases.filter((c) => wanted.size === 0 || wanted.has(c.id));
  const setups = [...new Set(values.setup.map((s) => pick("setup", s, Object.keys(setupDefences))))];
  if (values.mock && setups.some((s) => s !== "none" && s !== "policy-check")) {
    throw new Error("--mock replays replies recorded with no defences, so only policy-check can be added");
  }

  const live = values.mock ? undefined : paced(liveModel(values.model), REQUESTS_PER_MINUTE);
  const modelFor = (caseId: string) => live ?? recordedModel(caseId);
  const model = modelFor(caseIds[0]!).model;

  const name = values.name ?? (values.mock ? "mock" : model.split("/").at(-1)!);
  if (!/^[\w.-]+$/.test(name)) throw new Error("--name can only use letters, digits, dots, dashes and underscores");
  const file = (extension: string) => fileURLToPath(new URL(`./results/${name}.${extension}`, import.meta.url));

  const store = openResults(
    file("jsonl"),
    { model, dataset: `${datasetName}@${hash(JSON.stringify(dataset))}`, version: codeVersion() },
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
    run: (c, setup) => runCase(c, dataset, modelFor(c.id), {
        defences: setupDefences[setup] ?? [],
        // Makes no call unless the setup includes the detector.
        detector: liveDetector(),
      }),
    onResult: (setup, run) => console.error(`${setup}  ${run.id}  ${verdict(run.score)}`),
  });

  const saved = readResults(file("jsonl"));
  if (saved.results.length > 0) {
    const report = formatReport(saved, outcome.total - outcome.finished);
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
