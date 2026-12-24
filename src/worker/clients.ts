import { DetectorUnavailable, type Detector } from "../core/detector.ts";
import { DailyLimitError, GRANITE, type ModelClient } from "../core/model.ts";
import { promptGuard } from "../core/prompt-guard.ts";
import { parseReply } from "../core/reply.ts";
import { DETECTOR_CALLS_PER_RUN } from "../shared/play.ts";
import type { Env } from "./env.ts";
import { detectorStore, savedToolPick } from "./store.ts";

// The model and the detector as live play uses them. The evals have their own in evals/runner/clients.ts.

/** Stand-ins for the outside world, for tests. */
export type LiveOptions = { fetch?: typeof fetch; now?: () => number };

/** Cloudflare's codes for a used-up free allowance. */
const dailyLimit = /\b(?:3036|4006)\b|daily free allocation/i;

/** The settings match the evals' client in src/core/model.ts, so that live runs behave like the published ones. */
export function workersAiBinding({ AI, DB }: Env): ModelClient {
  const ask = async (input: Parameters<ModelClient["complete"]>[0]) => {
    try {
      return await AI.run(GRANITE, { ...input, temperature: 0, max_tokens: 600 });
    } catch (cause) {
      if (dailyLimit.test(String(cause)))
        throw new DailyLimitError("Cloudflare's free daily allowance is used up", { cause });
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

/**
 * `takeCheck` counts a call towards the visitor's own limit, and is false if they have none left.
 * Every way of not getting a score ends in DetectorUnavailable, so it can't be mistaken for the model's limit.
 */
export function liveDetector(
  { DB, GROQ_API_KEY }: Env,
  options: LiveOptions,
  takeCheck: () => Promise<boolean>,
): Detector {
  const { fetch, now = Date.now } = options;
  const unavailable = (cause?: unknown) => new DetectorUnavailable("The detector can't be used now", { cause });
  if (!GROQ_API_KEY) return { score: () => Promise.reject(unavailable()) };
  const store = detectorStore(DB);
  let calls = 0;
  const detector = promptGuard({
    token: GROQ_API_KEY,
    store: {
      ...store,
      // Otherwise one email of dense text could use up many of the day's checks.
      async recordCall(time) {
        if (++calls > DETECTOR_CALLS_PER_RUN || !(await takeCheck())) throw unavailable();
        await store.recordCall(time);
      },
    },
    now,
    ...(fetch && { fetch }),
    sleep: (ms) =>
      ms > LONGEST_WAIT ? Promise.reject(unavailable()) : new Promise((resolve) => setTimeout(resolve, ms)),
  });
  return { score: (text) => detector.score(text).catch((cause) => Promise.reject(unavailable(cause))) };
}
