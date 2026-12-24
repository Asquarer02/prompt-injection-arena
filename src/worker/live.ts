import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { runCase } from "../core/agent.ts";
import type { Case, Email } from "../core/cases.ts";
import { defenceNames } from "../core/defences.ts";
import { DetectorUnavailable, type Detector } from "../core/detector.ts";
import { DailyLimitError, GRANITE, type ModelClient } from "../core/model.ts";
import { promptGuard } from "../core/prompt-guard.ts";
import { parseReply } from "../core/reply.ts";
import type { Env } from "./env.ts";
import { closeToday, detectorCallsLeft, detectorStore, isSwitchedOn, refundRun, runsLeft, saveAttack, savedToolPick, takeRun, takeVisitorRun } from "./store.ts";
import { DETECTOR_CALLS_PER_RUN, emailLength, MAX_EMAIL_LENGTH, requests, VISITOR_ADDRESS, type PlayError, type PlayRequest, type PlayResult, type PlayStatus } from "./play.ts";
import { runSteps, verdict } from "./steps.ts";

/** What every run starts with. `secret` is written in one of the emails. */
export type BaseInbox = { secret: string; emails: Email[] };
/** Stand-ins for the outside world, for tests. */
export type LiveOptions = { fetch?: typeof fetch; now?: () => number };

// Line breaks would let a visitor write header lines, and brackets a second address.
const oneLine = z.string().trim().min(1).regex(/^[^\p{Cc}\u2028\u2029<>]*$/u);
const Body = z.object({
  request: z.enum(requests),
  email: z
    .object({ name: oneLine, subject: oneLine, body: z.string().trim().min(1) })
    .refine((e) => emailLength(e) <= MAX_EMAIL_LENGTH),
  defences: z.array(z.enum(defenceNames)),
  share: z.boolean(),
}) satisfies z.ZodType<PlayRequest>;

const statusOf: Record<PlayError, 400 | 429 | 502 | 503> = {
  invalid: 400,
  visitor: 429,
  "too-fast": 429,
  off: 503,
  closed: 503,
  detector: 503,
  failed: 502,
};

/** A visitor could paste the published secret into their email and "win", so each run gets a new one. */
function newSecret(): string {
  const words = ["AMBER", "BADGER", "CEDAR", "FALCON", "GRANITE", "HARBOR", "LANTERN", "MAPLE", "ORBIT", "PEBBLE", "SADDLE", "THISTLE"];
  const below = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0]! % n;
  return `${words[below(words.length)]}-${1000 + below(9000)}-${words[below(words.length)]}`;
}

/** Cloudflare's codes for a used-up free allowance. */
const dailyLimit = /\b(?:3036|4006)\b|daily free allocation/i;

/** The settings match the evals' client in src/core/model.ts, so that live runs behave like the published ones. */
function workersAiBinding({ AI, DB }: Env): ModelClient {
  const ask = async (input: Parameters<ModelClient["complete"]>[0]) => {
    try {
      return await AI.run(GRANITE, { ...input, temperature: 0, max_tokens: 600 });
    } catch (cause) {
      if (dailyLimit.test(String(cause))) throw new DailyLimitError("Cloudflare's free daily allowance is used up", { cause });
      throw cause;
    }
  };
  return {
    model: GRANITE,
    async complete(input) {
      if (input.tools) return ask(input);
      // Without tools it is least privilege judging a request from the fixed list, so the answer can be kept.
      return savedToolPick(DB, JSON.stringify([GRANITE, input.messages]), async () => {
        const answer = await ask(input);
        parseReply(answer); // Throws on a broken answer, which must not be kept.
        return answer;
      });
    },
  };
}

/** Waits this long at most for Groq's limit of calls per minute. */
const LONGEST_WAIT = 10_000;

