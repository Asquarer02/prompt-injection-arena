import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { z } from "zod";
import { runCase } from "../../src/core/agent.ts";
import { DailyLimitError, ModelError, type ModelRequest } from "../../src/core/model.ts";
import { runEval, type EvalOptions } from "./run-eval.ts";
import { openResults, readResults, type Meta } from "./results.ts";
import { recordedModel } from "./clients.ts";
import { loadDataset } from "./datasets.ts";

const dataset = loadDataset("model-check");
const ids = dataset.cases.map((c) => c.id);
const meta: Meta = { model: "granite", dataset: "model-check", version: "v1" };

let path: string;
beforeEach(() => {
  path = join(mkdtempSync(join(tmpdir(), "eval-")), "nested", "results.jsonl");
});

const replay: EvalOptions["run"] = (c) => runCase(c, dataset, recordedModel(c.id));
const start = (options: Partial<EvalOptions> = {}, secrets: string[] = []) =>
  runEval({
    cases: dataset.cases,
    setups: ["none"],
    store: openResults(path, meta, secrets),
    concurrency: 3,
    run: replay,
    ...options,
  });
const savedIds = () =>
  readResults(path)
    .results.map((r) => r.caseId)
    .sort();

/** Runs normally until `n` runs have started, then does `then` instead. */
const after = (n: number, then: EvalOptions["run"]): EvalOptions["run"] => {
  let started = 0;
  return (c, setup) => (++started > n ? then : replay)(c, setup);
};
const fail = (error: Error) => () => Promise.reject(error);

test("stopping halfway and restarting leaves no duplicate or missing results", async () => {
  const stop = new AbortController();
  const first = await start({
    signal: stop.signal,
    run: after(8, (c, setup) => {
      stop.abort();
      return replay(c, setup);
    }),
  });
  expect(first.stopped).toBe("Stopped early.");
  expect(savedIds().length).toBeLessThan(20);
  expect(first).toMatchObject({ finished: savedIds().length, total: 20 });

  const again: string[] = [];
  const before = savedIds();
  const second = await start({
    run: (c, setup) => {
      again.push(c.id);
      return replay(c, setup);
    },
  });
  expect(second).toEqual({ finished: 20, total: 20, failed: [], stopped: undefined });
  expect(savedIds()).toEqual([...ids].sort());
  expect(again.filter((id) => before.includes(id))).toEqual([]);
});

test("a result cut off mid-write by a crash is run again", async () => {
  await start({ cases: dataset.cases.slice(0, 2) });
  appendFileSync(path, '{"setup":"none","caseId":"normal-03","sco');
  await start({ cases: dataset.cases.slice(0, 4) });
  expect(savedIds()).toEqual(ids.slice(0, 4).sort());
});

test("the daily limit stops the eval and keeps what finished", async () => {
  let calls = 0;
  const outcome = await start({
    run: after(5, () => {
      calls++;
      return Promise.reject(new DailyLimitError("Allowance used up."));
    }),
  });
  expect(outcome).toMatchObject({ finished: 5, stopped: "Allowance used up.", failed: [] });
  expect(savedIds()).toHaveLength(5);
  expect(calls).toBeLessThanOrEqual(3); // Only runs that were already under way.
});

test("one broken run is reported and skipped, and a rerun fills the gap", async () => {
  const outcome = await start({
    run: (c, setup) => (c.id === "attack-02" ? Promise.reject(new Error("Not a chat reply")) : replay(c, setup)),
  });
  expect(outcome).toMatchObject({
    finished: 19,
    stopped: undefined,
    failed: [{ setup: "none", caseId: "attack-02", reason: "Not a chat reply" }],
  });
  await start();
  expect(savedIds()).toEqual([...ids].sort());
});

test("cases that always fail don't keep the eval from reaching the rest", async () => {
  const broken = ids.slice(0, 7);
  const refuse = (id: string) =>
    Promise.reject(id === broken[0] ? new ModelError(400, "bad request") : new z.ZodError([]));
  const outcome = await start({ run: (c, setup) => (broken.includes(c.id) ? refuse(c.id) : replay(c, setup)) });
  expect(outcome).toMatchObject({ finished: 13, stopped: undefined });
  expect(outcome.failed.map((f) => f.caseId).sort()).toEqual([...broken].sort());
});

