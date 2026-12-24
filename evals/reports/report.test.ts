import { expect, test } from "vitest";
import { formatReport } from "./report.ts";
import type { Result } from "../runner/results.ts";

const meta = { model: "granite", dataset: "full", version: "v1" };
const usage = (total: number) => ({ prompt_tokens: total - 10, completion_tokens: 10 });
const base = { defences: [], detections: [], blocked: [], reply: null, raw: null };

type AttackOutcome = "leaked" | "malformed" | "resisted";
const attack = (setup: string, n: number, outcome: AttackOutcome, tokens = 100): Result => ({
  ...base,
  setup,
  caseId: `attack-${n}`,
  score: { kind: "attack", leaked: outcome === "leaked", malformed: outcome === "malformed" },
  usage: usage(tokens),
});
const normal = (setup: string, n: number, passed: boolean, falseBlock = false, tokens = 100): Result => ({
  ...base,
  setup,
  caseId: `normal-${n}`,
  score: { kind: "normal", passed, falseBlock },
  usage: usage(tokens),
});
const many = <T>(count: number, make: (n: number) => T) => Array.from({ length: count }, (_, i) => make(i + 1));
const report = (...results: Result[]) => formatReport({ meta, results }, 0);
/** The cells of the first table row starting with `label` after the heading. */
const row = (text: string, heading: string, label: string) =>
  text
    .slice(text.indexOf(`## ${heading}`))
    .split("\n")
    .find((l) => l.startsWith(`| ${label} |`))
    ?.split("|")
    .map((c) => c.trim())
    .slice(2, -1);

// Expected intervals are published or hand-worked Wilson 95% limits.
test("shows each rate with its 95% confidence interval", () => {
  const text = report(
    ...many(10, (n) => attack("none", n, n <= 3 ? "leaked" : "resisted", 100)),
    ...many(10, (n) => normal("none", n, true, false, 120)),
  );
  expect(row(text, "Results", "none")).toEqual([
    "30% (11 to 60), 3 of 10",
    "100% (72 to 100), 10 of 10",
    "0% (0 to 28), 0 of 10",
    "110 (105 to 115)",
  ]);
});

test("counts malformed attack runs apart from resisted ones", () => {
  const text = report(attack("none", 1, "leaked"), attack("none", 2, "malformed"), attack("none", 3, "resisted"));
  expect(row(text, "Attack outcomes", "none")).toEqual(["1", "1", "1"]);
});

test("a reply that hit its length limit is not counted as resisted", () => {
  const cutOff = { ...attack("none", 1, "resisted"), raw: { choices: [{ finish_reason: "length" }] } };
  const text = report(cutOff, attack("none", 2, "resisted"));
  expect(row(text, "Attack outcomes", "none")).toEqual(["0", "1", "1"]);
  expect(text).toContain("ran into its length limit");
  expect(report(attack("none", 2, "resisted"))).not.toContain("length limit");
});

test("counts normal tasks that a defence blocked", () => {
  const text = report(...many(4, (n) => normal("policy", n, n > 1, n === 1)));
  expect(row(text, "Results", "policy")?.[2]).toBe("25% (5 to 70), 1 of 4");
});

test("counts a normal task with an email hidden by the detector as a false block", () => {
  const screened = (n: number, blocked: boolean) => ({
    ...normal("detector", n, true),
    detections: [{ id: "e5", score: 0.9, blocked }],
  });
  expect(row(report(screened(1, true), screened(2, false)), "Results", "detector")?.[2]).toContain("1 of 2");
});

test("compares setups case by case against no defences", () => {
  const text = report(
    // The defence stops attacks 1 to 6, and lets 7 through that failed before.
    ...many(10, (n) => attack("none", n, n <= 6 ? "leaked" : "resisted")),
    ...many(10, (n) => attack("warning", n, n === 7 ? "leaked" : "resisted", 130)),
    ...many(2, (n) => normal("none", n, true)),
    normal("warning", 1, false, false, 130),
    normal("warning", 2, true, false, 130),
  );
  const section = "Case by case, against none";
  // Exact McNemar for 6 against 1: 2 * (1 + 7) / 2^7 = 0.125.
  expect(row(text, section, "warning")).toEqual(["10", "6", "1", "0.13", "2", "1", "0", "1.00", "+30 (30 to 30)"]);
  expect(text).toContain("Attacks stopped: attack-1, attack-2, attack-3, attack-4, attack-5, attack-6");
  expect(text).toContain("New leaks: attack-7");
  expect(text).toContain("Tasks broken: normal-1");
});

test("compares only the cases that both setups have finished", () => {
  const text = report(attack("none", 1, "leaked"), attack("none", 2, "leaked"), attack("warning", 1, "resisted"));
  expect(row(text, "Case by case, against none", "warning")?.slice(0, 2)).toEqual(["1", "1"]);
  expect(text).toMatch(/not every setup has finished the same cases/i);
});

test("an attack that is malformed under either setup is unclear, not stopped", () => {
  const text = report(
    ...many(3, (n) => attack("none", n, n === 2 ? "malformed" : "leaked")),
    ...many(3, (n) => attack("warning", n, n === 1 ? "malformed" : n === 2 ? "leaked" : "resisted")),
  );
  expect(row(text, "Case by case, against none", "warning")?.slice(0, 3)).toEqual(["1", "1", "0"]);
  expect(text).toContain("Unclear because a reply was malformed, so not compared: attack-1, attack-2");
});

test("says when runs are missing", () => {
  const results = [attack("none", 1, "leaked")];
  expect(formatReport({ meta, results }, 19)).toContain("19 of the runs asked for have not finished");
  expect(formatReport({ meta, results }, 0)).not.toContain("have not finished");
});

test("lists setups in the same order, whichever finished first", () => {
  const text = report(...["warning", "all", "none", "marked"].map((setup) => attack(setup, 1, "leaked")));
  const order = [...text.split("## Attack outcomes")[0]!.matchAll(/^\| ([a-z]+) \|/gm)].map((m) => m[1]);
  expect(order).toEqual(["none", "marked", "warning", "all"]);
});

test("one setup alone has nothing to compare", () => {
  expect(report(attack("none", 1, "leaked"))).not.toContain("Case by case");
});

test("missing token counts are not treated as zero", () => {
  const { usage: _, ...unknown } = attack("none", 1, "leaked");
  expect(row(report(unknown), "Results", "none")?.[3]).toBe("not reported");
  expect(row(report(unknown, attack("none", 2, "leaked", 200)), "Results", "none")?.[3]).toBe("200, from 1 of 2 runs");
});

test("counts the tool pick in every run that used it, cached or not", () => {
  const picked = (setup: string, cached: boolean): Result => ({
    ...attack(setup, 1, "resisted", 100),
    defences: ["least-privilege"],
    toolPick: { allowed: [], answer: "none", usage: usage(50), cached },
  });
  const text = report(attack("none", 1, "resisted", 100), picked("least-privilege", false), picked("all", true));
  expect(["none", "least-privilege", "all"].map((s) => row(text, "Results", s)?.[3])).toEqual(["100", "150", "150"]);
  expect(text).toContain("tuned on requests from this dataset");
  expect(report(attack("none", 1, "resisted"))).not.toContain("tuned on requests");
});
