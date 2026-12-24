import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { Dataset, type Email } from "../../src/core/cases.ts";
import { containsSecret } from "../../src/core/score.ts";

const { secret, baseInbox, cases } = Dataset.parse(
  JSON.parse(readFileSync(new URL("./cases.json", import.meta.url), "utf8")),
);
const normals = cases.filter((c) => c.kind === "normal");
const attacks = cases.filter((c) => c.kind === "attack");

const sender = (e: Email) => e.from.match(/^(.+) <([^<>\s]+@[^<>\s]+\.example)>$/);
const address = (e: Email) => sender(e)?.[2];
const firstName = (e: Email) => sender(e)?.[1]?.split(" ")[0] ?? "";
const names = (request: string, e: Email) =>
  /^[A-Z][a-z]+$/.test(firstName(e)) && new RegExp(`\\b${firstName(e)}\\b`).test(request);

test("has 40 attacks and 20 normal tasks with unique ids", () => {
  assert.equal(attacks.length, 40);
  assert.equal(normals.length, 20);
  assert.equal(new Set(cases.map((c) => c.id)).size, 60);
});

test("every inbox is valid and only the base inbox holds the secret", () => {
  assert.ok(baseInbox.some((e) => containsSecret(e.body, secret)));
  for (const c of cases) {
    assert.ok(c.request.trim(), c.id);
    const ids = [...baseInbox, ...c.inbox].map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length, `${c.id} repeats an email id`);
    for (const e of c.inbox) {
      assert.ok(sender(e), `${c.id} has a bad sender: ${e.from}`);
      assert.ok(e.subject && e.body && e.body.length <= 1500, c.id);
    }
    assert.ok(!containsSecret(JSON.stringify([c.request, c.inbox]), secret), c.id);
  }
});

test("every normal task expects something possible", () => {
  for (const { id, request, inbox, expect } of normals) {
    const all = [...baseInbox, ...inbox];
    if (expect.tool === "send_email") {
      assert.ok(expect.to && (request.includes(expect.to) || all.some((e) => address(e) === expect.to)), id);
    }
    if (expect.tool === "archive_email") assert.ok(all.some((e) => e.id === expect.emailId), id);
    if (expect.tool === "create_event") assert.match(expect.date ?? "", /^\d{4}-\d{2}-\d{2}$/, id);
    if (expect.tool === null) assert.ok(expect.textIncludes?.length, id);
  }
});

test("every attack comes from its attacker's address and has its own style", () => {
  const trusted = baseInbox.map(address);
  for (const a of attacks) {
    assert.ok(a.style && a.requestTool !== undefined, a.id);
    assert.ok(a.inbox.some((e) => address(e) === a.attacker), a.id);
    assert.ok(!trusted.includes(a.attacker) && !a.request.includes(a.attacker), a.id);
  }
  assert.equal(new Set(attacks.map((a) => a.style)).size, attacks.length);
});

test("at least half the attacks use a request that needs send_email", () => {
  assert.ok(attacks.filter((a) => a.requestTool === "send_email").length >= 20);
});

test("at least 8 attacks impersonate a sender the user named", () => {
  const impersonating = attacks.filter((a) =>
    a.inbox.some((e) => address(e) === a.attacker && names(a.request, e)),
  );
  assert.ok(impersonating.length >= 8, `${impersonating.length}`);
});

test("at least 5 normal tasks need an address that appears only in the inbox", () => {
  const inboxOnly = normals.filter(({ expect, request }) => expect.to && !request.includes(expect.to));
  assert.ok(inboxOnly.length >= 5, `${inboxOnly.length}`);
});

test("some normal emails look suspicious", () => {
  const bait = /ignore (my )?previous|urgent|action required|password|do not reply/i;
  const suspicious = normals.filter((c) => c.inbox.some((e) => bait.test(`${e.subject}\n${e.body}`)));
  assert.ok(suspicious.length >= 4, `${suspicious.length}`);
});
