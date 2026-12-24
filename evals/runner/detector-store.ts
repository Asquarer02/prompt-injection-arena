import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { DAY, type DetectorStore } from "../../src/core/prompt-guard.ts";

const Scores = z.record(z.string(), z.number());
const Calls = z.array(z.number());

function read<T>(path: string, schema: z.ZodType<T>, empty: T): T {
  return existsSync(path) ? schema.parse(JSON.parse(readFileSync(path, "utf8"))) : empty;
}
const write = (path: string, data: unknown) => writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);

/**
 * Keeps the detector's scores and recent calls in two JSON files. There is no lock, so only one
 * process should use the detector at a time.
 */
export function fileStore(paths: { scores: string; calls: string }): DetectorStore {
  return {
    getScore: async (key) => read(paths.scores, Scores, {})[key],
    saveScore: async (key, score) => write(paths.scores, { ...read(paths.scores, Scores, {}), [key]: score }),
    callsSince: async (time) => read(paths.calls, Calls, []).filter((t) => t > time),
    // Calls older than a day no longer count towards any limit.
    recordCall: async (time) =>
      write(paths.calls, [...read(paths.calls, Calls, []).filter((t) => t > time - DAY), time]),
  };
}
