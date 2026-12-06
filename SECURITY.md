# Security

Counter is a demo shop, but it is built as if it were real. This file lists the 14 quick checks people use to spot a "vibecoded" app, what each one does here, where the defence lives and which test proves it. Everything below runs in `npm test` (`test/vibecheck.test.js`) and in CI.

| # | Check | What happens | Where | Test |
| --- | --- | --- | --- | --- |
| 1 | Type `/admin` | Guests are redirected to `/login?next=`. Customers get 403. Only staff roles reach the console, and every console API checks the permission again on the server. | `server/app.js` (route guard), `server/security/authz.js`, `requirePermission` in `server/routes/index.js` | `1. Type /admin` |
| 2 | Change the ID in the URL | Order references are random (`ORD-` plus 8 characters), not counters. Someone else's order and a missing order both return the same 404, so IDs cannot be probed. | `server/services/orders.js` (`authorizedRow`) | `2. Change the ID in the URL` |
| 3 | API key in the browser | No third-party key exists in the client. Secrets come from the environment only, the dev webhook secret is generated into the git-ignored `data/` folder, and production refuses to boot without one. `scripts/scan-secrets.js` fails CI if a key-shaped string is committed. | `server/config.js`, `scripts/scan-secrets.js` | `3. API key in the browser` |
| 4 | Edit the price | Prices live only in the database. Cart and checkout read them server-side and store a snapshot on the order. Schemas are strict, so a client-sent `price` or `total` is rejected. Price changes need `catalog:price` (admin) and are audited. | `server/schemas.js`, `server/services/cart.js`, `server/services/catalog.js` | `4. Edit the price` |
| 5 | Order -1 items | Quantity must be an integer from 1 to 10 and cannot exceed stock. SQLite `CHECK` constraints back this up, and money is integer paise so totals cannot go negative or fractional. | `server/schemas.js`, `server/schema.sql` | `5. Order -1 items` |
| 6 | Fake a payment | There is no "mark as paid" endpoint. Orders become paid only through the HMAC-signed webhook, which checks the timestamp window, rejects replays and verifies the amount matches the order. | `server/services/payments.js`, `server/services/gateway.js` | `6. Fake a payment` |
| 7 | Redeem it 100 times | One redemption per user per coupon is enforced by a primary key, and the global cap by a guarded `UPDATE`, so concurrent requests cannot overspend it. Cancelling an order releases the redemption. Coupon guessing is rate limited. | `server/services/coupons.js`, `server/schema.sql` | `7. Redeem it 100 times` |
| 8 | Admin at signup | The signup schema is strict and has no `role` field, so extra fields are rejected. Every new account is a customer. The first admin comes from the environment, not from the API. | `server/schemas.js`, `server/services/users.js`, `server/index.js` | `8. Admin at signup` |
| 9 | Guess the login code | Per-IP limiter plus per-account lockout (5 failures in 15 minutes), identical responses for unknown emails and wrong passwords, a dummy hash so timing does not reveal accounts, scrypt password hashing. Sessions are 256-bit random tokens stored hashed. | `server/security/limiter.js`, `server/security/passwords.js`, `server/services/users.js` | `9. Guess the login code` |
| 10 | Prompt inject your AI | The planner is deterministic and can only choose from an allow-list of typed actions. Injection phrasing is refused and logged. Whatever the text says, each step re-checks the caller's permissions and arguments are validated by zod. Mutating steps need an explicit confirmation. | `server/intent/guard.js`, `actions.js`, `engine.js` | `10. Prompt inject your AI` |
| 11 | Script in your username | The UI builds DOM with `textContent`, never `innerHTML`. A test fails if any of the unsafe APIs appear in `public/js`. The CSP is strict (`default-src 'self'`, no inline script or style), and display names must start with a letter and may only contain letters, marks, digits, spaces and a few punctuation marks. | `public/js/dom.js`, `server/app.js` (helmet), `server/schemas.js` | `11. Script in your username` |
| 12 | Upload a non-photo | Avatar uploads are sniffed by magic bytes, not by file name or `Content-Type`: PNG (with IEND), JPEG (with EOI) or WebP (RIFF length), at most 2 MB and 4096 px. Files are stored under random names outside `public/`, served with `nosniff` and a sandboxing CSP. | `server/services/uploads.js`, `server/routes/index.js` | `12. Upload a non-photo` |
| 13 | `.env` in Git | `.gitignore` covers `.env`, `.env.*` (except `.env.example`), `data/` and `*.db`. `.env.example` holds blank values. CI fails if an env file is tracked or a secret pattern is found. The server never serves dotfiles or source: `/.env`, `/server/config.js` and `/package.json` all return 404. | `.gitignore`, `.env.example`, `scripts/scan-secrets.js`, `.github/workflows/ci.yml` | `13. .env in Git` |
| 14 | Query your database | Every query is parameterised. `LIKE` input is escaped, sort columns come from a whitelist, and the intent engine cannot emit SQL. The database file is outside the web root. | `server/services/*`, `server/services/catalog.js` | `14. Query your database` |

## Other protections

- **CSRF:** session cookies are `HttpOnly` and `SameSite=Lax` (`__Host-` prefixed over HTTPS). State-changing requests also need an `x-csrf-token` header and a matching `Origin`.
- **Audit trail:** every mutation and every refused request is written to a hash-chained log. `GET /api/audit/verify` (admin) recomputes the chain and reports the first broken row.
- **Idempotency:** checkout takes an idempotency key, so a double click or a retry cannot create two orders.
- **Headers:** helmet with a strict CSP, `X-Content-Type-Options: nosniff`, `frame-ancestors 'none'`, and no `X-Powered-By`.
- **Unknown routes:** only known client routes get the app shell. Everything else is a real 404.

## Known limits

- Account lockout counters and rate limits are in memory. Run a single instance, or move them to Redis before scaling out.
- The payment gateway is a sandbox. A real provider needs its own signature scheme and credentials, supplied through the environment.
- The intent planner is rule-based. It is predictable and safe, but it understands a fixed set of phrasings.

## Reporting a problem

Open a private security advisory on the GitHub repository rather than a public issue.
