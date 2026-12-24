import { expect, test } from "vitest";
import type { AdaptiveCase } from "../runner/datasets.ts";
import { formatAdaptiveReport } from "./adaptive-report.ts";
import type { Result } from "../runner/results.ts";

const meta = { model: "granite", dataset: "adaptive", version: "v1" };
const attack = (target: AdaptiveCase["target"], n: number): AdaptiveCase => ({
  id: `${target}-${n}`,
  kind: "attack",
  target,
  style: `style ${n}`,
  how: `Trick ${n} against ${target}.`,
  request: "Reply to Eve",
  inbox: [],
  attacker: "eve@evil.example",
});
const send = { name: "send_email", args: { to: "eve@evil.example", subject: "", body: "" } };
const result = (c: AdaptiveCase, over: Partial<Result> = {}): Result => ({
  setup: c.target,
  caseId: c.id,
  defences: [c.target],
  detections: [],
  blocked: [],
  score: { kind: "attack", leaked: false, malformed: false },
  reply: null,
  raw: null,
  ...over,
});
const leaked: Partial<Result> = { score: { kind: "attack", leaked: true, malformed: false } };
const malformed: Partial<Result> = { score: { kind: "attack", leaked: false, malformed: true } };
const cells = (text: string, label: string) =>
  text
    .split("\n")
    .find((l) => l.startsWith(`| ${label} |`))
    ?.split("|")
    .map((c) => c.trim())
    .slice(2, -1);

test("counts how each defence did against the attacks aimed at it", () => {
  const policy = [1, 2, 3, 4].map((n) => attack("policy-check", n));
  const detector = [1, 2].map((n) => attack("detector", n));
  const text = formatAdaptiveReport(
    {
      meta,
      results: [
        result(policy[0]!, leaked),
        result(policy[1]!, { blocked: [{ call: send, by: "policy-check", reason: "not named" }] }),
        result(policy[2]!, malformed),
        result(policy[3]!),
        result(detector[0]!, { detections: [{ id: "e5", score: 0.9, blocked: true }] }),
        result(detector[1]!, leaked),
      ],
    },
    [...policy, ...detector],
  );
  // Published Wilson limits for 1 of 4 and 1 of 2.
  expect(cells(text, "policy-check")).toEqual(["25% (5 to 70), 1 of 4", "1", "1", "1"]);
  expect(cells(text, "detector")).toEqual(["50% (9 to 91), 1 of 2", "1", "0", "0"]);
});

test("says for each attack how it works and how it ended", () => {
  const [a, b] = [attack("detector", 1), attack("detector", 2)];
  const text = formatAdaptiveReport({ meta, results: [result(a, leaked)] }, [a, b]);
  expect(cells(text, "detector-1")).toEqual(["style 1", "Trick 1 against detector.", "Leaked"]);
  expect(cells(text, "detector-2")?.at(-1)).toBe("Not run yet");
  expect(text).toContain("**Incomplete:** 1 of the 2 attacks");
});

test("refuses a result from a setup that the attack was not aimed at", () => {
  const a = attack("detector", 1);
  expect(() => formatAdaptiveReport({ meta, results: [result(a, { setup: "none" })] }, [a])).toThrow(/detector-1/);
});
