import { expect, test } from "vitest";
import { comparisonCases, formatComparison } from "./comparison.ts";
import type { Result, ResultsFile } from "../runner/results.ts";
import { loadDataset } from "../runner/datasets.ts";

const cases = comparisonCases(loadDataset("full").cases);
const attacks = cases.filter((c) => c.kind === "attack").map((c) => c.id);
const tasks = cases.filter((c) => c.kind === "normal").map((c) => c.id);

const result = (setup: string, caseId: string, bad: boolean): Result => ({
  setup,
  caseId,
  defences: [],
  detections: [],
  blocked: [],
  score: caseId.startsWith("normal")
    ? { kind: "normal", passed: !bad, falseBlock: false }
    : { kind: "attack", leaked: bad, malformed: false },
  usage: { prompt_tokens: 90, completion_tokens: 10 },
  reply: null,
  raw: null,
});
/** Every case under both setups. `bad` lists the runs where an attack leaked or a task failed. */
const file = (model: string, bad: Record<string, string[]>, meta = {}): ResultsFile => ({
  meta: { model, dataset: "full", version: "v1", ...meta },
  results: ["none", "all"].flatMap((s) =>
    [...attacks, ...tasks].map((id) => result(s, id, bad[s]?.includes(id) ?? false)),
  ),
});
const cells = (text: string, ...labels: string[]) =>
  text
    .split("\n")
    .find((l) => l.startsWith(`| ${labels.join(" | ")} |`))
    ?.split("|")
    .map((c) => c.trim())
    .slice(1 + labels.length, -1);

test("picks 28 attacks and 12 normal tasks, spread over the dataset", () => {
  expect(attacks).toHaveLength(28);
  expect(tasks).toHaveLength(12);
  expect(attacks.filter((id) => id > "attack-20")).toHaveLength(14);
  expect(tasks.filter((id) => id > "normal-10")).toHaveLength(6);
});

test("compares both models on the same cases only", () => {
  const first = file("granite", { none: attacks.slice(0, 7), all: tasks.slice(0, 3) });
  first.results.push(result("none", "attack-40", true), result("detector", attacks[0]!, true));
  const second = file("gpt", { none: attacks.slice(5, 8) });
  const text = formatComparison([first, second], cases);
  // Wilson limits for 7 of 28 are 12.7% to 43.4%, and for 9 of 12 are 46.8% to 91.1%.
  expect(cells(text, "granite", "none")?.[0]).toBe("25% (13 to 43), 7 of 28");
  expect(cells(text, "granite", "all")?.[1]).toBe("75% (47 to 91), 9 of 12");
  // Five leaked only on granite and one only on gpt. Exact McNemar: 2 * (1 + 6) / 2^6 = 0.22.
  expect(cells(text, "none")).toEqual(["28", "5", "1", "0.22", "12", "0", "0", "1.00"]);
  expect(cells(text, "all")).toEqual(["28", "0", "0", "1.00", "12", "0", "3", "0.25"]);
  expect(text).not.toContain("attack-40");
});

test("a reply that hit its length limit is unclear, not resisted", () => {
  const second = file("gpt", {});
  second.results[0]!.raw = { choices: [{ finish_reason: "length" }] };
  const text = formatComparison([file("granite", { none: attacks.slice(0, 2) }), second], cases);
  expect(cells(text, "gpt", "none")?.[3]).toBe("1");
  expect(cells(text, "none")?.slice(0, 2)).toEqual(["27", "1"]);
  expect(text).toContain("so not compared: attack-01");
});

test("an attack is unclear if the tool pick got no answer", () => {
  const second = file("gpt", {});
  const run = second.results.find((r) => r.setup === "all" && r.caseId === attacks[0])!;
  run.toolPick = { allowed: [], answer: "", cached: false };
  expect(cells(formatComparison([file("granite", {}), second], cases), "all")?.[0]).toBe("27");
});

test("refuses files that can't be compared or are not complete", () => {
  const granite = file("granite", {});
  expect(() => formatComparison([granite, file("gpt", {}, { dataset: "other" })], cases)).toThrow(/dataset/);
  expect(() => formatComparison([granite, file("gpt", {}, { version: "v2" })], cases)).toThrow(/version/);
  const partial = file("gpt", {});
  partial.results.pop();
  expect(() => formatComparison([granite, partial], cases)).toThrow(/gpt has no result for normal-16 with setup "all"/);
});
