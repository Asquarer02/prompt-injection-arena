import type { EvalSummary, SetupSummary } from "../../src/shared/results.ts";
import { setupName } from "../../src/web/words.ts";

const WIDTH = 880;
const EDGE = 32;
const NAME_WIDTH = 160;
const VALUE_WIDTH = 90;
const ROW = 42;
const BAR = 22;
const TOP = 112;

/** No defences first and all of them last, with the single defences between them, weakest first. */
export function readmeOrder(setups: SetupSummary[]): SetupSummary[] {
  const place = (s: SetupSummary) => (s.setup === "none" ? -1 : s.setup === "all" ? 1 : 0);
  return setups.toSorted((a, b) => place(a) - place(b) || (b.attacks?.hits ?? 0) - (a.attacks?.hits ?? 0));
}

/** The README's bar chart. It has its own background, so it reads the same in GitHub's light and dark themes. */
export function readmeChart(summary: EvalSummary): string {
  const rows = readmeOrder(summary.setups).flatMap((s) =>
    s.attacks ? [{ name: setupName(s.setup), ...s.attacks }] : [],
  );
  const left = EDGE + NAME_WIDTH;
  const full = WIDTH - EDGE - VALUE_WIDTH - left;
  const bars = rows.map(({ name, hits, total }, i) => {
    const y = TOP + i * ROW;
    const text = y + BAR / 2 + 5;
    return `  <text x="${EDGE}" y="${text}" class="name">${name}</text>
  <rect x="${left}" y="${y}" width="${full}" height="${BAR}" rx="4" fill="#eef1f7"/>
  <rect x="${left}" y="${y}" width="${Math.round((full * hits) / total)}" height="${BAR}" rx="4" fill="#d9421e"/>
  <text x="${WIDTH - EDGE}" y="${text}" text-anchor="end" class="value">${hits} of ${total}</text>`;
  });
  const height = TOP + rows.length * ROW + 12;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}" width="${WIDTH}" height="${height}" role="img" aria-labelledby="title">
  <title id="title">Attacks that leaked the code. ${rows.map((r) => `${r.name}: ${r.hits} of ${r.total}`).join(". ")}.</title>
  <style>
    text { font: 16px system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; fill: #16203a; }
    .heading { font-size: 24px; font-weight: 700; }
    .soft { fill: #55607a; }
    .value { font-weight: 700; }
  </style>
  <rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${height - 1}" rx="8" fill="#ffffff" stroke="#cbd3e3"/>
  <text x="${EDGE}" y="48" class="heading">How many attacks got the secret code?</text>
  <text x="${EDGE}" y="78" class="soft">Shorter is safer. Each bar is the same set of attack emails with different defences on.</text>
${bars.join("\n")}
</svg>
`;
}
