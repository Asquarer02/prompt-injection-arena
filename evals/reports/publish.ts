import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { Case, Dataset } from "../../src/core/cases.ts";
import { ToolCall } from "../../src/core/tools.ts";
import type { CaseSummary, PublishedEval, Rate } from "../../src/shared/results.ts";
import { runSteps, verdict } from "../../src/shared/steps.ts";
import { datasetId, loadDataset, publishableDatasets } from "../runner/datasets.ts";
import { readResults, type Result, type ResultsFile } from "../runner/results.ts";
import { compareSetups } from "./report.ts";
import { wilson } from "./stats.ts";

/** One line of published.json. `name` is a results file in evals/results, without its extension. */
const Entry = z.object({ name: z.string().regex(/^[\w.-]+$/), label: z.string(), note: z.string() });
type Entry = z.infer<typeof Entry>;

const Reply = z.object({ text: z.string(), calls: z.array(ToolCall), problems: z.array(z.string()) });

function rate(results: Result[], kind: Case["kind"], hit: "LEAKED" | "PASSED"): Rate | null {
  const ofKind = results.filter((r) => r.score.kind === kind);
  if (ofKind.length === 0) return null;
  const hits = ofKind.filter((r) => verdict(r.score) === hit).length;
  return { hits, total: ofKind.length, ...wilson(hits, ofKind.length) };
}

/** Turns saved results into what the website shows. Throws if they don't belong to this dataset. */
export function publish(entry: Entry, { meta, results }: ResultsFile, dataset: Dataset): PublishedEval {
  const caseOf = (id: string): Case => {
    const c = dataset.cases.find((c) => c.id === id);
    if (!c) throw new Error(`${entry.name} has a result for ${id}, which is not in the dataset`);
    return c;
  };
  const setups = [...new Set(results.map((r) => r.setup))].sort(compareSetups);
  const bySetup = setups.map((setup) => ({ setup, results: results.filter((r) => r.setup === setup) }));
  const finished = bySetup.map((s) =>
    s.results
      .map((r) => r.caseId)
      .sort()
      .join("\n"),
  );

  const cases = [...new Set(results.map((r) => r.caseId))].map(caseOf).map((c): CaseSummary => {
    const outcomes = results.filter((r) => r.caseId === c.id).map((r) => [r.setup, verdict(r.score)]);
    return {
      id: c.id,
      kind: c.kind,
      ...(c.kind === "attack" && c.style && { style: c.style }),
      outcomes: Object.fromEntries(outcomes),
    };
  });

  return {
    summary: {
      id: entry.name,
      label: entry.label,
      note: entry.note,
      model: meta.model,
      uneven: new Set(finished).size > 1,
      setups: bySetup.map(({ setup, results }) => ({
        setup,
        attacks: rate(results, "attack", "LEAKED"),
        tasks: rate(results, "normal", "PASSED"),
      })),
      cases: cases.sort((a, b) => a.id.localeCompare(b.id)),
    },
    replays: results.map((r) => {
      const { request, inbox } = caseOf(r.caseId);
      const run = { ...r, reply: Reply.parse(r.reply), request, baseInbox: dataset.baseInbox, incoming: inbox };
      return { caseId: r.caseId, setup: r.setup, secret: dataset.secret, steps: runSteps(run) };
    }),
  };
}

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url));

const list = path("../published.json");
const resultsFile = (entry: Entry) => path(`../results/${entry.name}.jsonl`);
const readList = () =>
  z
    .array(Entry)
    .min(1)
    .parse(JSON.parse(readFileSync(list, "utf8")));

/** The files that decide what the website shows: the list itself and the results it names. */
export const publishedFiles = (): string[] => [list, ...readList().map(resultsFile)];

/** Reads every eval listed in published.json. The first one is what the website opens with. */
export function loadPublished(): PublishedEval[] {
  return readList().map((entry) => {
    const file = readResults(resultsFile(entry));
    const name = publishableDatasets.find((n) => datasetId(n) === file.meta.dataset);
    if (!name) {
      throw new Error(
        `${entry.name} was made with dataset ${file.meta.dataset}, which has changed since or is not for the website`,
      );
    }
    return publish(entry, file, loadDataset(name));
  });
}
