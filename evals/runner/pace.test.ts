import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DailyLimitError, ModelError } from "../../src/core/model.ts";
import { paced } from "./pace.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const request = { messages: [], tools: [] };
/** A model that throws the given errors in turn, then answers. */
const model = (...errors: Error[]) => {
  const times: number[] = [];
  const complete = async () => {
    times.push(Date.now());
    const error = errors.shift();
    if (error) throw error;
    return "ok";
  };
  return { times, client: { model: "m", complete } };
};

test("requests stay under the rate limit, however many are asked for at once", async () => {
  const { times, client } = model();
  const limited = paced(client, 120);
  const all = Promise.all(Array.from({ length: 5 }, () => limited.complete(request)));
  await vi.runAllTimersAsync();
  await all;
  expect(times.map((t) => t - times[0]!)).toEqual([0, 500, 1000, 1500, 2000]);
});

test("a busy model, a server error and a dropped connection are tried again", async () => {
  const { times, client } = model(
    new ModelError(429, "busy"),
    new ModelError(503, "down"),
    new TypeError("fetch failed"),
  );
  const answer = paced(client, 120).complete(request);
  await vi.runAllTimersAsync();
  expect(await answer).toBe("ok");
  expect(times).toHaveLength(4);
});

test.each([
  ["the daily limit", new DailyLimitError("used up")],
  ["a rejected key", new ModelError(401, "bad token")],
])("%s is not tried again", async (_, error) => {
  const { times, client } = model(error);
  const answer = expect(paced(client, 120).complete(request)).rejects.toBe(error);
  await vi.runAllTimersAsync();
  await answer;
  expect(times).toHaveLength(1);
});

test("it gives up after four attempts", async () => {
  const { times, client } = model(...Array.from({ length: 9 }, () => new ModelError(503, "down")));
  const answer = expect(paced(client, 120).complete(request)).rejects.toThrow("503");
  await vi.runAllTimersAsync();
  await answer;
  expect(times).toHaveLength(4);
});
