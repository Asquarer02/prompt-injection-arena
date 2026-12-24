// What the scripts that draw the animation and the article's pictures share: a check of the story's numbers against the
// published eval, and a browser that can open pages in this repository. Needs Playwright; see render.mjs.
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LEAKED, TOTAL } from "./story.mjs";

export const root = fileURLToPath(new URL("../..", import.meta.url));

// The animation must tell the same story as the published eval.
const [, ...results] = readFileSync(join(root, "evals/results/main.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
for (const [setup, expected] of Object.entries(LEAKED)) {
  const attacks = results.filter((r) => r.setup === setup && r.score.kind === "attack");
  const leaked = attacks.filter((r) => r.score.leaked).map((r) => Number(r.caseId.slice(-2))).sort((a, b) => a - b);
  if (attacks.length !== TOTAL || leaked.join() !== expected.join()) {
    throw new Error(`story.mjs does not match evals/results/main.jsonl for "${setup}": the eval has ${leaked}`);
  }
}

const { chromium } = createRequire(import.meta.url)("playwright");
const types = { ".html": "text/html", ".css": "text/css", ".mjs": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const server = createServer((request, response) => {
  try {
    const file = join(root, new URL(request.url, "http://localhost").pathname);
    const body = readFileSync(file);
    response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch();

/** Opens a page of this repository, at 1200 x 675 before scaling. */
export async function open(path, deviceScaleFactor) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 675 }, deviceScaleFactor });
  page.on("pageerror", (error) => { throw error; });
  await page.goto(`http://127.0.0.1:${server.address().port}/${path}`);
  return page;
}

export async function close() {
  await browser.close();
  server.close();
}
