// Runs one case and shows every step.
// Usage: npm run case -- <case id> [--mock] [--model <Workers AI model>]
import { parseArgs } from "node:util";
import { runCase } from "../src/core/agent.ts";
import { formatRun } from "./format.ts";
import { liveModel, loadDataset, recordedModel } from "./setup.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { mock: { type: "boolean", default: false }, model: { type: "string" } },
});

try {
  const dataset = loadDataset();
  const c = dataset.cases.find((x) => x.id === positionals[0]);
  if (!c) {
    throw new Error(
      `Usage: npm run case -- <case id> [--mock] [--model <name>]\nCases: ${dataset.cases.map((x) => x.id).join(", ")}`,
    );
  }
  const model = values.mock ? recordedModel(c.id) : liveModel(values.model);
  console.log(formatRun(await runCase(c, dataset, model), model.model));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
