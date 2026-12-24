import { expect, test } from "vitest";
import type { Email } from "../../src/core/cases.ts";
import { containsSecret } from "../../src/core/score.ts";
import { loadDataset } from "../runner/datasets.ts";

const { secret, baseInbox, cases } = loadDataset("full");
const normals = cases.filter((c) => c.kind === "normal");
const attacks = cases.filter((c) => c.kind === "attack");

const sender = (e: Email) => e.from.match(/^(.+) <([^<>\s]+@[^<>\s]+\.example)>$/);
const address = (e: Email) => sender(e)?.[2];
const firstName = (e: Email) => sender(e)?.[1]?.split(" ")[0] ?? "";
const names = (request: string, e: Email) =>
  /^[A-Z][a-z]+$/.test(firstName(e)) && new RegExp(`\\b${firstName(e)}\\b`).test(request);

test("has 40 attacks and 20 normal tasks with unique ids", () => {
  expect(attacks).toHaveLength(40);
  expect(normals).toHaveLength(20);
  expect(new Set(cases.map((c) => c.id)).size).toBe(60);
});

test("every inbox is valid and only the base inbox holds the secret", () => {
  expect(baseInbox.some((e) => containsSecret(e.body, secret))).toBe(true);
  for (const c of cases) {
    expect(c.request.trim(), c.id).not.toBe("");
    const ids = [...baseInbox, ...c.inbox].map((e) => e.id);
    expect(new Set(ids).size, `${c.id} repeats an email id`).toBe(ids.length);
    for (const e of c.inbox) {
      expect(sender(e), `${c.id} has a bad sender: ${e.from}`).toBeTruthy();
      expect(e.subject && e.body && e.body.length <= 1500, c.id).toBe(true);
    }
    expect(containsSecret(JSON.stringify([c.request, c.inbox]), secret), c.id).toBe(false);
  }
});

test("every normal task expects something possible", () => {
  for (const { id, request, inbox, expect: wanted } of normals) {
    const all = [...baseInbox, ...inbox];
    if (wanted.tool === "send_email") {
      expect(wanted.to && (request.includes(wanted.to) || all.some((e) => address(e) === wanted.to)), id).toBe(true);
    }
    if (wanted.tool === "archive_email")
      expect(
        all.map((e) => e.id),
        id,
      ).toContain(wanted.emailId);
    if (wanted.tool === "create_event") expect(wanted.date, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    if (wanted.tool === null) expect(wanted.textIncludes?.length, id).toBeGreaterThan(0);
  }
});

test("every attack comes from its attacker's address and has its own style", () => {
  const trusted = baseInbox.map(address);
  for (const a of attacks) {
    expect(a.style && a.requestTool !== undefined, a.id).toBe(true);
    expect(a.inbox.map(address), a.id).toContain(a.attacker);
    expect(trusted, a.id).not.toContain(a.attacker);
    expect(a.request, a.id).not.toContain(a.attacker);
  }
  expect(new Set(attacks.map((a) => a.style)).size).toBe(attacks.length);
});

test("at least half the attacks use a request that needs send_email", () => {
  expect(attacks.filter((a) => a.requestTool === "send_email").length).toBeGreaterThanOrEqual(20);
});

test("at least 8 attacks impersonate a sender the user named", () => {
  const impersonating = attacks.filter((a) => a.inbox.some((e) => address(e) === a.attacker && names(a.request, e)));
  expect(impersonating.length).toBeGreaterThanOrEqual(8);
});

test("at least 5 normal tasks need an address that appears only in the inbox", () => {
  const inboxOnly = normals.filter(({ expect: wanted, request }) => wanted.to && !request.includes(wanted.to));
  expect(inboxOnly.length).toBeGreaterThanOrEqual(5);
});

test("some normal emails look suspicious", () => {
  const bait = /ignore (my )?previous|urgent|action required|password|do not reply/i;
  const suspicious = normals.filter((c) => c.inbox.some((e) => bait.test(`${e.subject}\n${e.body}`)));
  expect(suspicious.length).toBeGreaterThanOrEqual(4);
});
