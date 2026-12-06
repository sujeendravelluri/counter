# Counter

A small stationery shop with an **intent-based interface**. Type what you want ("add 2 field notebooks and apply WELCOME10", "why did my payment fail?", "show failed payments from yesterday") and Counter turns it into a plan, shows you the steps, checks your permissions, runs them against the real shop, verifies the result and writes it to a tamper-evident audit trail.

Built for SpectoV National Hackathon, Track 2 (Web Development), problem **SNH-WD-05, WebIntentOS**.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run demo        # seeds demo data and starts on http://localhost:3000
```

Demo accounts (password `counter-demo-2026`):

| Email | Role | Try |
| --- | --- | --- |
| `maya@counter.test` | customer | "Why did my last payment fail?", "Retry the payment on my last order with UPI" |
| `agent@counter.test` | support agent | "Show failed payments from yesterday", "Investigate today's failed transactions" |
| `admin@counter.test` | admin | "Set the Brass Pen price to 1199", "Prepare a revenue report for last month" |

Without `--demo` the app starts empty. Create the first admin with `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the environment (see `.env.example`).

```bash
npm test            # 80 tests, includes the 14 "vibecoded" checks
npm run scan:secrets
npm run seed -- --reset
```

## What the intent engine does

Every request goes through the same pipeline, in `server/intent/`:

1. **guard** refuses prompt-injection phrasing and logs it.
2. **grammar** matches the text to one intent from a fixed list and pulls out entities (order numbers, products, quantities, coupon codes, price ceilings, time ranges in IST).
3. **planner** resolves those entities against real data and stops to ask when something is ambiguous ("Which order?") or invalid.
4. **actions** are typed, allow-listed steps. Each declares the permission it needs, a zod schema for its arguments, a `verify()` that reads the result back from the database, and a `recover()` for known failures.
5. **engine** stores the plan (single use, 5 minute expiry), re-checks permissions when it runs, asks for confirmation before anything that changes data or money, retries a gateway timeout once, and records every step in the audit log.

The planner is deterministic. There is no LLM call, so it cannot be talked into doing something outside the action list, and it works offline. An LLM could be added as a second parser in front of `grammar.js`; its output would still have to pass the same schemas and permission checks.

## Project layout

```
server/        Express 5 API, SQLite (better-sqlite3), services, intent engine
public/        Single page app in plain ES modules, no build step, no inline scripts
test/          node:test suites, including test/vibecheck.test.js
scripts/       seed.js, scan-secrets.js
```

The payment provider is a sandbox. Payments only become "paid" through an HMAC-signed webhook, the same path a real gateway would use.

## Configuration

See `.env.example`. In production the server refuses to boot without `PAYMENT_WEBHOOK_SECRET` (32+ characters). Secrets are read from the environment only and nothing secret is sent to the browser.

```bash
docker build -t counter .
docker run -p 3000:3000 -e PAYMENT_WEBHOOK_SECRET=$(openssl rand -hex 32) -v counter-data:/data counter
```

Security notes and a map of each of the 14 checks to the code and test that covers it are in [SECURITY.md](SECURITY.md).

## Licence

MIT. Fonts (IBM Plex, Newsreader) are SIL OFL; their licences are in `public/fonts`.
