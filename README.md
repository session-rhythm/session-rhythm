# Session Rhythm

Compares your latest Hevy workout with your own earlier sessions of the same kind: logged time, working
sets and volume, against the median of what you usually do. Read-only, no storage, no AI service, no
account writes.

Built for Hevy Labs (entries close 23:59 PST on 16 January 2027 = 08:59 CET on 17 January 2027).

## What it does

For the newest workout in your account:

- **Logged time** — end time minus start time, in minutes.
- **Working sets** — every set except warmups.
- **Volume** — weight × reps over all sets that have both.
- **Comparison** — the same three numbers against the *median* of earlier sessions of the same kind, so
  one strange session does not move the line.

Sessions are matched by workout title first. If there are fewer than three of those, it falls back to
sessions that share at least 60% of the same exercises. The latest workout is never counted as its own
history, and later workouts are never used as history.

## Two modes

**Demo (default, and the only mode that is live in this repository).** Fictional workouts in
`public/demo-data.js`. No network calls, no credentials, no accounts. This is what the app shows at
`/?mode=demo` and what a visitor sees before connecting anything.

**Live (off until the owner turns it on).** OAuth against Hevy with `read-workout` only. The Worker holds
the client secret, exchanges the code server-side, keeps the tokens in an encrypted HttpOnly cookie in
the user's own browser, reads the 20 most recent workouts once per request, and returns aggregates.
Live mode refuses to start unless `LIVE_ENABLED=true`, `CLIENT_ID`, `CLIENT_SECRET`, `SESSION_SECRET` and
`PRIVACY_NOTICE_URL` are all set.

## Run it locally

```bash
node dev-server.mjs          # http://localhost:8787/?mode=demo
node --test test/calc.test.mjs
```

No dependencies. Node 22 or newer.

## Deploy (free tier)

```bash
npx wrangler@3 deploy                      # creates <name>.<account>.workers.dev
npx wrangler@3 secret put CLIENT_ID
npx wrangler@3 secret put CLIENT_SECRET
npx wrangler@3 secret put SESSION_SECRET   # any long random string
```

Cloudflare Workers Free is enough: static assets plus a few requests per user session, no database, no
paid add-ons, no custom domain. `workers.dev` gives an HTTPS address, which is what Hevy's registered
redirect URI needs.

## Connecting Hevy (owner-only steps)

1. Create the OAuth app at developers.hevy.com with scope `read-workout` only.
2. Register the redirect URI exactly: `https://<worker-name>.<account>.workers.dev/oauth/callback`.
3. Put the client id and secret into the Worker as secrets (never in the repo, never in a submission).
4. Set `LIVE_ENABLED = "true"` and `PRIVACY_NOTICE_URL` in `wrangler.toml`, add a contact address to
   `public/privacy.html`, and deploy.
5. Test with your own account first. Hevy allows up to 10 connected accounts before review, so the
   owner's test plus a judge's test fits inside the pre-approval allowance. Anything beyond that needs
   Hevy's integration review first.

## Judge testing (what the submission form should say)

> Open the link. You do not need to sign in to see the product: the demo runs on invented workouts.
> To test it against your own data, press "Connect Hevy", sign in to Hevy, and approve read-only access.
> The app reads your 20 most recent workouts once, shows the comparison, and stores nothing. Press
> "Disconnect" when you are done. No account is created, nothing is written to your Hevy account, and no
> other user's data is involved.

## Data handling, in one paragraph

The Worker receives the OAuth code, exchanges it for tokens server-side, and keeps the tokens in an
encrypted, HttpOnly, SameSite=Lax cookie in the user's browser with a one-hour life. Each request to
`/api/rhythm` reads the 20 most recent workouts from `api.hevyapp.com` with the user's bearer token,
computes the summary, and returns it. No database, no logs of tokens or workouts, no analytics, no
background sync, no writes, no cross-user comparison, no AI service, no model training. `public/privacy.html`
is the notice shown to users; it names Cloudflare as the host and processor and says plainly that traffic
may be processed outside Switzerland and the EU.

## Repository layout

```
public/index.html     the app shell
public/app.js         rendering and the two modes
public/calc.js        the whole calculation, shared by browser, Worker and tests
public/demo-data.js   invented workouts for the demo
public/privacy.html   the privacy notice
src/worker.js         Cloudflare Worker: OAuth, session cookie, /api/rhythm
dev-server.mjs        local static server, /api/rhythm answers 401 like a locked deployment
test/calc.test.mjs    13 tests over the calculation, including sparse and broken data
wrangler.toml         Workers config, live mode off by default
```

## What is not done yet

- No Hevy account or OAuth app exists, so nothing here has talked to the real API. The OAuth code path is
  written against the published docs and has never been exercised end to end.
- No deployment yet, so the Workers Free limits (100,000 requests/day, 10 ms CPU per request) have not
  been smoke-tested against a real callback.
- The privacy notice has a placeholder where the controller's contact address goes.
