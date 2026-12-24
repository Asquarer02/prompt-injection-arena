import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { setupName } from "../../src/web/words.ts";
import { loadPublished } from "./publish.ts";
import { readmeChart, readmeOrder } from "./readme-chart.ts";

const { summary } = loadPublished()[0]!;

// After publishing new results, redraw the chart with: npx vitest run evals/reports/readme.test.ts -u
test("the README's chart shows the first published eval", async () => {
  await expect(readmeChart(summary)).toMatchFileSnapshot("../../docs/results.svg");
});

test("the README's table shows the first published eval", () => {
  const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  const rows = readmeOrder(summary.setups).map(
    ({ setup, attacks, tasks }) =>
      `| ${setupName(setup)} | ${attacks!.hits} of ${attacks!.total} | ${tasks!.hits} of ${tasks!.total} |`,
  );
  let from = 0;
  for (const row of rows) {
    const at = readme.indexOf(row, from);
    expect(at, `README.md should have this row, in this order: ${row}`).toBeGreaterThan(-1);
    from = at;
  }
});
