# Pick the Breakthrough

A fantasy stock game. Paper money only: every player starts with fantasy EUR 10,000. No real money is used, won or lost. Not financial advice.

Live mode runs on Netlify (static front end plus Netlify Functions and Blobs). Without the backend the site falls back to clearly labelled demo data.

## Deploy
1. Netlify: Add new site, Import from GitHub, pick this repo. Build command: none. Publish directory: `.` (already in `netlify.toml`).
2. Site settings, Environment variables. Add the three you need:
   - `RESEND_API_KEY` from resend.com
   - `ALERT_EMAIL_TO` the address that receives IPO alerts (with Resend's default sender this must be your own Resend account email)
   - `OWNER_TOKEN` any long random string you choose
   - optional `ALERT_FROM`, once you have verified a domain in Resend
3. Redeploy. Open `#/admin`, paste the same `OWNER_TOKEN`, press "Send my Watching list to the server now".
4. Edit `js/config.js` and replace the `[OWNER NAME]`, `[CRO NUMBER]`, `[REGISTERED ADDRESS]`, `[CONTACT EMAIL]` placeholders. The legal pages are drafts and need review.
5. Update the canonical and Open Graph URLs in `index.html` to your Netlify address.

## What runs where
- `/api/quotes`, `/api/history`, `/api/search`: Yahoo Finance unofficial endpoints. Fine for a hobby project, but unofficial, delayed and can break.
- Stooq is the no-key backup for prices when Yahoo has nothing (US, UK, Germany, Japan, Hong Kong symbols only).
- `/api/news`: Google News RSS, with GDELT as backup for companies Google finds nothing for (a few per request, GDELT is rate limited).
- `ipo-check-daily`: scheduled 07:00 UTC, checks Watching companies with IPO alerts on, emails "IPO news: <company>". Alerts are headline matches, always unconfirmed.
- `/api/leaderboard`: self-reported, so players can cheat.
- `/api/visit`: only after the visitor presses Accept. Country plus hashed IP, deleted after 90 days.

## Tested and untested
Tested: data build, lib logic (`node tools/test_lib.mjs`), front-end script syntax.
Not tested from the build sandbox (no outbound access): Yahoo and Google News calls, Resend email, Blobs storage. Check these first after deploying.
Demo FX rates are fixed, so non-EUR fantasy values are approximate. Some new tickers (Ivanhoe, Fervo, Capstone, Terrestrial, Centrus) need checking; the app flags name mismatches as "Needs ticker check".

## Data
`python3 tools/build_data.py` regenerates `data/data.js` from `tools/energy_watchlist.*`.