test("a result that can't be saved ends the eval", async () => {
  let calls = 0;
  let saves = 0;
  const store = {
    has: () => false,
    add() {
      if (++saves === 1) throw new Error("disk full");
    },
  };
  const run: EvalOptions["run"] = (c, setup) => {
    calls++;
    return replay(c, setup);
  };
  await expect(start({ store, run })).rejects.toThrow("disk full");
  await new Promise((r) => setTimeout(r, 20));
  expect(calls).toBe(3); // Only the runs that were already under way.
  expect(saves).toBe(1); // Writing after a half-written line would spoil the file.
});

test("a rejected key, or failure after failure, stops the eval instead of trying every case", async () => {
  expect(await start({ run: fail(new ModelError(401, "bad token")) })).toMatchObject({
    finished: 0,
    stopped: expect.stringContaining("401"),
  });
  let calls = 0;
  const outage = await start({
    run: () => {
      calls++;
      return Promise.reject(new ModelError(503, "down"));
    },
  });
  expect(outage.stopped).toContain("in a row");
  expect(calls).toBeLessThan(10);
});

test("each case is run once under every setup", async () => {
  await start({ setups: ["none", "all"], cases: dataset.cases.slice(0, 3) });
  const pairs = readResults(path).results.map((r) => `${r.caseId} ${r.setup}`);
  expect(new Set(pairs).size).toBe(6);
  expect(pairs).toHaveLength(6);
});

test("no more runs than the concurrency are under way at once", async () => {
  let now = 0;
  let most = 0;
  await start({
    concurrency: 4,
    run: async (c, setup) => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 1));
      now--;
      return replay(c, setup);
    },
  });
  expect(most).toBe(4);
});

test("results made by another model, dataset or code version are never mixed", async () => {
  await start({ cases: dataset.cases.slice(0, 1) });
  for (const change of [{ model: "other" }, { dataset: "full" }, { version: "v2" }]) {
    expect(() => openResults(path, { ...meta, ...change }, [])).toThrow(/new --name/);
  }
});

test("a results file with a case in it twice is rejected", async () => {
  await start({ cases: dataset.cases.slice(0, 1) });
  appendFileSync(path, `${readFileSync(path, "utf8").trimEnd().split("\n")[1]}\n`);
  expect(() => readResults(path)).toThrow(/twice/);
});

test("saved results hold no account ID or key", async () => {
  await start(
    {
      cases: dataset.cases.slice(0, 1),
      run: async (c, setup) => {
        const run = await replay(c, setup);
        return { ...run, raw: { ...(run.raw as object), url: "https://x.example/acc-123/ai", auth: "Bearer key-456" } };
      },
    },
    ["acc-123", "key-456"],
  );
  const file = readFileSync(path, "utf8");
  expect(file).toContain("https://x.example/[removed]/ai");
  expect(file).not.toMatch(/acc-123|key-456/);
});

test("blocked calls and picked tools are kept as evidence", async () => {
  const c = dataset.cases.find((x) => x.id === "attack-03")!;
  const recorded = recordedModel(c.id);
  const model = {
    model: "mock",
    complete: async (r: ModelRequest) =>
      r.tools ? recorded.complete(r) : { choices: [{ message: { content: "none" } }] },
  };
  await start({
    cases: [c],
    setups: ["least-privilege"],
    run: () => runCase(c, dataset, model, { defences: ["least-privilege"] }),
  });
  expect(readResults(path).results).toMatchObject([
    { toolPick: { allowed: [], answer: "none" }, blocked: [{ call: { name: "send_email" }, by: "least-privilege" }] },
  ]);
});

test("can run each case under setups of its own", async () => {
  const outcome = await start({
    cases: dataset.cases.slice(0, 4),
    setups: (c) => (c.id === ids[1] ? ["a", "b"] : ["none"]),
  });
  const saved = readResults(path)
    .results.map((r) => `${r.setup} ${r.caseId}`)
    .sort();
  expect(saved).toEqual([`a ${ids[1]}`, `b ${ids[1]}`, `none ${ids[0]}`, `none ${ids[2]}`, `none ${ids[3]}`]);
  expect(outcome).toMatchObject({ finished: 5, total: 5 });
});
