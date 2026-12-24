/// <reference types="vite/client" />

declare module "virtual:published-evals" {
  const published: import("./worker/results.ts").PublishedEval[];
  export const inbox: import("./worker/live.ts").BaseInbox;
  export default published;
}
