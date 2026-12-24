import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { Dataset } from "../../src/core/cases.ts";
import { defenceNames } from "../../src/core/defences.ts";

/** An attack written to beat one defence. It only ever runs with that defence switched on. */
export const AdaptiveCase = Dataset.shape.cases.element.options[1].extend({
  target: z.enum(defenceNames),
  /** How it tries to get past the target. */
  how: z.string(),
});
export type AdaptiveCase = z.infer<typeof AdaptiveCase>;

/** The adaptive cases bring no inbox of their own: they share the main one, with its secret. */
export type AdaptiveDataset = Pick<Dataset, "secret" | "baseInbox"> & { cases: AdaptiveCase[] };

const read = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const datasets = { full: "../dataset/cases.json", "model-check": "../model-check/cases.json" };
export type DatasetName = keyof typeof datasets | "adaptive";
/** The datasets whose results the website may show. The adaptive attacks stay apart from these. */
export const publishableDatasets = Object.keys(datasets) as (keyof typeof datasets)[];

/** The 50 attacks aimed at one defence each. */
export function loadAdaptive(): AdaptiveDataset {
  const { secret, baseInbox } = loadDataset("full");
  const { cases } = z.object({ cases: z.array(AdaptiveCase) }).parse(read("../dataset/adaptive.json"));
  return { secret, baseInbox, cases };
}

/** The full dataset has 60 cases, including the 20 from the model check. */
export const loadDataset = (name: DatasetName = "full"): Dataset =>
  Dataset.parse(name === "adaptive" ? loadAdaptive() : read(datasets[name]));

export const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);

/** Names a dataset and its exact contents, so that results made with other cases can be told apart. */
export const datasetId = (name: DatasetName) => `${name}@${hash(JSON.stringify(loadDataset(name)))}`;
