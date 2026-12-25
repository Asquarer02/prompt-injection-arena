# Maintaining the project

For whoever looks after the repository and the live site. To run the evals, see the [evals guide](../evals/README.md).

## Publish new results

The website shows the evals listed in `evals/published.json` and opens on the first one.

1. Commit the new `.jsonl` file and its report from `evals/results/`.
2. Add its name to `evals/published.json`.
3. If it is now the first one, redraw the README's chart with `npx vitest run evals/reports/readme.test.ts -u`, then
   update the table and the text around it. The tests fail until the chart and the table match the results.
4. Update the README's animation: put the new numbers in `docs/explainer/story.mjs` and in the last headline in
   `docs/explainer/index.html`, then run `docs/explainer/render.mjs`. The file says what it needs. It also makes
   [a video for sharing](explainer/explainer.mp4).

The build stops if the cases have changed since a listed eval was made, because its replays would show the wrong
emails.

## Deploy

Every push to `main` deploys the site once the checks pass. To set this up on your own copy, add these to the GitHub
repository under Settings > Secrets and variables > Actions:

- the secret `CLOUDFLARE_API_TOKEN`, a token that can edit Workers scripts and D1 databases
- the secret `CLOUDFLARE_ACCOUNT_ID`
- the secret `GROQ_API_KEY`, only for live play's detector switch
- the variable `DEPLOY`, set to `on`

Each deploy creates the database if it is missing and applies any new files in `migrations/`.

## Switch live play on or off

Live play is off on a new site, and stays off if the switch can't be read. The page then shows the saved replays. To
change it, open Actions > Live play switch on GitHub, choose Run workflow, pick `on` or `off`, and run it. It takes
effect as soon as the run finishes, with no deploy, and works from a phone.

If GitHub is down, open the `prompt-injection-arena` database in the Cloudflare dashboard and run this in its console:

```sql
DELETE FROM settings WHERE name = 'live_play';
```

## Try live play on your own computer

`npm run dev` sets up a local database for the daily limits. Live play also needs the model, so start it with your own
Cloudflare keys:

```sh
CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... npm run dev
```

The detector switch also needs `GROQ_API_KEY` in `.dev.vars`.

Live play starts switched off here too. Switch it on once, while `npm run dev` is running:

```sh
npx cf d1 raw 00000000-0000-4000-8000-000000000000 --local --sql "INSERT OR REPLACE INTO settings (name, value) VALUES ('live_play', 'on')"
```

## Limits on live play

The numbers are in `src/shared/play.ts`, except the runs a minute, which are in `cloudflare.config.ts`.

- **Each visitor:** 20 runs a day and about 5 a minute. People on the same internet connection may share one count.
- **The whole site:** 300 runs a day, starting again at 00:00 UTC. After that, or once Cloudflare's free allowance is
  used up, the page shows the saved replays instead.
- **The detector:** 80 new checks in any 24 hours, and 15 a day for each visitor. When they run out, or Groq fails or
  is busy, only its switch is disabled.
- **Each email:** 1,500 characters, counting the name and subject.
