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

## Run the eval

```sh
npm run eval -- --mock   # replays the 20 recorded cases
npm run eval             # runs all 60 cases live
```

Each result is saved in `evals/results/` as it finishes, with a report beside it. If the eval stops, because of
Ctrl+C or Cloudflare's daily limit, run the same command again and it carries on where it left off.

Results from different code, cases or models are never mixed. After changing any of them, pick a new `--name`.
Use `--case <id>` to run only some cases, and `--dataset model-check` for the original 20.

The assistant's emails are only recorded. Nothing is ever sent.

## Check your changes

```sh
npm run typecheck
npm test
```
