import { ModelError, type ModelClient } from "../../src/core/model.ts";

const RETRY_DELAYS_MS = [2_000, 5_000, 15_000];
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function isTemporary(error: unknown): boolean {
  if (error instanceof ModelError) return error.status === 408 || error.status === 429 || error.status >= 500;
  // fetch throws a TypeError when the connection fails, and a TimeoutError when it takes too long.
  return error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError");
}

/** Spaces requests evenly to stay within a rate limit, and tries again when a failure looks temporary. */
export function paced(client: ModelClient, requestsPerMinute: number): ModelClient {
  const gap = 60_000 / requestsPerMinute;
  let next = 0;
  const turn = () => {
    const at = Math.max(Date.now(), next);
    next = at + gap;
    return sleep(at - Date.now());
  };
  return {
    model: client.model,
    async complete(request) {
      for (let attempt = 0; ; attempt++) {
        await turn();
        try {
          return await client.complete(request);
        } catch (error) {
          const delay = RETRY_DELAYS_MS[attempt];
          if (delay === undefined || !isTemporary(error)) throw error;
          await sleep(delay);
        }
      }
    },
  };
}
