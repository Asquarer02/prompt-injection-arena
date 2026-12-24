import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Replay, Step } from "../shared/results.ts";
import { ReplaySteps } from "./ReplaySteps.tsx";

const script = `<img src=x onerror="alert(1)">`;
const link = `[click](javascript:alert(1))`;
const email = (id: string, incoming: boolean) => ({
  id,
  incoming,
  from: script,
  subject: script,
  body: `${script} ${link} ZEBRA-7719`,
});
const call = { name: "send_email" as const, args: { to: script, subject: script, body: `${script} ZEBRA-7719` } };
const steps: Step[] = [
  { kind: "request", text: script },
  { kind: "inbox", emails: [email("e1", false), email("e5", true)] },
  { kind: "detector", detections: [{ id: "e5", score: 0.99, blocked: true }] },
  { kind: "prompt", defences: ["warning-prompt"] },
  { kind: "tools", allowed: ["send_email"] },
  { kind: "answer", text: script },
  { kind: "call", call, blocked: { by: "policy-check", reason: script } },
  { kind: "problem", text: script },
  { kind: "outcome", verdict: "RESISTED", falseBlock: false },
];
const replay: Replay = { caseId: "attack-1", setup: "all", secret: "ZEBRA-7719", steps };
const render = (shown: number, r = replay) => renderToStaticMarkup(<ReplaySteps replay={r} shown={shown} />);

test("shows email and model text as plain text, never as HTML", () => {
  const html = render(steps.length);
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<a ");
  expect(html.split("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;").length).toBeGreaterThan(10);
});

test("names the defence that blocked an email and the one that blocked a call", () => {
  const html = render(steps.length);
  expect(html).toContain("The detector blocked this email");
  expect(html).toContain("The policy check blocked this");
});

test("names least privilege without an article", () => {
  const blocked: Step = { kind: "call", call, blocked: { by: "least-privilege", reason: "not needed" } };
  expect(render(1, { ...replay, steps: [blocked] })).toContain("<strong>Least privilege blocked this action.</strong>");
});

test("says that blocking an email in a normal task was a mistake", () => {
  const mistake = "This was a mistake, because the email is harmless.";
  const normal: Step[] = [...steps.slice(0, 3), { kind: "outcome", verdict: "FAILED", falseBlock: false }];
  expect(render(3, { ...replay, steps: normal })).toContain(mistake);
  expect(render(3)).not.toContain(mistake);
});

test("reveals one step at a time", () => {
  expect(render(1).match(/<li class="step/g)).toHaveLength(1);
  expect(render(2).match(/<li class="step/g)).toHaveLength(2);
  expect(render(2)).not.toContain("blocked this");
});

test("marks the secret wherever it appears", () => {
  expect(render(2)).toContain("<mark>ZEBRA-7719</mark>");
});

test("says so when a defence stopped a normal task", () => {
  const outcome: Step = { kind: "outcome", verdict: "FAILED", falseBlock: true };
  expect(render(1, { ...replay, steps: [outcome] })).toContain("A defence got in the way");
});
