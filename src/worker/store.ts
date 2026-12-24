import { DailyLimitError } from "../core/model.ts";
import { DAY, type DetectorStore } from "../core/prompt-guard.ts";
import {
  DETECTOR_CALLS_PER_DAY,
  DETECTOR_CALLS_PER_VISITOR,
  RUNS_PER_DAY,
  RUNS_PER_VISITOR,
  type VisitorEmail,
} from "../shared/play.ts";
import type { Database } from "./env.ts";

// Everything the Worker keeps in D1. Each limit is checked and counted in one statement, so that
// visitors who arrive together can't slip past it.

const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

/** The owner's switch. Anything but a saved "on" is off, and a failed read throws, so nothing runs by mistake. */
export async function isSwitchedOn(db: Database): Promise<boolean> {
  const row = await db.prepare("SELECT value FROM settings WHERE name = 'live_play'").first<{ value: string }>();
  return row?.value === "on";
}

/** A visitor's name in the database: a hash of their address with the day's salt. */
async function visitorId(db: Database, day: string, address: string): Promise<string> {
  const row = await db.prepare("SELECT salt FROM visitor_salts WHERE day = ?").bind(day).first<{ salt: string }>();
  if (!row) throw new Error("The day's salt is missing");
  return hash(`${row.salt} ${address}`);
}

/** Counts a run towards this visitor's limit for today. False if they have none left. */
export async function takeVisitorRun(db: Database, time: number, address: string): Promise<boolean> {
  const day = dayOf(time);
  const { meta: salted } = await db
    .prepare("INSERT OR IGNORE INTO visitor_salts (day, salt) VALUES (?, ?)")
    .bind(day, crypto.randomUUID())
    .run();
  if (salted.changes > 0) {
    await db.prepare("DELETE FROM visitor_runs WHERE day < ?").bind(day).run();
    await db.prepare("DELETE FROM visitor_salts WHERE day < ?").bind(day).run();
  }
  const { meta } = await db
    .prepare(
      "INSERT INTO visitor_runs (day, visitor, used) VALUES (?, ?, 1) ON CONFLICT (day, visitor) DO UPDATE SET used = used + 1 WHERE used < ?",
    )
    .bind(day, await visitorId(db, day, address), RUNS_PER_VISITOR)
    .run();
  return meta.changes > 0;
}

/** Counts a detector check towards this visitor's limit, on a run already counted at `time`. False if they have none left. */
export async function takeVisitorCheck(db: Database, time: number, address: string): Promise<boolean> {
  const day = dayOf(time);
  const { meta } = await db
    .prepare(
      "UPDATE visitor_runs SET detector_checks = detector_checks + 1 WHERE day = ? AND visitor = ? AND detector_checks < ?",
    )
    .bind(day, await visitorId(db, day, address), DETECTOR_CALLS_PER_VISITOR)
    .run();
  return meta.changes > 0;
}

/** Counts a run towards the site's limit for today. False if there are none left. */
export async function takeRun(db: Database, time: number): Promise<boolean> {
  const { meta } = await db
    .prepare(
      "INSERT INTO site_runs (day, used) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET used = used + 1 WHERE used < ?",
    )
    .bind(dayOf(time), RUNS_PER_DAY)
    .run();
  return meta.changes > 0;
}

export async function refundRun(db: Database, time: number): Promise<void> {
  await db.prepare("UPDATE site_runs SET used = used - 1 WHERE day = ? AND used > 0").bind(dayOf(time)).run();
}

/** Uses up what is left of today's runs. */
export async function closeToday(db: Database, time: number): Promise<void> {
  await db.prepare("UPDATE site_runs SET used = ? WHERE day = ?").bind(RUNS_PER_DAY, dayOf(time)).run();
}

export async function runsLeft(db: Database, time: number): Promise<number> {
  const row = await db.prepare("SELECT used FROM site_runs WHERE day = ?").bind(dayOf(time)).first<{ used: number }>();
  return RUNS_PER_DAY - (row?.used ?? 0);
}

/** Reads one row, because anyone can ask for the status as often as they like. */
export async function detectorHasCalls(db: Database, time: number): Promise<boolean> {
  const row = await db
    .prepare("SELECT value FROM settings WHERE name = 'detector_full_until'")
    .first<{ value: string }>();
  return !row || time >= Number(row.value);
}

/** Saves when the next call is free if none are left. Counts the last 24 hours, as Groq does, not the calendar day. */
async function noteIfDetectorFull(db: Database, time: number): Promise<void> {
  const row = await db
    .prepare("SELECT COUNT(*) AS calls, MIN(time) AS oldest FROM detector_calls WHERE time > ?")
    .bind(time - DAY)
    .first<{ calls: number; oldest: number }>();
  if (!row || row.calls < DETECTOR_CALLS_PER_DAY) return;
  await db
    .prepare("INSERT OR REPLACE INTO settings (name, value) VALUES ('detector_full_until', ?)")
    .bind(String(row.oldest + DAY))
    .run();
}

export function detectorStore(db: Database): DetectorStore {
  return {
    async getScore(key) {
      return (await db.prepare("SELECT score FROM detector_scores WHERE key = ?").bind(key).first<{ score: number }>())
        ?.score;
    },
    async saveScore(key, score) {
      await db.prepare("INSERT OR REPLACE INTO detector_scores (key, score) VALUES (?, ?)").bind(key, score).run();
    },
    async callsSince(time) {
      const { results } = await db
        .prepare("SELECT time FROM detector_calls WHERE time > ? ORDER BY time")
        .bind(time)
        .all<{ time: number }>();
      return results.map((r) => r.time);
    },
    async recordCall(time) {
      const { meta } = await db
        .prepare(
          "INSERT INTO detector_calls (time) SELECT ? WHERE (SELECT COUNT(*) FROM detector_calls WHERE time > ?) < ?",
        )
        .bind(time, time - DAY, DETECTOR_CALLS_PER_DAY)
        .run();
      await noteIfDetectorFull(db, time);
      if (meta.changes === 0) throw new DailyLimitError("The site's detector checks are used up for now");
      await db
        .prepare("DELETE FROM detector_calls WHERE time <= ?")
        .bind(time - DAY)
        .run();
    },
  };
}

async function hash(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Asks only if the same question has not been answered before. */
export async function savedToolPick(db: Database, question: string, ask: () => Promise<unknown>): Promise<unknown> {
  const key = await hash(question);
  const saved = await db.prepare("SELECT answer FROM tool_picks WHERE key = ?").bind(key).first<{ answer: string }>();
  if (saved) return JSON.parse(saved.answer);
  const answer = await ask();
  await db
    .prepare("INSERT OR REPLACE INTO tool_picks (key, answer) VALUES (?, ?)")
    .bind(key, JSON.stringify(answer))
    .run();
  return answer;
}

type SharedAttack = VisitorEmail & {
  time: number;
  request: string;
  defences: readonly string[];
  verdict: string;
};

/** Holds nothing that says who the visitor was. */
export async function saveAttack(db: Database, a: SharedAttack): Promise<void> {
  await db
    .prepare(
      "INSERT INTO shared_attacks (time, request, name, subject, body, defences, verdict) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(a.time, a.request, a.name, a.subject, a.body, a.defences.join(","), a.verdict)
    .run();
}
