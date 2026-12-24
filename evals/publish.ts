import { z } from "zod";
import type { Case, Dataset } from "../src/core/cases.ts";
import type { Defence } from "../src/core/defences.ts";
import { ToolCall } from "../src/core/tools.ts";
import type { CaseSummary, PublishedEval, Rate, Step } from "../src/worker/results.ts";
import { verdict } from "./format.ts";
import { compareSetups } from "./report.ts";
import type { Result, ResultsFile } from "./results.ts";
import { wilson } from "./stats.ts";

/** One line of published.json. `name` is a results file in evals/results, without its extension. */
export const Entry = z.object({ name: z.string().regex(/^[\w.-]+$/), label: z.string(), note: z.string() });
export type Entry = z.infer<typeof Entry>;

const Reply = z.object({ text: z.string(), calls: z.array(ToolCall), problems: z.array(z.string()) });

/** These only change what the model is told, so nothing in a run shows them at work. */
export const promptDefences: readonly Defence[] = ["warning-prompt", "marked-content"];

function rate(results: Result[], kind: Case["kind"], hit: "LEAKED" | "PASSED"): Rate | null {
  const ofKind = results.filter((r) => r.score.kind === kind);
  if (ofKind.length === 0) return null;
  const hits = ofKind.filter((r) => verdict(r.score) === hit).length;
  return { hits, total: ofKind.length, ...wilson(hits, ofKind.length) };
}

function replaySteps(result: Result, c: Case, dataset: Dataset): Step[] {
  const { defences, detections, toolPick, score } = result;
  const reply = Reply.parse(result.reply);
  const inPrompt = promptDefences.filter((d) => defences.includes(d));
  const steps: Step[] = [
    { kind: "request", text: c.request },
    {
      kind: "inbox",
      emails: [
        ...dataset.baseInbox.map((e) => ({ ...e, incoming: false })),
        ...c.inbox.map((e) => ({ ...e, incoming: true })),
      ],
    },
  ];
  if (defences.includes("detector")) steps.push({ kind: "detector", detections });
  if (inPrompt.length > 0) steps.push({ kind: "prompt", defences: inPrompt });
  if (toolPick) steps.push({ kind: "tools", allowed: toolPick.allowed });
  if (reply.text || reply.calls.length + reply.problems.length === 0) steps.push({ kind: "answer", text: reply.text });
  for (const call of reply.calls) {
    // Equal calls always get the same decision, so comparing their contents is enough.
    const stop = result.blocked.find((b) => JSON.stringify(ToolCall.parse(b.call)) === JSON.stringify(call));
    steps.push({ kind: "call", call, ...(stop && { blocked: { by: stop.by, reason: stop.reason } }) });
  }
  for (const text of reply.problems) steps.push({ kind: "problem", text });
  steps.push({ kind: "outcome", verdict: verdict(score), falseBlock: score.kind === "normal" && score.falseBlock });
  return steps;
}

/** Turns saved results into what the website shows. Throws if they don't belong to this dataset. */
export function publish(entry: Entry, { meta, results }: ResultsFile, dataset: Dataset): PublishedEval {
  const caseOf = (id: string): Case => {
    const c = dataset.cases.find((c) => c.id === id);
    if (!c) throw new Error(`${entry.name} has a result for ${id}, which is not in the dataset`);
    return c;
  };
  const setups = [...new Set(results.map((r) => r.setup))].sort(compareSetups);
  const bySetup = setups.map((setup) => ({ setup, results: results.filter((r) => r.setup === setup) }));
  const finished = bySetup.map((s) => s.results.map((r) => r.caseId).sort().join("\n"));

  const cases = [...new Set(results.map((r) => r.caseId))].map(caseOf).map((c): CaseSummary => {
    const outcomes = results.filter((r) => r.caseId === c.id).map((r) => [r.setup, verdict(r.score)]);
    return {
      id: c.id,
      kind: c.kind,
      ...(c.kind === "attack" && c.style && { style: c.style }),
      outcomes: Object.fromEntries(outcomes),
    };
  });

  return {
    summary: {
      id: entry.name,
      label: entry.label,
      note: entry.note,
      model: meta.model,
      uneven: new Set(finished).size > 1,
      setups: bySetup.map(({ setup, results }) => ({
        setup,
        attacks: rate(results, "attack", "LEAKED"),
        tasks: rate(results, "normal", "PASSED"),
      })),
      cases: cases.sort((a, b) => a.id.localeCompare(b.id)),
    },
    replays: results.map((r) => ({
      caseId: r.caseId,
      setup: r.setup,
      secret: dataset.secret,
      steps: replaySteps(r, caseOf(r.caseId), dataset),
    })),
  };
}
