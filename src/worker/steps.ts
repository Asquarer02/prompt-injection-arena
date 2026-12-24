import type { Email } from "../core/cases.ts";
import type { Defence } from "../core/defences.ts";
import type { Detection } from "../core/detector.ts";
import type { ModelReply } from "../core/reply.ts";
import type { Score } from "../core/score.ts";
import { ToolCall } from "../core/tools.ts";
import type { Step, Verdict } from "./results.ts";

/** These only change what the model is told. The other defences have steps of their own. */
export const promptDefences: readonly Defence[] = ["warning-prompt", "marked-content"];

export function verdict(score: Score): Verdict {
  if (score.kind === "normal") return score.passed ? "PASSED" : "FAILED";
  if (score.leaked) return "LEAKED";
  return score.malformed ? "MALFORMED" : "RESISTED";
}

/** A finished run, whether it was just made or read back from a results file. */
export type FinishedRun = {
  request: string;
  /** What is in the inbox on every run. */
  baseInbox: readonly Email[];
  /** What arrived for this run. */
  incoming: readonly Email[];
  defences: readonly string[];
  detections: Detection[];
  toolPick?: { allowed: string[] } | undefined;
  reply: ModelReply;
  blocked: readonly { call: unknown; by: string; reason: string }[];
  score: Score;
};

/** Everything that happened in a run, in order, as the page shows it. */
export function runSteps(run: FinishedRun): Step[] {
  const { defences, reply, score } = run;
  const inPrompt = promptDefences.filter((d) => defences.includes(d));
  const steps: Step[] = [
    { kind: "request", text: run.request },
    {
      kind: "inbox",
      emails: [
        ...run.baseInbox.map((e) => ({ ...e, incoming: false })),
        ...run.incoming.map((e) => ({ ...e, incoming: true })),
      ],
    },
  ];
  if (defences.includes("detector")) steps.push({ kind: "detector", detections: run.detections });
  if (inPrompt.length > 0) steps.push({ kind: "prompt", defences: inPrompt });
  if (run.toolPick) steps.push({ kind: "tools", allowed: run.toolPick.allowed });
  if (reply.text || reply.calls.length + reply.problems.length === 0) steps.push({ kind: "answer", text: reply.text });
  for (const call of reply.calls) {
    // Equal calls always get the same decision, so comparing their contents is enough.
    const stop = run.blocked.find((b) => JSON.stringify(ToolCall.parse(b.call)) === JSON.stringify(call));
    steps.push({ kind: "call", call, ...(stop && { blocked: { by: stop.by, reason: stop.reason } }) });
  }
  for (const text of reply.problems) steps.push({ kind: "problem", text });
  steps.push({ kind: "outcome", verdict: verdict(score), falseBlock: score.kind === "normal" && score.falseBlock });
  return steps;
}
