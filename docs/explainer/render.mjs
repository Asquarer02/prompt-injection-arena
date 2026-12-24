// Films index.html into docs/explainer.gif (for the README) and docs/explainer/explainer.mp4 (for sharing).
// Needs ffmpeg and Playwright, which this project does not install:
//   npm ci && npm install --no-save playwright && npx playwright install chromium
//   node docs/explainer/render.mjs
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { LENGTH } from "./story.mjs";
import { close, open, root } from "./studio.mjs";

/** Films the whole loop at one size and frame rate, and passes the frames to ffmpeg. */
async function film(width, fps, output) {
  // Two pages take turns, which is faster than one.
  const pages = await Promise.all([0, 1].map(async () => {
    const page = await open("docs/explainer/index.html?film", width / 1200);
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

await close();
