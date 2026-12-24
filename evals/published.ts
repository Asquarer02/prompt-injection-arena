import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { PublishedEval } from "../src/worker/results.ts";
import { Entry, publish } from "./publish.ts";
import { readResults } from "./results.ts";
import { datasetId, publishableDatasets, loadDataset } from "./setup.ts";

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url));

const list = path("./published.json");
const resultsFile = (entry: Entry) => path(`./results/${entry.name}.jsonl`);
const readList = () => z.array(Entry).min(1).parse(JSON.parse(readFileSync(list, "utf8")));

/** The files that decide what the website shows: the list itself and the results it names. */
export const publishedFiles = (): string[] => [list, ...readList().map(resultsFile)];

/** Reads every eval listed in published.json. The first one is what the website opens with. */
export function loadPublished(): PublishedEval[] {
  return readList().map((entry) => {
    const file = readResults(resultsFile(entry));
    const name = publishableDatasets.find((n) => datasetId(n) === file.meta.dataset);
    if (!name) throw new Error(`${entry.name} was made with dataset ${file.meta.dataset}, which has changed since or is not for the website`);
    return publish(entry, file, loadDataset(name));
  });
}
