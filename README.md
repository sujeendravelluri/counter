# Counter

**Say what you need. Counter does the clicking.**

Counter is a stationery shop with an intent-based interface. Type a goal in plain words, see the exact steps it will take, and watch it run against the real shop with your permissions checked at every step. Every change is verified and written to a tamper-evident audit trail.

**Live demo: https://counter-a7as.onrender.com**

> The demo runs on a free plan, so the first load after a quiet spell can take up to a minute while it wakes up.

Built for SpectoV National Hackathon, Track 2 (Web Development), problem **SNH-WD-05, WebIntentOS**.

## Try it

Sign in with any demo account. The password for all of them is `counter-demo-2026`.

| Account | Role | Things to type into the ask bar |
| --- | --- | --- |
| `maya@counter.test` | Customer | `Show notebooks under 500` · `Why did my last payment fail?` · `Retry the payment on my last order with UPI` |
| `agent@counter.test` | Support agent | `Show failed payments from yesterday` · `Investigate today's failed transactions` |
| `admin@counter.test` | Admin | `Set the Brass Pen price to 1199` · `Prepare a revenue report for last month` |

Press **Ctrl K** (or **Cmd K**) to jump to the ask bar. Anything that changes data or money asks you to confirm first.

## How a request is handled

1. **Read.** A deterministic grammar picks one intent from a fixed list and pulls out order numbers, products, quantities, coupons, price limits and time ranges (in IST). Prompt-injection phrasing is refused and logged.
2. **Check.** Each step declares the permission it needs. Your role is checked when the plan is made and again when it runs.
3. **Plan.** You see the steps, with the permission each one needs. If something is ambiguous (which order?) Counter asks instead of guessing.
4. **Run.** Steps run against the real database. A bank timeout is retried once. Known failures offer a way to recover.
5. **Verify.** After each step the result is read back from the database. The outcome goes into a hash-chained audit log that an admin can verify.

There is no LLM in the loop. The planner can only choose from an allow-list of typed actions, so it cannot be talked into doing something else, and it works offline. An LLM could be added as a second parser in front of `grammar.js`; its output would still have to pass the same schemas and permission checks.

## Security

The app is built to survive the usual "is this vibecoded?" checks, and each one has an automated test (`test/vibecheck.test.js`).

| Check | What happens |
| --- | --- |
| Type `/admin` | Guests are sent to sign in. Customers get 403. |
| Change the ID in the URL | Order references are random, and someone else's order looks the same as a missing one. |
| API key in the browser | No secrets reach the client. Config comes from the environment only. |
| Edit the price | Prices come from the database. Client-sent prices and totals are rejected. |
| Order -1 items | Quantity is validated 1 to 10 and backed by database constraints. |
| Fake a payment | Orders are paid only through a signed, replay-protected webhook. |
| Redeem it 100 times | One use per user, with an atomic global cap. |
| Admin at signup | The signup schema has no role field. Every new account is a customer. |
| Guess the login code | Rate limits, account lockout, uniform errors, scrypt hashing. |
| Prompt inject your AI | Deterministic planner, allow-listed actions, re-checked permissions. |
| Script in your username | DOM is built with text nodes only, plus a strict CSP and name validation. |
| Upload a non-photo | Avatars are checked by file signature and size, stored under random names. |
| `.env` in Git | Ignored by git, blank `.env.example`, and a CI secret scan. |
| Query your database | Every query is parameterised, with whitelisted sort columns. |

Full details, with the file and test for each check, are in [SECURITY.md](SECURITY.md).

## Admin console

Staff get an overview, orders, payments, revenue reports (with chart and CSV export), pricing (admin only) and the audit trail.

## Run it locally

You need Node 22 or newer.

```bash
npm install
npm run demo        # http://localhost:3000, with demo data
```

| Command | What it does |
| --- | --- |
| `npm start` | Start with an empty database |
| `npm run demo` | Start with demo accounts and sample orders |
| `npm test` | Run all 80 tests |
| `npm run scan:secrets` | Look for committed secrets |
| `npm run seed -- --reset` | Rebuild the demo database from scratch |

To create the first admin without demo mode, set `ADMIN_EMAIL` and `ADMIN_PASSWORD`. See `.env.example`.

## Deploy

The repo includes a `render.yaml`. In Render choose **New, Blueprint**, pick this repo and apply. A `Dockerfile` is included for other hosts:

```bash
docker build -t counter .
docker run -p 3000:3000 -e PAYMENT_WEBHOOK_SECRET=$(openssl rand -hex 32) -v counter-data:/data counter
```

In production the server refuses to start without `PAYMENT_WEBHOOK_SECRET` (32 or more characters). The free Render plan has no persistent disk, so the database is recreated with demo data on each restart. For a real shop, remove `DEMO_MODE` and attach a disk through `DATA_DIR`.

## Project layout

```
server/    Express 5 API, SQLite, services, intent engine (server/intent)
public/    Single page app in plain ES modules, no build step
test/      node:test suites
scripts/   seed and secret-scan scripts
```

**Stack:** Node 22, Express 5, better-sqlite3, zod, helmet, vanilla JavaScript, self-hosted IBM Plex and Newsreader fonts.

## Known limits

- The payment provider is a sandbox. A real gateway needs its own credentials and signature scheme.
- Rate limits and lockouts are kept in memory, so run a single instance or move them to Redis.
- The planner understands a fixed set of phrasings. That is a deliberate trade for predictability and safety.

## Licence

MIT. Fonts (IBM Plex, Newsreader) are SIL OFL; their licences are in `public/fonts`.
