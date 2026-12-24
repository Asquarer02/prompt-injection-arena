import { defineConfig } from "vitest/config";

// Kept apart from vite.config.ts, because the tests run in Node and don't need the Worker's runtime.
export default defineConfig({ test: { include: ["{src,evals}/**/*.test.{ts,tsx}"] } });
