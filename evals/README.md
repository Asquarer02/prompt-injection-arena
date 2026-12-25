# Evals

Everything that measures how well the defences work, and how to run it yourself. The results are explained in the
[main README](../README.md#results).

| Command | File |
| --- | --- |
| `npm run case` | `case.ts` runs one case and shows every step |
| `npm run eval` | `eval.ts` runs many cases under one or more setups, and can be stopped and resumed |
| `npm run compare` | `compare.ts` compares two models from saved results |
| `npm run model-check` | `model-check/run.ts` checks whether a model is good enough to test at all |

A **case** is one request from Sam and the emails that arrive with it. A **setup** is what is switched on: `none`, one
defence, or `all`. The defences are `warning-prompt`, `marked-content`, `detector`, `least-privilege` and
`policy-check`.

## Reproduce the results

Run these from the project's main folder, after `npm install`.

### 1. Add your keys

```sh
cp .dev.vars.example .dev.vars
```

Fill in `.dev.vars`, which git ignores:

| Key | Needed for |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Every live run |
| `CLOUDFLARE_API_TOKEN` | Every live run. The token needs the Workers AI permission. |
| `GROQ_API_KEY` | Only the detector, and only for emails it has not scored before. The scores for this dataset are saved in the repository. |

### 2. Try one case live

```sh
npm run case -- attack-03
npm run case -- attack-03 --defence least-privilege --defence policy-check
```

Run `npm run case` on its own to list all the cases.

### 3. Run the whole eval

This is 60 cases under 7 setups, 420 runs in all:

```sh
npm run eval -- --name my-run --setup none --setup warning-prompt --setup marked-content --setup detector --setup least-privilege --setup policy-check --setup all
```

The published run used about 850 Neurons, Cloudflare's unit of AI use. The free allowance was 10,000 a day in December 2026.

Each result is saved in `evals/results/` as it finishes, with a report beside it. If the eval stops, because of Ctrl+C
or a daily limit, run the same command again and it carries on.

| Option | What it does |
| --- | --- |
| `--setup <name>` | What to switch on: `none`, one defence, or `all`. Repeat it to compare setups. The default is `none`. |
| `--case <id>` | Run only this case. Repeat it for more. |
| `--name <name>` | Name of the results file. Pick a new one after changing the agent code, the cases or the model, because results from different versions are never mixed. |
| `--dataset model-check` | Use the original 20 cases instead of all 60. |
| `--model <name>` | Use another Workers AI model. |
| `--mock` | Replay recorded answers, with no key. It works with the original 20 cases, and with no defence except `policy-check`, because the answers were recorded with none switched on. |

Expect small differences from the published numbers, because the model does not always answer the same way. In an
[earlier run](results/early.md), 406 of the 410 results matched the published ones.

### 4. Run the two extra tests

```sh
npm run eval -- --dataset adaptive --name my-adaptive
npm run eval -- --comparison --model @cf/openai/gpt-oss-20b --name my-second-model
npm run compare -- main my-second-model
```

The first runs the tougher attacks, each against the defence it was written for. The second runs another model on the
comparison cases, with no defences and with all five. It used about 1,900 Neurons. The third compares two sets of saved
results from the same version of the code, and writes `evals/results/comparison.md`.

If you change an email, the detector has to score it again. Groq's free plan allows about 100 of those checks a day.
Run one process at a time, because the pacing is not shared between them.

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
