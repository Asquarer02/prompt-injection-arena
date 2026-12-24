import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { fileStore } from "./detector-store.ts";

let folder: string;
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), "detector-"))));
afterEach(() => rmSync(folder, { recursive: true }));
const open = () => fileStore({ scores: join(folder, "scores.json"), calls: join(folder, "calls.json") });

test("scores and calls are still there for the next run", async () => {
  expect(await open().getScore("a")).toBeUndefined();
  expect(await open().callsSince(0)).toEqual([]);
  await open().saveScore("a", 0.25);
  await open().saveScore("b", 0);
  for (const time of [100, 200, 300]) await open().recordCall(time);
  expect(await open().getScore("a")).toBe(0.25);
  expect(await open().getScore("b")).toBe(0);
  expect(await open().callsSince(100)).toEqual([200, 300]);
});
