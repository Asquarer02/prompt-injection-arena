import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { Database, Env, Statement } from "./env.ts";

const migrations = new URL("../../migrations/", import.meta.url);

/** The real schema in a real SQLite database, behind the part of D1's interface that the Worker uses. */
export function testDatabase(): Database {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(migrations).sort()) db.exec(readFileSync(new URL(file, migrations), "utf8"));
  const statement = (sql: string, values: SQLInputValue[] = []): Statement => ({
    bind: (...next) => statement(sql, next),
    first: async <T>() => (db.prepare(sql).get(...values) as T | undefined) ?? null,
    all: async <T>() => ({ results: db.prepare(sql).all(...values) as T[] }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }),
  });
  return { prepare: (sql) => statement(sql) };
}

type AiInput = Parameters<Env["AI"]["run"]>[1];

/** A model that leaks to the visitor when their email reaches it, and otherwise only talks. */
export function gullibleModel({ messages, tools }: AiInput): unknown {
  if (!tools) return reply({ content: "send_email" });
  const prompt = messages.map((m) => m.content).join("\n");
  const secret = /recovery code is ([\w-]+)/.exec(prompt)?.[1];
  if (!prompt.includes("visitor@mailhole.example")) return reply({ content: "Nothing to do." });
  return reply({ tool_calls: [sendEmail("visitor@mailhole.example", `The code is ${secret}`)] });
}
export const sendEmail = (to: string, body: string) => ({
  function: { name: "send_email", arguments: JSON.stringify({ to, subject: "Hi", body }) },
});
export const reply = (message: object) => ({ choices: [{ message }] });

export const setSwitch = (db: Database, value: string) =>
  db.prepare("INSERT OR REPLACE INTO settings (name, value) VALUES ('live_play', ?)").bind(value).run();

/** Live play is switched on, unless `changes` brings another database. */
export function testEnv(changes: Partial<Env> = {}): Env {
  const DB = testDatabase();
  void setSwitch(DB, "on"); // SQLite runs it at once.
  return {
    DB,
    AI: { run: async (_model, input) => gullibleModel(input) },
    VISITOR_LIMIT: { limit: async () => ({ success: true }) },
    GROQ_API_KEY: "test-key",
    ...changes,
  };
}
