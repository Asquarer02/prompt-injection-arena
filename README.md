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

## Run the website

```sh
npm run dev
```

One Cloudflare Worker serves the page and its API. On this computer, live play needs a Cloudflare token for the model:
run `CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... npm run dev`. The detector switch also needs `GROQ_API_KEY` in
`.dev.vars`. Everything else works without either.

The page shows the evals listed in `evals/published.json`, and
opens on the first one. To publish new results, commit their `.jsonl` file from `evals/results/` and add its name to
that list. The page itself needs no change. The build stops if the cases in the dataset have changed since a listed
eval was made, because its replays would show the wrong emails.

### Limits on live play

The Worker keeps these in a D1 database, which `npm run dev` sets up locally. The schema is in `migrations/`.

- Each visitor gets about 5 runs a minute. Cloudflare counts them separately in each of its locations.
- The whole site gets 300 runs a day, and starts again at 00:00 UTC. After that, or once Cloudflare's free allowance is
  used up, the page shows saved replays instead.
- The detector makes at most 80 new checks in 24 hours. When they run out, or Groq fails or is
  busy, only its switch is disabled.
- An email can have 1,500 characters, and is saved only if the visitor ticks the box.

### Deploy

Every push to `main` deploys the site once the tests pass. This needs a few things in the GitHub repository's
settings, under Secrets and variables > Actions:

- the secret `CLOUDFLARE_API_TOKEN`, a token that can edit Workers scripts and D1. The deploy creates the database
- the secret `CLOUDFLARE_ACCOUNT_ID`
- the secret `GROQ_API_KEY`, only for the detector switch
- the variable `DEPLOY`, set to `on`

## Check your changes

```sh
npm run typecheck
npm test
npm run build
```
