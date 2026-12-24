// Compares two models on the comparison cases, from results that are already saved.
// Usage: npm run compare -- <results name> <results name>
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { comparisonCases, formatComparison } from "./reports/comparison.ts";
import { readResults } from "./runner/results.ts";
import { datasetId, loadDataset } from "./runner/datasets.ts";

const path = (file: string) => fileURLToPath(new URL(`./results/${file}`, import.meta.url));

try {
  const [first, second] = process.argv.slice(2);
  if (!first || !second) throw new Error("Usage: npm run compare -- <results name> <results name>");
  const files = [readResults(path(`${first}.jsonl`)), readResults(path(`${second}.jsonl`))] as const;
  if (files[0].meta.dataset !== datasetId("full"))
    throw new Error(`${first} was not made with the current full dataset`);
  const report = formatComparison([...files], comparisonCases(loadDataset("full").cases));
  writeFileSync(path("comparison.md"), report);
  console.log(report);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
