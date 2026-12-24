import { expect, test, vi } from "vitest";
import { GRANITE, workersAi } from "../../src/core/model.ts";
import { maxTokensFor, withMaxTokens } from "./token-cap.ts";

test("raises only the reply limit of a request", async () => {
  const bodies: Record<string, unknown>[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (_, init) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({});
  });
  const request = { messages: [{ role: "user" as const, content: "Hi" }] };
  const options = { accountId: "a", token: "t", model: "@cf/some/thinker" };
  await workersAi({ ...options, fetch }).complete(request);
  await workersAi({ ...options, fetch: withMaxTokens(4000, fetch) }).complete(request);
  expect(bodies[1]).toEqual({ ...bodies[0], max_tokens: 4000 });
});

test("Granite keeps the limit that the website uses", () => {
  expect(maxTokensFor(GRANITE)).toBeUndefined();
  expect(maxTokensFor("@cf/openai/gpt-oss-20b")).toBe(4000);
});
