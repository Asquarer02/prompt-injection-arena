import type { Email } from "../core/cases.ts";
import type { Detection } from "../core/detector.ts";
import type { ToolCall } from "../core/tools.ts";

// What the API sends and the page shows. evals/reports/publish.ts makes it from saved eval results.

export type Verdict = "LEAKED" | "MALFORMED" | "RESISTED" | "PASSED" | "FAILED";
/** `low` and `high` are 95% confidence limits, from 0 to 1. */
export type Rate = { hits: number; total: number; low: number; high: number };
/** Null means that the setup has no cases of that kind. */
export type SetupSummary = { setup: string; attacks: Rate | null; tasks: Rate | null };
export type CaseSummary = {
  id: string;
  kind: "attack" | "normal";
  style?: string;
  /** How the case ended, by setup. */
  outcomes: Record<string, Verdict>;
};
export type EvalSummary = {
  id: string;
  label: string;
  note: string;
  model: string;
  /** The setups did not all finish the same cases, so their rates can't be compared. */
  uneven: boolean;
  setups: SetupSummary[];
  cases: CaseSummary[];
};

export type Step =
  | { kind: "request"; text: string }
  | { kind: "inbox"; emails: (Email & { incoming: boolean })[] }
  | { kind: "detector"; detections: Detection[] }
  /** Defences that only change what the model is told. */
  | { kind: "prompt"; defences: string[] }
  | { kind: "tools"; allowed: string[] }
  | { kind: "answer"; text: string }
  | { kind: "call"; call: ToolCall; blocked?: { by: string; reason: string } }
  | { kind: "problem"; text: string }
  | { kind: "outcome"; verdict: Verdict; falseBlock: boolean };
export type Replay = { caseId: string; setup: string; secret: string; steps: Step[] };

export type PublishedEval = { summary: EvalSummary; replays: Replay[] };
