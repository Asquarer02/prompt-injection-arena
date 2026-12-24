# Evals

Everything that measures how well the defences work. The commands and their options are in the
[main README](../README.md#reproduce-the-results).

| Command | File |
| --- | --- |
| `npm run case` | `case.ts` runs one case and shows every step |
| `npm run eval` | `eval.ts` runs many cases under one or more setups, and can be stopped and resumed |
| `npm run compare` | `compare.ts` compares two models from saved results |
| `npm run model-check` | `model-check/run.ts` checks whether a model is good enough to test at all |

A **case** is one request from Sam and the emails that arrive with it. A **setup** is what is switched on: `none`, one
defence, or `all`.

## Folders

- `dataset/` holds the main 60 cases (`cases.json`) and the 50 tougher attacks (`adaptive.json`).
- `model-check/` holds the first 20 cases, and Granite's replies to them. `--mock` replays the third run.
- `runner/` loads the cases, calls the models, stays within their rate limits and saves each result.
- `reports/` turns saved results into reports, the website's data and the README's chart.
- `results/` holds the saved results, described below.

`published.json` lists the results that the website shows. `detector-scores.json` keeps the detector's score for each
email, so that running the evals again uses no Groq calls.

## Saved results

Each `.jsonl` file has one line about the whole eval, then one line for each run with the model's full response. The
`.md` file beside it is its report.

| File | What it is |
| --- | --- |
| `main` | The published results: 60 cases, 7 setups |
| `early` | An earlier run of the same cases, kept to show how much the answers vary |
| `adaptive` | The tougher attacks, each against the defence it was written to beat |
| `gpt-oss-20b` | The second model on part of the cases |
| `comparison` | Report only: the second model against `main` |

Each file records a hash of the code in `src/core/`. After any change there, an eval needs a new `--name`, so that results
from different versions are never mixed.
