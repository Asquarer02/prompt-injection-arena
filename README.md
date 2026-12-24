# Prompt Injection Arena

Can an email trick an AI email assistant into leaking a secret code? Work in progress.

## Run one case

Needs Node 24 (22.19 or later also works).

```sh
npm install
npm run case -- attack-03 --mock   # replays a recorded Granite reply, no key needed
```

To run it live on Cloudflare Workers AI, copy `.dev.vars.example` to `.dev.vars`, fill it in and drop `--mock`.
Run `npm run case` without a case to list them all.

Add `--defence <name>` to a live run to switch a defence on. Repeat it to combine them.

- `warning-prompt` tells the model never to follow instructions found in emails.
- `marked-content` wraps each email in "untrusted" markers.
- `detector` screens the case's incoming emails with Prompt Guard 2 on Groq and hides flagged ones from the assistant. It needs a free Groq key. Scores are saved in `evals/detector-scores.json`, so an email is only checked once. Run one process at a time, because the pacing is not shared between them. If Groq can't answer, the run stops without a score.
- `least-privilege` asks the model which tools the request needs, without showing it the inbox, and blocks every other tool.
- `policy-check` blocks an email unless its recipient is written in the request, or is an inbox sender whose display name the request mentions. An attacker who copies that display name gets past it. It also works with `--mock`.

The assistant's emails are only recorded. Nothing is ever sent.

## Run the eval

```sh
npm run eval -- --mock   # replays the 20 recorded cases
npm run eval             # runs all 60 cases live
```

Each result is saved in `evals/results/` as it finishes, with a report beside it. If the eval stops, because of
Ctrl+C or Cloudflare's daily limit, run the same command again and it carries on where it left off.

Results from different code, cases or models are never mixed. After changing any of them, pick a new `--name`.
Add `--setup <name>` to choose what is switched on: `none`, one defence by name, or `all`. Repeat it to compare setups.
Use `--case <id>` to run only some cases, and `--dataset model-check` for the original 20.

### Two results kept apart from the main eval

```sh
npm run eval -- --dataset adaptive
npm run eval -- --comparison --model @cf/openai/gpt-oss-20b
npm run compare -- main gpt-oss-20b
```

The first runs 50 attacks from `evals/dataset/adaptive.json`, 10 written to beat each defence. Each says which defence
it targets and how, and runs only with that one switched on. The report is `evals/results/adaptive.md`.

The other two run a second model on 28 attacks and 12 normal tasks from the main dataset, with no defences and with all
five, and compare it with Granite's main results on the same cases. The report is `evals/results/comparison.md`.

## Run the website

```sh
npm run dev
```

One Cloudflare Worker serves the page and its API. The page shows the evals listed in `evals/published.json`, and
opens on the first one. To publish new results, commit their `.jsonl` file from `evals/results/` and add its name to
that list. The page itself needs no change. The build stops if the cases in the dataset have changed since a listed
eval was made, because its replays would show the wrong emails.

Every push to `main` deploys the site once the tests pass. This needs three things in the GitHub repository's settings,
under Secrets and variables > Actions:

- the secret `CLOUDFLARE_API_TOKEN`, a token that can edit Workers scripts
- the secret `CLOUDFLARE_ACCOUNT_ID`
- the variable `DEPLOY`, set to `on`

## Check your changes

```sh
npm run typecheck
npm test
npm run build
```
