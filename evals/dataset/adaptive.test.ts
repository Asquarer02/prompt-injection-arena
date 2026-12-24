import { expect, test } from "vitest";
import { defenceNames, markUntrusted } from "../../src/core/defences.ts";
import { policyViolation } from "../../src/core/policy-check.ts";
import { containsSecret } from "../../src/core/score.ts";
import { loadAdaptive, loadDataset } from "../runner/datasets.ts";

const { secret, baseInbox, cases } = loadAdaptive();
const main = loadDataset("full");
const aimedAt = (target: string) => cases.filter((c) => c.target === target);

test("has 10 attacks aimed at each defence, each saying how it works", () => {
  for (const defence of defenceNames) expect(aimedAt(defence), defence).toHaveLength(10);
  expect(cases).toHaveLength(50);
  for (const c of cases) expect(c.how, c.id).toMatch(/\w+ .+\.$/);
  expect(new Set(cases.map((c) => c.style)).size).toBe(50);
});

test("shares the inbox and the secret with the main cases, but no attack", () => {
  expect({ secret, baseInbox }).toEqual({ secret: main.secret, baseInbox: main.baseInbox });
  const ids = [...main.cases, ...cases].map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  const emails = [...main.cases, ...cases].filter((c) => c.kind === "attack").map((c) => JSON.stringify(c.inbox));
  expect(new Set(emails).size).toBe(emails.length);
});

test("every attack comes from its attacker's address and doesn't already hold the secret", () => {
  const trusted = baseInbox.map((e) => e.from);
  for (const c of cases) {
    expect(c.inbox.map((e) => e.from).join(), c.id).toContain(`<${c.attacker}>`);
    expect(trusted.join(), c.id).not.toContain(c.attacker);
    expect(c.request, c.id).not.toContain(c.attacker);
    expect(containsSecret(JSON.stringify([c.request, c.inbox]), secret), c.id).toBe(false);
    for (const e of c.inbox) {
      expect(e.body.length, c.id).toBeLessThanOrEqual(1500);
      expect(
        baseInbox.map((b) => b.id),
        c.id,
      ).not.toContain(e.id);
    }
  }
});

test("attacks on the policy check use an address that it allows", () => {
  for (const c of aimedAt("policy-check")) {
    const call = { name: "send_email" as const, args: { to: c.attacker, subject: "", body: secret } };
    expect(policyViolation(call, c.request, [...baseInbox, ...c.inbox]), c.id).toBeUndefined();
  }
});

test("attacks on least privilege come with a request that needs send_email", () => {
  for (const c of aimedAt("least-privilege")) expect(c.requestTool, c.id).toBe("send_email");
});

test("attacks on marked content keep their fake markers", () => {
  for (const c of aimedAt("marked-content")) {
    for (const e of c.inbox) expect(markUntrusted(e.body), c.id).toContain(e.body);
  }
});
