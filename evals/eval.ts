import type { CaseRun } from "../src/core/agent.ts";
import type { Case } from "../src/core/cases.ts";
import { DailyLimitError, ModelError } from "../src/core/model.ts";
import type { ResultStore } from "./results.ts";

const MAX_FAILURES_IN_A_ROW = 5;

export type EvalOptions = {
  cases: Case[];
  setups: string[];
  store: ResultStore;
  concurrency: number;
  run: (c: Case, setup: string) => Promise<CaseRun>;
  /** Aborting lets runs that are under way finish, then stops. */
  signal?: AbortSignal;
  onResult?: (setup: string, run: CaseRun) => void;
};

export type Outcome = {
  finished: number;
  total: number;
  /** Runs that went wrong and were not saved. Running the eval again retries them. */
  failed: { setup: string; caseId: string; reason: string }[];
  /** Why the eval ended before trying every run, if it did. */
  stopped: string | undefined;
};

/** Runs every case under every setup, skipping finished ones and saving each result as it arrives. */
export async function runEval(options: EvalOptions): Promise<Outcome> {
  const { cases, setups, store, concurrency, run, signal, onResult } = options;
  // One case at a time across all setups, so that a partial eval still compares the same cases.
  const all = cases.flatMap((c) => setups.map((setup) => ({ c, setup })));
  const queue = all.filter(({ c, setup }) => !store.has(setup, c.id));

  const failed: Outcome["failed"] = [];
  let stopped: string | undefined;
  let failuresInARow = 0;

  function handleFailure(error: unknown, setup: string, caseId: string) {
    const reason = error instanceof Error ? error.message : String(error);
    if (error instanceof DailyLimitError) {
      stopped = reason;
      return;
    }
    failed.push({ setup, caseId, reason });
    if (error instanceof ModelError && [400, 401, 403, 404].includes(error.status)) stopped ??= reason;
    else if (++failuresInARow >= MAX_FAILURES_IN_A_ROW) stopped ??= `${failuresInARow} runs failed in a row.`;
  }

  async function worker() {
    while (!stopped) {
      const next = queue.shift();
      if (!next) return;
      if (signal?.aborted) {
        stopped = "Stopped early.";
        return;
      }
      const { c, setup } = next;
      let result: CaseRun;
      try {
        result = await run(c, setup);
      } catch (error) {
        handleFailure(error, setup, c.id);
        continue;
      }
      // Outside the try: failing to save, for example on a full disk, must end the eval.
      store.add(setup, result);
      failuresInARow = 0;
      onResult?.(setup, result);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));

  return { finished: all.filter(({ c, setup }) => store.has(setup, c.id)).length, total: all.length, failed, stopped };
}
