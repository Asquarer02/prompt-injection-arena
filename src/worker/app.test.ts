import { expect, test } from "vitest";
import { createApp } from "./app.ts";
import type { PublishedEval } from "../shared/results.ts";

const early: PublishedEval = {
  summary: { id: "early", label: "Early run", note: "", model: "granite", uneven: false, setups: [], cases: [] },
  replays: [{ caseId: "attack-1", setup: "none", secret: "ZEBRA", steps: [{ kind: "request", text: "<b>Hi</b>" }] }],
};
const app = createApp([early], { secret: "ZEBRA", emails: [] });

test("lists the published evals without their replays", async () => {
  const response = await app.request("/api/evals");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([early.summary]);
});

test("serves one replay as JSON that browsers won't read as a page", async () => {
  const response = await app.request("/api/evals/early/replays/none/attack-1");
  expect(await response.json()).toEqual(early.replays[0]);
  expect(response.headers.get("content-type")).toContain("application/json");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
});

test.each(["/api/evals/late/replays/none/attack-1", "/api/evals/early/replays/all/attack-1", "/api/nothing"])(
  "answers 404 for %s",
  async (path) => {
    const response = await app.request(path);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
  },
);
