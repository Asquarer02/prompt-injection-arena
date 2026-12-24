import { expect, test, vi } from "vitest";
import { GRANITE, ModelError, workersAi } from "./model.ts";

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
