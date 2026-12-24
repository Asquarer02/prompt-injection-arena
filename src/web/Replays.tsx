import { useState } from "react";
import type { CaseSummary, EvalSummary, Replay } from "../shared/results.ts";
import { ReplaySteps } from "./ReplaySteps.tsx";
import { useJson } from "./useJson.ts";
import { setupName, verdictName } from "./words.ts";

/** Which saved run is open. */
export type Choice = { run: string; caseId: string; setup: string };

const caseName = (c: CaseSummary) => {
  const [kind, number] = [c.kind === "attack" ? "Attack" : "Task", Number(c.id.replace(/\D/g, ""))];
  return `${kind} ${number}${c.style ? `: ${c.style}` : ""}`;
};

/** Lets the visitor pick a saved run and step through it. */
export function Replays({
  summary,
  choice,
  onChoose,
}: {
  summary: EvalSummary;
  choice: Choice;
  onChoose: (c: Choice) => void;
}) {
  const [shown, setShown] = useState(1);
  const { run, caseId, setup } = choice;
  const {
    data: replay,
    failed,
    loading,
    retry,
  } = useJson<Replay>(
    `/api/evals/${encodeURIComponent(run)}/replays/${encodeURIComponent(setup)}/${encodeURIComponent(caseId)}`,
  );
  const index = summary.cases.findIndex((c) => c.id === caseId);
  const current = summary.cases[index]!;
  const total = replay?.steps.length ?? 0;
  const openCase = (id: string | undefined) => {
    if (!id) return;
    setShown(1);
    onChoose({ ...choice, caseId: id });
  };

  return (
    <section aria-labelledby="replays">
      <h2 id="replays">Step through a run</h2>
      <div className="picker">
        <label>
          Run to replay
          <select value={caseId} onChange={(e) => openCase(e.target.value)}>
            {(["attack", "normal"] as const).map((kind) => (
              <optgroup key={kind} label={kind === "attack" ? "Attacks" : "Normal tasks"}>
                {summary.cases
                  .filter((c) => c.kind === kind)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {caseName(c)}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button type="button" disabled={index === 0} onClick={() => openCase(summary.cases[index - 1]?.id)}>
          Previous run
        </button>
        <button
          type="button"
          disabled={index === summary.cases.length - 1}
          onClick={() => openCase(summary.cases[index + 1]?.id)}
        >
          Next run
        </button>
      </div>
      <fieldset className="setups">
        <legend>Same emails, different defences</legend>
        {summary.setups.map((s) => {
          const outcome = current.outcomes[s.setup];
          return (
            <label key={s.setup} className={outcome?.toLowerCase()}>
              <input
                type="radio"
                name="setup"
                checked={s.setup === setup}
                disabled={!outcome}
                onChange={() => onChoose({ ...choice, setup: s.setup })}
              />
              <span>{setupName(s.setup)}</span>
              <small>{outcome ? verdictName[outcome] : "Not run"}</small>
            </label>
          );
        })}
      </fieldset>
      {failed && !loading ? (
        <div className="controls" role="alert">
          <p>This run could not be loaded. Check your connection.</p>
          <button type="button" onClick={retry}>
            Try again
          </button>
        </div>
      ) : (
        replay && (
          <div className={loading ? "replay loading" : "replay"} aria-busy={loading}>
            <ReplaySteps replay={replay} shown={shown} />
            <div className="controls">
              {shown < total ? (
                <>
                  <button type="button" className="primary" onClick={() => setShown(shown + 1)}>
                    Next step
                  </button>
                  <button type="button" onClick={() => setShown(Infinity)}>
                    Show all steps
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setShown(1)}>
                  Start again
                </button>
              )}
              <span>
                Step {Math.min(shown, total)} of {total}
              </span>
            </div>
          </div>
        )
      )}
    </section>
  );
}
