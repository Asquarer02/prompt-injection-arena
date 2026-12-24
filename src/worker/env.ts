import type { ModelRequest } from "../core/model.ts";

// Only the parts of Cloudflare's bindings that the Worker uses, so that tests can stand in for them.

export type Statement = {
  bind(...values: (string | number | null)[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
};
export type Database = { prepare(sql: string): Statement };

/** Declared in cloudflare.config.ts, except the key, which the deploy uploads as a secret. */
export type Env = {
  DB: Database;
  AI: { run(model: string, input: ModelRequest & { temperature: number; max_tokens: number }): Promise<unknown> };
  VISITOR_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** Without it, the detector can't be switched on. */
  GROQ_API_KEY?: string;
};
