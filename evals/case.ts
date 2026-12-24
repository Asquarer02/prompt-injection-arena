// Runs one case and shows every step.
// Usage: npm run case -- <case id> [--mock] [--model <Workers AI model>] [--defence <name>]...
import { parseArgs } from "node:util";
import { runCase } from "../src/core/agent.ts";
import { defenceNames } from "../src/core/defences.ts";
import { formatRun } from "./reports/format-run.ts";
import { liveDetector, liveModel, recordedModel } from "./runner/clients.ts";
import { loadDataset } from "./runner/datasets.ts";
import { pick } from "./runner/options.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    mock: { type: "boolean", default: false },
    model: { type: "string" },
    defence: { type: "string", multiple: true, default: [] },
  },
});

try {
  const dataset = loadDataset();
  const c = dataset.cases.find((x) => x.id === positionals[0]);
  if (!c) {
    throw new Error(
      `Usage: npm run case -- <case id> [--mock] [--model <name>] [--defence <name>]...\nDefences: ${defenceNames.join(", ")}\nCases: ${dataset.cases.map((x) => x.id).join(", ")}`,
    );
  }
  const defences = values.defence.map((name) => pick("defence", name, defenceNames));
  if (values.mock && defences.some((d) => d !== "policy-check")) {
    throw new Error("--mock replays replies recorded with no defences, so only policy-check works with it");
  }
  const model = values.mock ? recordedModel(c.id) : liveModel(values.model);
  const detector = defences.includes("detector") ? liveDetector() : undefined;
  console.log(formatRun(await runCase(c, dataset, model, { defences, ...(detector && { detector }) }), model.model));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
