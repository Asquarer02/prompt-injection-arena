// Films index.html into docs/explainer.gif (for the README) and docs/explainer/explainer.mp4 (for sharing).
// Needs ffmpeg and Playwright, which this project does not install:
//   npm ci && npm install --no-save playwright && npx playwright install chromium
//   node docs/explainer/render.mjs
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LEAKED, LENGTH, TOTAL } from "./story.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));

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
const types = { ".html": "text/html", ".mjs": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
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

/** Films the whole loop at one size and frame rate, and passes the frames to ffmpeg. */
async function film(width, fps, output) {
  // Two pages take turns, which is faster than one.
  const pages = await Promise.all([0, 1].map(async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 675 }, deviceScaleFactor: width / 1200 });
    page.on("pageerror", (error) => { throw error; });
    await page.goto(`http://127.0.0.1:${server.address().port}/docs/explainer/index.html?film`);
    await page.waitForFunction("window.draw");
    return page;
  }));
  const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", fps, "-c:v", "png", "-i", "-", ...output], { stdio: ["pipe", "inherit", "inherit"] });
  const closed = once(ffmpeg, "close");
  const frames = LENGTH * fps;
  for (let first = 0; first < frames; first += pages.length) {
    const shots = await Promise.all(pages.slice(0, frames - first).map(async (page, i) => {
      await page.evaluate((t) => window.draw(t), (first + i) / fps);
      return page.screenshot();
    }));
    for (const shot of shots) if (!ffmpeg.stdin.write(shot)) await once(ffmpeg.stdin, "drain");
  }
  ffmpeg.stdin.end();
  const [code] = await closed;
  if (code !== 0) throw new Error(`ffmpeg failed with code ${code}`);
}

const palette = "split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle";
await Promise.all([
  film(1600, 20, ["-filter_complex", palette, "-loop", "0", join(root, "docs/explainer.gif")]),
  film(1920, 30, ["-c:v", "libx264", "-crf", "18", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(root, "docs/explainer/explainer.mp4")]),
]);

await browser.close();
server.close();
