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

The assistant's emails are only recorded. Nothing is ever sent.

## Check your changes

```sh
npm run typecheck
npm test
```
