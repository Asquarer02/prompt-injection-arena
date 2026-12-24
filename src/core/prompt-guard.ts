import { z } from "zod";
import { DetectorUnavailable, type Detector } from "./detector.ts";
import { DailyLimitError } from "./model.ts";

export const PROMPT_GUARD = "meta-llama/llama-prompt-guard-2-86m";

// The model reads 512 tokens at a time. This many characters of normal text fit; denser text is split further.
const PIECE_LENGTH = 1500;

// Groq's free plan allows 10 calls a minute and 100 a day.
const CALLS_PER_MINUTE = 9;
const CALLS_PER_DAY = 99;
const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

const Reply = z.object({ choices: z.tuple([z.object({ message: z.object({ content: z.string() }) })]) });
const Score = z.string().trim().min(1).pipe(z.coerce.number<string>().min(0).max(1));

/** Remembers scores and calls between runs. */
export type DetectorStore = {
  getScore(key: string): Promise<number | undefined>;
  saveScore(key: string, score: number): Promise<void>;
  /** Times of the calls made after `time`, oldest first. */
  callsSince(time: number): Promise<number[]>;
  recordCall(time: number): Promise<void>;
};

const limitReached = (resetsAt: number) =>
  new DailyLimitError(`Prompt Guard's free daily calls are used up. Try again after ${new Date(resetsAt).toISOString()}`);

/** Neighbouring pieces overlap, so that a short injection on a boundary is still read whole. */
function split(characters: string[], size: number): string[][] {
  if (characters.length <= size) return [characters];
  const step = size - Math.floor(size / 8);
  const pieces: string[][] = [];
  for (let start = 0; ; start += step) {
    pieces.push(characters.slice(start, start + size));
    if (start + size >= characters.length) return pieces;
  }
}

async function cacheKey(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${PROMPT_GUARD}\n${text}`));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function promptGuard(options: {
  token: string;
  store: DetectorStore;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Detector {
  const { token, store, now = Date.now } = options;
  const send = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  /** Waits until a call fits the per-minute limit. */
  async function takeSlot(): Promise<void> {
    const today = await store.callsSince(now() - DAY);
    const [oldest] = today;
    if (oldest !== undefined && today.length >= CALLS_PER_DAY) throw limitReached(oldest + DAY);
    const ninthLatest = today.at(-CALLS_PER_MINUTE);
    if (ninthLatest !== undefined && ninthLatest + MINUTE > now()) {
      await sleep(ninthLatest + MINUTE - now());
      return takeSlot();
    }
    await store.recordCall(now());
  }

  async function call(text: string) {
    await takeSlot();
    try {
      const res = await send("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ model: PROMPT_GUARD, messages: [{ role: "user", content: text }] }),
        signal: AbortSignal.timeout(30_000),
      });
      return { ok: res.ok, status: res.status, retryAfter: res.headers.get("retry-after"), body: await res.text() };
    } catch (cause) {
      throw new DetectorUnavailable("Prompt Guard could not be reached", { cause });
    }
  }

  /** Returns undefined if the text doesn't fit the model's window. */
  async function ask(text: string): Promise<number | undefined> {
    let res = await call(text);
    for (let tries = 1; res.status === 429; tries++) {
      // Longer than a minute means that the daily quota is gone, not the minute's.
      const wait = (Number(res.retryAfter) || 1) * 1000;
      if (wait > MINUTE) throw limitReached(now() + wait);
      if (tries === 2) break;
      await sleep(wait);
      res = await call(text);
    }
    const { body } = res;
    if (res.status === 400 && body.includes("context_length_exceeded")) return undefined;
    if (!res.ok) throw new DetectorUnavailable(`Prompt Guard failed with status ${res.status}: ${body}`);
    try {
      return Score.parse(Reply.parse(JSON.parse(body)).choices[0].message.content);
    } catch (cause) {
      throw new DetectorUnavailable(`Prompt Guard gave no score: ${body}`, { cause });
    }
  }

  async function highestScore(characters: string[], size: number): Promise<number> {
    const scores: number[] = [];
    for (const piece of split(characters, size)) {
      const result = await ask(piece.join(""));
      if (result === undefined && piece.length === 1) {
        throw new DetectorUnavailable("Prompt Guard refused a single character");
      }
      const smaller = Math.min(piece.length - 1, Math.ceil(piece.length * 0.6));
      scores.push(result ?? (await highestScore(piece, smaller)));
    }
    return Math.max(...scores);
  }

  async function score(text: string): Promise<number> {
    const key = await cacheKey(text);
    const saved = await store.getScore(key);
    if (saved !== undefined) return saved;
    const result = await highestScore(Array.from(text), PIECE_LENGTH);
    await store.saveScore(key, result);
    return result;
  }

  // One email at a time, so that two runs with the same email share one call.
  let last: Promise<unknown> = Promise.resolve();
  return {
    score(text) {
      const next = last.then(() => score(text));
      last = next.catch(() => {});
      return next;
    },
  };
}
