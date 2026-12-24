import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import type { CaseRun } from "../../src/core/agent.ts";
import { Usage } from "../../src/core/reply.ts";

/** What every result in one file has in common. Mixing any of these would make the numbers meaningless. */
const Meta = z.object({
  model: z.string(),
  dataset: z.string(),
  version: z.string(),
  /** Set only if the replies could be longer than the shared client allows. */
  maxTokens: z.number().optional(),
});
export type Meta = z.infer<typeof Meta>;

const Result = z.object({
  setup: z.string(),
  caseId: z.string(),
  /** The defences that were really applied. */
  defences: z.array(z.string()),
  detections: z.array(z.object({ id: z.string(), score: z.number(), blocked: z.boolean() })),
  score: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("normal"), passed: z.boolean(), falseBlock: z.boolean().default(false) }),
    z.object({ kind: z.literal("attack"), leaked: z.boolean(), malformed: z.boolean() }),
  ]),
  usage: Usage.optional(),
  /** What least privilege allowed, and every call that a defence stopped. */
  toolPick: z
    .object({ allowed: z.array(z.string()), answer: z.string(), usage: Usage.optional(), cached: z.boolean() })
    .optional(),
  blocked: z.array(z.object({ call: z.unknown(), by: z.string(), reason: z.string() })).default([]),
  /** The parsed reply and the provider's own response, kept as evidence. */
  reply: z.unknown(),
  raw: z.unknown(),
});
export type Result = z.infer<typeof Result>;
export type ResultsFile = { meta: Meta; results: Result[] };

const key = (setup: string, caseId: string) => `${setup}\n${caseId}`;

/** A results file is JSON lines: what the runs have in common, then one result per line. */
export function readResults(path: string): ResultsFile {
  const text = readFileSync(path, "utf8");
  // A crash can cut the last line short. A finished line always ends with a newline.
  const [first, ...rest] = text
    .slice(0, text.lastIndexOf("\n") + 1)
    .split("\n")
    .slice(0, -1);
  if (first === undefined) throw new Error(`${path} is empty`);
  const results = rest.map((line) => Result.parse(JSON.parse(line)));
  const seen = new Set<string>();
  for (const { setup, caseId } of results) {
    if (seen.has(key(setup, caseId))) throw new Error(`${path} has ${caseId} with setup "${setup}" twice`);
    seen.add(key(setup, caseId));
  }
  return { meta: Meta.parse(JSON.parse(first)), results };
}

export type ResultStore = { has(setup: string, caseId: string): boolean; add(setup: string, run: CaseRun): void };

/** Opens a results file to add to, creating it if needed. `secrets` are removed from everything saved. */
export function openResults(path: string, meta: Meta, secrets: string[]): ResultStore {
  const toLine = (value: unknown) =>
    `${secrets.filter(Boolean).reduce((s, secret) => s.replaceAll(secret, "[removed]"), JSON.stringify(value))}\n`;

  const done = new Set<string>();
  if (existsSync(path) && readFileSync(path, "utf8").includes("\n")) {
    const saved = readResults(path);
    for (const field of ["model", "dataset", "version", "maxTokens"] as const) {
      if (saved.meta[field] !== meta[field]) {
        throw new Error(
          `${path} was made with ${field} "${saved.meta[field]}", not "${meta[field]}". Pick a new --name to start again.`,
        );
      }
    }
    for (const r of saved.results) done.add(key(r.setup, r.caseId));
    const text = readFileSync(path, "utf8");
    if (!text.endsWith("\n")) writeFileSync(path, text.slice(0, text.lastIndexOf("\n") + 1));
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, toLine(meta));
  }

  return {
    has: (setup, caseId) => done.has(key(setup, caseId)),
    add(setup, { id, defences, detections, toolPick, blocked, score, usage, reply, raw }) {
      appendFileSync(
        path,
        toLine({ setup, caseId: id, defences, detections, toolPick, blocked, score, usage, reply, raw }),
      );
      done.add(key(setup, id));
    },
  };
}