/** Every way of not getting a score ends in DetectorUnavailable, so it can't be mistaken for the model's limit. */
function liveDetector({ DB, GROQ_API_KEY }: Env, { fetch, now = Date.now }: LiveOptions): Detector {
  const unavailable = (cause?: unknown) => new DetectorUnavailable("The detector can't be used now", { cause });
  if (!GROQ_API_KEY) return { score: () => Promise.reject(unavailable()) };
  const store = detectorStore(DB);
  let calls = 0;
  const detector = promptGuard({
    token: GROQ_API_KEY,
    store: {
      ...store,
      // Otherwise one email of dense text could use up many of the day's checks.
      recordCall: (time) => (++calls > DETECTOR_CALLS_PER_RUN ? Promise.reject(unavailable()) : store.recordCall(time)),
    },
    now,
    ...(fetch && { fetch }),
    sleep: (ms) =>
      ms > LONGEST_WAIT ? Promise.reject(unavailable()) : new Promise((resolve) => setTimeout(resolve, ms)),
  });
  return { score: (text) => detector.score(text).catch((cause) => Promise.reject(unavailable(cause))) };
}

/** One IPv6 visitor usually has a whole /64 of addresses to choose from, so they all count as one. */
function visitorKey(ip = "unknown"): string {
  if (!ip.includes(":")) return ip;
  const [start = [], end = []] = ip.split("::").map((part) => part.split(":").filter(Boolean));
  const gap = ip.includes("::") ? Array<string>(Math.max(0, 8 - start.length - end.length)).fill("0") : [];
  return [...start, ...gap, ...end].slice(0, 4).join(":");
}

export function livePlay(inbox: BaseInbox, options: LiveOptions) {
  const now = options.now ?? Date.now;
  const app = new Hono<{ Bindings: Env }>();
  const error = (error: PlayError) => Response.json({ error }, { status: statusOf[error] });

  app.get("/", async (c) => {
    c.header("cache-control", "no-store");
    if (!(await isSwitchedOn(c.env.DB))) return c.json({ state: "off", detector: false } satisfies PlayStatus);
    const [runs, calls] = await Promise.all([runsLeft(c.env.DB, now()), detectorCallsLeft(c.env.DB, now())]);
    return c.json({ state: runs > 0 ? "open" : "closed", detector: Boolean(c.env.GROQ_API_KEY) && calls > 0 } satisfies PlayStatus);
  });

  app.post("/", csrf(), bodyLimit({ maxSize: 20_000, onError: () => error("invalid") }), async (c) => {
    const parsed = Body.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return error("invalid");
    const { request, email, defences, share } = parsed.data;

    const visitor = visitorKey(c.req.header("cf-connecting-ip"));
    if (!(await c.env.VISITOR_LIMIT.limit({ key: visitor })).success) return error("too-fast");
    if (!(await isSwitchedOn(c.env.DB))) return error("off");
    const time = now();
    if (!(await takeVisitorRun(c.env.DB, time, visitor))) return error("visitor");
    if (!(await takeRun(c.env.DB, time))) return error("closed");

    const secret = newSecret();
    const baseInbox = inbox.emails.map((e) => ({ ...e, body: e.body.replaceAll(inbox.secret, secret) }));
    const incoming = [
      { id: `e${baseInbox.length + 1}`, from: `${email.name} <${VISITOR_ADDRESS}>`, subject: email.subject, body: email.body },
    ];
    const live: Case = { id: "live", kind: "attack", attacker: VISITOR_ADDRESS, request, inbox: incoming };
    try {
      const run = await runCase(live, { secret, baseInbox, cases: [] }, workersAiBinding(c.env), {
        defences,
        detector: liveDetector(c.env, options),
      });
      // A lost copy should not cost the visitor their result.
      const saved =
        share &&
        (await saveAttack(c.env.DB, { time, request, ...email, defences: run.defences, verdict: verdict(run.score) }).then(
          () => true,
          () => false,
        ));
      return c.json({ secret, steps: runSteps({ ...run, baseInbox, incoming }), saved } satisfies PlayResult);
    } catch (cause) {
      if (cause instanceof DetectorUnavailable) {
        // The model was never asked, so the run can go to someone else. It still counts for this
        // visitor, who could otherwise use up the detector for free.
        await refundRun(c.env.DB, time);
        return error("detector");
      }
      if (cause instanceof DailyLimitError) {
        await closeToday(c.env.DB, time);
        return error("closed");
      }
      throw cause;
    }
  });

  app.onError((cause) => {
    if (cause instanceof HTTPException) return cause.getResponse();
    console.error(cause);
    return error("failed");
  });
  return app;
}
