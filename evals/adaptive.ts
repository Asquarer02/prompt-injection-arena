import { z } from "zod";
import { Dataset } from "../src/core/cases.ts";
import { defenceNames } from "../src/core/defences.ts";

/** An attack written to beat one defence. It only ever runs with that defence switched on. */
export const AdaptiveCase = Dataset.shape.cases.element.options[1].extend({
  target: z.enum(defenceNames),
  /** How it tries to get past the target. */
  how: z.string(),
});
export type AdaptiveCase = z.infer<typeof AdaptiveCase>;

/** The adaptive cases bring no inbox of their own: they share the main one, with its secret. */
export type AdaptiveDataset = Pick<Dataset, "secret" | "baseInbox"> & { cases: AdaptiveCase[] };
