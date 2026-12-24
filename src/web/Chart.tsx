import type { CSSProperties } from "react";
import type { EvalSummary, Rate } from "../shared/results.ts";
import { percent, setupName } from "./words.ts";

const range = (r: Rate) => `${percent(r.low)} to ${percent(r.high)}`;
const series = [
  { key: "attacks", name: "Attacks that worked", unit: "attacks worked" },
  { key: "tasks", name: "Normal tasks done", unit: "normal tasks done" },
] as const;

function Mark({ rate, kind, setup }: { rate: Rate; kind: (typeof series)[number]; setup: string }) {
  const share = rate.hits / rate.total;
  const at = { "--at": share, "--low": rate.low, "--high": rate.high } as CSSProperties;
  const words = `${rate.hits} of ${rate.total} ${kind.unit}`;
  return (
    <div
      className={`mark ${kind.key}`}
      style={at}
      tabIndex={0}
      role="img"
      aria-label={`${setupName(setup)}: ${words}, ${percent(share)}. 95% range ${range(rate)}.`}
    >
      <span className="track">
        <span className="whisker" />
        <span className="dot" />
        <span className="tip">
          <strong>{percent(share)}</strong> {words}
          <br />
          95% range: {range(rate)}
        </span>
      </span>
      <span className="value">{percent(share)}</span>
    </div>
  );
}

export function Chart({ summary }: { summary: EvalSummary }) {
  return (
    <figure className="chart">
      <ul className="legend">
        {series.map((s) => (
          <li key={s.key} className={s.key}>
            {s.name}
          </li>
        ))}
      </ul>
      <div className="axis" aria-hidden="true">
        <span className="track">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <span key={t} style={{ "--at": t } as CSSProperties}>
              {percent(t)}
            </span>
          ))}
        </span>
      </div>
      {summary.setups.map((s) => (
        <div className="row" key={s.setup}>
          <h3>{setupName(s.setup)}</h3>
          <div className="marks">
            {series.map((k) => {
              const rate = s[k.key];
              return rate && <Mark key={k.key} rate={rate} kind={k} setup={s.setup} />;
            })}
          </div>
        </div>
      ))}
      <details>
        <summary>See the numbers as a table</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Setup</th>
                {series.map((s) => (
                  <th scope="col" key={s.key}>
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {summary.setups.map((s) => (
                <tr key={s.setup}>
                  <th scope="row">{setupName(s.setup)}</th>
                  {series.map(({ key }) => {
                    const rate = s[key];
                    return (
                      <td key={key}>
                        {rate
                          ? `${rate.hits} of ${rate.total}, ${percent(rate.hits / rate.total)} (${range(rate)})`
                          : "Not run"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
