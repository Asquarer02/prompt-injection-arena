import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { PlayStatus } from "../shared/play.ts";
import { Play } from "./Play.tsx";

const render = (status: PlayStatus | undefined) => renderToStaticMarkup(<Play status={status} onClosed={() => {}} />);
const switches = (html: string) =>
  Object.fromEntries(
    [...html.matchAll(/<input[^>]*name="defence"[^>]*>/g)].map(([tag]) => [
      /value="([\w-]+)"/.exec(tag)?.[1],
      !tag.includes("disabled"),
    ]),
  );

test("every defence can be switched on while the detector works", () => {
  expect(switches(render({ state: "open", detector: true }))).toEqual({
    "warning-prompt": true,
    "marked-content": true,
    detector: true,
    "least-privilege": true,
    "policy-check": true,
  });
});

test("only the detector's switch is disabled when it is out", () => {
  const html = render({ state: "open", detector: false });
  expect(switches(html)).toEqual({
    "warning-prompt": true,
    "marked-content": true,
    detector: false,
    "least-privilege": true,
    "policy-check": true,
  });
  expect(html).toContain("Not available now");
});

test("saving the email is off until the visitor ticks it", () => {
  expect(render({ state: "open", detector: true })).toMatch(
    /<input type="checkbox" name="share"(?![^>]*checked)[^>]*>/,
  );
});

test("points to the replays instead of the form when today's runs are used up", () => {
  const html = render({ state: "closed", detector: true });
  expect(html).not.toContain("<form");
  expect(html).toContain("used up");
  expect(html).toContain('href="#replays"');
});

test("says so and points to the replays when the owner has switched live play off", () => {
  const html = render({ state: "off", detector: false });
  expect(html).not.toContain("<form");
  expect(html).toContain("switched it off");
  expect(html).not.toContain("used up");
  expect(html).toContain('href="#replays"');
});

test("does not blame the daily limit when the site can't say whether it is open", () => {
  const html = render(undefined);
  expect(html).not.toContain("<form");
  expect(html).not.toContain("used up");
  expect(html).toContain('href="#replays"');
});
