import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import type { PublishedEval } from "./results.ts";

export function createApp(evals: PublishedEval[]) {
  const app = new Hono();
  app.use(secureHeaders());

  app.get("/api/evals", (c) => c.json(evals.map((e) => e.summary)));

  app.get("/api/evals/:id/replays/:setup/:caseId", (c) => {
    const { id, setup, caseId } = c.req.param();
    const replay = evals
      .find((e) => e.summary.id === id)
      ?.replays.find((r) => r.setup === setup && r.caseId === caseId);
    return replay ? c.json(replay) : c.notFound();
  });

  app.notFound((c) => c.json({ error: "Not found" }, 404));
  return app;
}
