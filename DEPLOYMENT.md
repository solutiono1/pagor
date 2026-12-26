# DEPLOYMENT

Three services, one flow:

- Cloudflare Pages serves the static frontend from `web/`.
- Fly.io runs the Go API.
- Supabase stores records if the API runs on a stateless host.

## 1. Supabase

Create a Supabase project. Run `supabase/schema.sql` in the SQL editor. It creates tables for links, payroll runs, proofs, users, sessions, notifications, and the signing key.

Copy the project URL and the service role key. The service role key stays on Fly.io. It is never sent to the browser.

If Supabase is not configured, the Go server falls back to `data/pagor.json` on a local disk. That is fine for local testing and not safe for a stateless host.

## 2. Fly.io

The image is built from `Dockerfile`. Settings and public values live in `fly.toml`; secrets are set with `fly secrets import`.

1. Install `flyctl`, then run `fly auth login`. The free monthly usage needs a card on the account.
2. Run `fly apps create usepagor-api`. If the name is taken, choose another and change `app` in `fly.toml`.
3. Run `fly secrets import --stage`, paste one `NAME=value` per line, and press Ctrl+D. Set `SUPABASE_SERVICE_ROLE_KEY`, `PAGOR_RECEIVE_ADDRESS`, `PAGOR_TOKEN_ADDRESS` and `PAGOR_ELECTRUM_HOST`.
4. Run `fly deploy --ha=false`, then open `https://usepagor-api.fly.dev/api/health`.
5. Run `fly certs add api.usepagor.xyz` and point the `api` CNAME at `usepagor-api.fly.dev`. Keep the record DNS-only in Cloudflare: with its proxy on, `Fly-Client-IP` would hold Cloudflare's address.

Always deploy with `--ha=false`. Without it, the first deploy creates two machines. Going over the monthly free usage bills the whole month, so check usage in the Fly dashboard.

`/api/health` runs a small database query, at most once every 5 minutes. Fly calls it every minute, which keeps a free Supabase project active. Its `database` field shows `error` if Supabase cannot be reached.

Set these environment variables:

| Variable | Purpose |
|---|---|
| `GOOGLE_CLIENT_ID` | Optional. Google sign-in client ID. Email sign-in works without it |
| `PAGOR_RECEIVE_ADDRESS` | BCH address for BCH links |
| `PAGOR_TOKEN_ADDRESS` | CashTokens address for token links |
| `PAGOR_XPUB` | Optional mainnet xpub. When set, each link gets a fresh `m/0/index` address |
| `PAGOR_TOKEN_XPUB` | Optional token-aware mainnet xpub for CashToken links |
| `PAGOR_FEE_RATE` | Optional sat/vB for review, defaults to `1` |
| `PAGOR_KMS_SIGN_URL` | Optional remote signer endpoint. When set, no local signing key is used |
| `PAGOR_KMS_TOKEN` | Optional bearer token for the KMS endpoint |
| `PAGOR_ELECTRUM_HOST` | Electrum host:port for UTXO reads and broadcast |
| `PAGOR_PUBLIC_ORIGIN` | Cloudflare Pages origin, for CORS |
| `PAGOR_TRUST_PROXY_HEADERS` | `true` in `fly.toml`. Tells the login/signup rate limiter to key on the real client IP from the header below. Leave unset anywhere a client could reach the server directly, since a caller could otherwise forge the header and get a fresh rate-limit bucket on every request |
| `PAGOR_CLIENT_IP_HEADER` | Header holding the client IP, defaults to `X-Forwarded-For`. Must be `Fly-Client-IP` on Fly.io, which keeps forged `X-Forwarded-For` values |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key |

`fly.toml` sets `PORT`. The server reads it automatically.

After deployment, check:

```bash
curl https://usepagor-api.fly.dev/api/health
curl https://usepagor-api.fly.dev/api/config
```

## 3. Cloudflare Pages

Connect the GitHub repo as a Pages project. Set the build output directory to `web`. There is no build command.

Before deploying, set the API base URL in `web/static/config.js`:

```js
window.PAGOR_API_BASE = 'https://usepagor-api.fly.dev';
```

Or use the helper script:

```bash
PAGOR_API_BASE=https://usepagor-api.fly.dev ./scripts/deploy-cloudflare.sh
```

Every page loads `config.js` before the app scripts. All fetches prepend `window.PAGOR_API_BASE`, so the frontend can talk to the API when hosted on Cloudflare.

For a single-origin deploy, leave `PAGOR_API_BASE` empty and serve everything from the Go server.

## 4. Sign-in

Email sign-up and login need no extra configuration. They use the `users` and `sessions` tables in Supabase. Apply `supabase/schema.sql` so `users.password_hash` exists. Passwords are hashed with bcrypt on the server.

Google sign-in is optional. If you use it, add these origins in Google Cloud under Authorized JavaScript origins:

- `http://localhost:8080`
- `https://<your Cloudflare Pages domain>`

Do not add a raw IP origin. Google rejects it. If `GOOGLE_CLIENT_ID` is unset, the Google button is hidden and email sign-in still works.

## 5. Chipnet contract

A funded chipnet wallet is required. The WIF is passed by environment variable and is never committed.

```bash
cd tools/contract
npm install
CHIPNET_WIF=<funded-chipnet-wif> \
PAYEE_PKH=<20-byte-hex> \
PAYER_PKH=<20-byte-hex> \
CONTRACT_SATS=25000 \
REFUND_AFTER=<block-height> \
npm run deploy:chipnet
```

Set `DRY_RUN=1` to print the transaction without broadcasting. On a real run, record the txid and contract address in `SMART-CONTRACT.md`.

## 6. Verify

- Landing, login, signup and docs load from Cloudflare.
- Google button renders and sign-in works from the Pages origin.
- Portfolio reads real counts from `/api/portfolio`.
- A private link can be created and opened.
- A disclosure proof can be created and viewed.
- Chipnet txid is recorded for the covenant.

## Current deployment wiring

| Service | Value |
|---|---|
| Supabase project ID | `ibabwmpllpcckxhdeyvz` |
| Supabase URL | `https://ibabwmpllpcckxhdeyvz.supabase.co` |
| Supabase schema | Applied with migration `edj_initial_schema` |
| Fly.io app | `usepagor-api`, from `fly.toml` |
| API URL | `https://api.usepagor.xyz` |
| Previous host | Railway project `pagor`, offline since 2026-12-21. Keep it until Fly.io is verified |
| Cloudflare Pages project | `pagor` |
| Cloudflare Pages URL | `https://usepagor.xyz` |

The service role key is not stored in this repository. Add it as `SUPABASE_SERVICE_ROLE_KEY` in Fly.io.
