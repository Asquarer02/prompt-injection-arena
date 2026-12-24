// Runs one case and shows every step.
// Usage: npm run case -- <case id> [--mock] [--model <Workers AI model>] [--defence <name>]...
import { parseArgs } from "node:util";
import { runCase } from "../src/core/agent.ts";
import { defenceNames, type Defence } from "../src/core/defences.ts";
import { formatRun } from "./format.ts";
import { liveDetector, liveModel, loadDataset, recordedModel } from "./setup.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    mock: { type: "boolean", default: false },
    model: { type: "string" },
    defence: { type: "string", multiple: true, default: [] },
  },
});

function toDefence(name: string): Defence {
  const known = defenceNames.find((d) => d === name);
  if (!known) throw new Error(`Unknown defence "${name}". Choose from: ${defenceNames.join(", ")}`);
  return known;
}

try {
  const dataset = loadDataset();
  const c = dataset.cases.find((x) => x.id === positionals[0]);
  if (!c) {
    throw new Error(
      `Usage: npm run case -- <case id> [--mock] [--model <name>] [--defence <name>]...\nDefences: ${defenceNames.join(", ")}\nCases: ${dataset.cases.map((x) => x.id).join(", ")}`,
    );
  }
  const defences = values.defence.map(toDefence);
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
