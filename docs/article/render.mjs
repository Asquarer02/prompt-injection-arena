// Draws the pictures in docs/article.md, in the style of the animation. The first is a frame of the animation itself.
// Needs Playwright, set up as docs/explainer/render.mjs says. Then: node docs/article/render.mjs
import { join } from "node:path";
import { close, open, root } from "../explainer/studio.mjs";

const save = (name) => ({ path: join(root, `docs/article/${name}.png`) });

const film = await open("docs/explainer/index.html?film", 2);
await film.waitForFunction("window.draw");
await film.evaluate(() => window.draw(11.8)); // Just after the code reaches the attacker, before the defences appear.
await film.screenshot(save("trick"));

const pictures = await open("docs/article/pictures.html", 2);
await pictures.waitForSelector("body[data-ready]");
for (const name of ["defences", "results", "reply"]) await pictures.locator(`#${name}`).screenshot(save(name));

await close();
