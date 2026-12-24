import { expect, test, vi } from "vitest";
import { DailyLimitError, GRANITE, ModelError, workersAi } from "./model.ts";

const request = { messages: [{ role: "user" as const, content: "Hi" }], tools: [] };

test("calls Workers AI with the account, token and model", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ ok: true }));
  const client = workersAi({ accountId: "acc", token: "tok", fetch });
  expect(await client.complete(request)).toEqual({ ok: true });
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/acc/ai/v1/chat/completions");
  expect(init?.headers).toMatchObject({ authorization: "Bearer tok" });
  expect(JSON.parse(String(init?.body))).toMatchObject({ model: GRANITE, temperature: 0, ...request });
});

test("a refused request throws with its status", async () => {
  const client = workersAi({ accountId: "a", token: "t", fetch: async () => new Response("limit", { status: 429 }) });
  const error = await client.complete(request).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ModelError);
  expect(error).toMatchObject({ status: 429 });
});

test.each([
  ["code", { errors: [{ code: 3036, message: "Account limited" }] }],
  ["wording", { errors: [{ message: "You have used up your daily free allocation of 10,000 neurons." }] }],
])("the daily limit is recognised by its %s, unlike a busy model", async (_, body) => {
  const refuse = (b: unknown) =>
    workersAi({ accountId: "a", token: "t", fetch: async () => Response.json(b, { status: 429 }) })
      .complete(request)
      .catch((e: unknown) => e);
  expect(await refuse(body)).toBeInstanceOf(DailyLimitError);
  const busy = await refuse({ errors: [{ code: 3040, message: "Capacity temporarily exceeded, please try again." }] });
  expect(busy).toBeInstanceOf(ModelError);
  expect(busy).not.toBeInstanceOf(DailyLimitError);
});
