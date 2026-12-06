import express from 'express';
import { AppError, notFound } from '../errors.js';
import { createLimiter, createLockout } from '../security/limiter.js';
import { passwordProblem } from '../security/passwords.js';
import { can } from '../security/authz.js';
import { clearSessionCookie, csrfGuard, limitBy, requirePermission, requireUser, setSessionCookie } from '../security/http.js';
import { parse, schemas } from '../schemas.js';
import { PAYMENT_METHODS } from '../services/gateway.js';
import { csvCell } from '../services/reports.js';
import { AVATAR_FILE, AVATAR_TYPES, MAX_AVATAR_BYTES } from '../services/uploads.js';
import { localDay } from '../util.js';

const ORDER_STATUSES = ['pending_payment', 'paid', 'shipped', 'cancelled', 'refunded'];

/** Webhook and raw-body routes are mounted before the JSON parser so their bytes stay untouched. */
export function rawRoutes({ svc, config }) {
  const router = express.Router();

  router.post('/api/webhooks/payments', express.raw({ type: 'application/json', limit: '32kb' }), (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'invalid_body', 'Send the event as application/json.');
    const result = svc.payments.handleWebhook(req.body, req.get('x-counter-signature'));
    res.json({ received: true, status: result.status });
  });

  const uploadLimit = limitBy(createLimiter(config.limits.upload), (req) => `u:${req.actor?.id ?? req.ip}`, 'Too many uploads. Try again later.');
  router.put('/api/me/avatar', requireUser, csrfGuard, uploadLimit, express.raw({ type: () => true, limit: MAX_AVATAR_BYTES }), (req, res) => {
    const url = svc.uploads.saveAvatar(req.actor, req.body);
    res.json({ avatarUrl: url });
  });

  router.get('/media/avatars/:file', (req, res) => {
    const { file } = req.params;
    if (!AVATAR_FILE.test(file)) throw notFound('Image');
    res.set({
      'Content-Type': AVATAR_TYPES[file.split('.')[1]],
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=3600',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    res.sendFile(file, { root: svc.uploads.dir, dotfiles: 'deny', acceptRanges: false }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: { code: 'not_found', message: 'Image was not found.' } });
    });
  });

  return router;
}

export function apiRoutes({ svc, config, engine }) {
  const { users, catalog, cart, orders, audit, reports } = svc;
  const router = express.Router();
  const loginLimiter = createLimiter(config.limits.login);
  const lockout = createLockout(config.accountLock);
  const signupLimiter = createLimiter(config.limits.signup);
  const couponLimiter = createLimiter(config.limits.coupon);
  const intentLimiter = createLimiter(config.limits.intent);

  const publicUser = (u) => u && { id: u.publicId, email: u.email, displayName: u.displayName, role: u.role, avatarUrl: u.avatarUrl };
  const sessionPayload = (req) => ({ user: publicUser(req.actor), csrfToken: req.csrf });
  const startSession = (res, user) => {
    const session = users.session.create(user.id);
    setSessionCookie(res, config, session);
    return { user: publicUser(user), csrfToken: session.csrf };
  };

  const timeSpan = (query) => {
    const from = Number(query.from);
    const to = Number(query.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || to - from > 366 * 86_400_000) return null;
    return { from, to };
  };

  /* ---------- session and accounts ---------- */
  router.get('/meta', (req, res) => {
    res.json({
      demoMode: config.demoMode,
      maxQty: 10,
      paymentMethods: PAYMENT_METHODS.map(({ id, label, hint }) => ({ id, label, hint })),
      categories: [...new Set(catalog.list().map((p) => p.category))],
    });
  });

  router.get('/session', (req, res) => res.json(sessionPayload(req)));

  router.post('/auth/signup', limitBy(signupLimiter, (req) => req.ip, 'Too many sign-ups from this network. Try again later.'), async (req, res) => {
    const body = parse(schemas.signup, req.body);
    const problem = passwordProblem(body.password, body.email);
    if (problem) throw new AppError(400, 'invalid_input', 'Some fields need attention.', { fields: { password: problem } });
    const user = await users.create(body);
    res.status(201).json(startSession(res, user));
  });

  router.post('/auth/login', limitBy(loginLimiter, (req) => req.ip, 'Too many sign-in attempts from this network.'), async (req, res) => {
    const body = parse(schemas.login, req.body);
    const wait = lockout.retryAfterMs(body.email);
    if (wait) throw new AppError(429, 'locked', 'Too many failed attempts. Try again in a few minutes.', { retryAfterSeconds: Math.ceil(wait / 1000) });
    const user = await users.authenticate(body.email, body.password);
    if (!user) {
      lockout.fail(body.email);
      audit.record({ action: 'auth.login_failed', outcome: 'failed', subject: body.email, detail: { ip: req.ip } });
      throw new AppError(401, 'invalid_credentials', 'Email or password is incorrect.');
    }
    lockout.clear(body.email);
    audit.record({ actor: user, action: 'auth.login', subject: user.publicId });
    res.json(startSession(res, user));
  });

  router.post('/auth/logout', (req, res) => {
    users.session.destroy(req.sessionToken);
    clearSessionCookie(res, config);
    res.json({ user: null, csrfToken: null });
  });

  router.get('/me', requireUser, (req, res) => res.json({ user: publicUser(req.actor) }));
  router.patch('/me', requireUser, (req, res) => {
    const { displayName } = parse(schemas.profile, req.body);
    res.json({ user: publicUser(users.rename(req.actor, displayName)) });
  });

  /* ---------- catalog ---------- */
  router.get('/products', (req, res) => {
    const q = String(req.query.q ?? '').slice(0, 60);
    const max = Number(req.query.max);
    res.json({
      products: catalog.list({
        q,
        category: req.query.category ? String(req.query.category).slice(0, 20) : undefined,
        maxPaise: Number.isFinite(max) && max > 0 ? Math.round(max * 100) : undefined,
        sort: ['price-asc', 'price-desc'].includes(req.query.sort) ? req.query.sort : undefined,
      }),
    });
  });
  router.get('/products/:slug', (req, res) => res.json({ product: catalog.bySlug(req.params.slug) }));

  /* ---------- cart ---------- */
  router.get('/cart', requireUser, (req, res) => res.json({ cart: cart.view(req.actor) }));
  router.post('/cart/items', requireUser, (req, res) => {
    const { productId, qty } = parse(schemas.cartAdd, req.body);
    res.status(201).json({ cart: cart.add(req.actor, productId, qty) });
  });
  router.patch('/cart/items/:productId', requireUser, (req, res) => {
    const { qty } = parse(schemas.cartSet, req.body);
    res.json({ cart: cart.setQty(req.actor, Number(req.params.productId), qty) });
  });
  router.delete('/cart/items/:productId', requireUser, (req, res) => res.json({ cart: cart.remove(req.actor, Number(req.params.productId)) }));
  router.post('/cart/coupon', requireUser, limitBy(couponLimiter, (req) => `c:${req.actor.id}`, 'Too many coupon attempts. Wait a few minutes.'), (req, res) => {
    const { code } = parse(schemas.coupon, req.body);
    res.json({ cart: cart.applyCoupon(req.actor, code) });
  });
  router.delete('/cart/coupon', requireUser, (req, res) => res.json({ cart: cart.clearCoupon(req.actor) }));

  /* ---------- orders ---------- */
  router.post('/orders', requireUser, (req, res) => {
    const { idempotencyKey } = parse(schemas.checkout, req.body);
    const { order, replayed } = orders.placeFromCart(req.actor, { idempotencyKey });
    res.status(replayed ? 200 : 201).json({ order });
  });
  router.get('/orders', requireUser, (req, res) => {
    const status = ORDER_STATUSES.includes(req.query.status) ? req.query.status : undefined;
    const span = timeSpan(req.query);
    res.json({
      orders: orders.list(req.actor, {
        status,
        ...(span && { from: span.from, to: span.to }),
        paymentFailed: req.query.failed === '1',
        mine: req.query.mine === '1',
        limit: 100,
      }),
    });
  });
  router.get('/orders/:ref', requireUser, (req, res) => res.json({ order: orders.get(req.actor, req.params.ref) }));
  router.post('/orders/:ref/pay', requireUser, (req, res) => {
    const { method } = parse(schemas.pay, req.body);
    res.json(orders.pay(req.actor, req.params.ref, method));
  });
  router.post('/orders/:ref/cancel', requireUser, (req, res) => res.json({ order: orders.cancel(req.actor, req.params.ref) }));
  router.post('/orders/:ref/refund', requireUser, requirePermission('orders:refund'), (req, res) => {
    const { reason } = parse(schemas.refund, req.body);
    res.json({ order: orders.refund(req.actor, req.params.ref, reason) });
  });

  /* ---------- intent ---------- */
  const intentLimit = (req, res, next) => limitBy(intentLimiter, (r) => `i:${r.actor?.id ?? r.ip}`, 'Slow down a little.')(req, res, next);
  router.post('/intent/plan', intentLimit, (req, res) => {
    const body = parse(schemas.intentPlan, req.body);
    res.json({ plan: engine.plan(req.actor, body.text, { orderRef: body.context?.orderRef }) });
  });
  router.post('/intent/plans/:id/run', intentLimit, async (req, res) => {
    const body = parse(schemas.intentRun, req.body);
    res.json({ result: await engine.run(req.actor, req.params.id, { confirm: body.confirm === true }) });
  });
  router.get('/intent/examples', (req, res) => res.json({ examples: engine.examples(req.actor) }));

  /* ---------- staff and admin ---------- */
  router.get('/admin/overview', requirePermission('orders:read:any'), (req, res) => {
    const start = localDay(Date.now(), config.tzOffsetMinutes);
    const now = Date.now();
    const today = reports.revenue({ from: start, to: now });
    res.json({
      today: { orders: today.totals.orders, grossPaise: today.totals.grossPaise, failedAttempts: today.totals.failedAttempts },
      pending: orders.list(req.actor, { status: 'pending_payment', limit: 100 }).length,
      failures: svc.payments.failures({ from: start, to: now }),
    });
  });

  router.get('/admin/payments/failures', requirePermission('orders:read:any'), (req, res) => {
    const span = timeSpan(req.query) ?? { from: localDay(Date.now(), config.tzOffsetMinutes), to: Date.now() };
    res.json(svc.payments.failures(span));
  });

  router.patch('/admin/products/:id/price', requirePermission('catalog:price'), (req, res) => {
    const { pricePaise } = parse(schemas.setPrice, req.body);
    res.json({ product: catalog.setPrice(req.actor, Number(req.params.id), pricePaise) });
  });

  const dayParam = (value, fallback) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))) return fallback;
    const ms = Date.parse(`${value}T00:00:00+05:30`);
    return Number.isNaN(ms) ? fallback : ms;
  };
  const reportRange = (req) => {
    const today = localDay(Date.now(), config.tzOffsetMinutes);
    const from = dayParam(req.query.from, today - 29 * 86_400_000);
    const to = Math.min(dayParam(req.query.to, today) + 86_400_000 - 1, Date.now());
    if (to < from || to - from > 366 * 86_400_000) throw new AppError(400, 'invalid_range', 'Choose a range of up to 366 days.');
    return { from, to };
  };
  router.get('/reports/revenue', requirePermission('reports:read'), (req, res) => res.json(reports.revenue(reportRange(req))));
  router.get('/reports/revenue.csv', requirePermission('reports:read'), (req, res) => {
    const r = reports.revenue(reportRange(req));
    const lines = [['date', 'orders', 'gross_inr'].map(csvCell).join(',')];
    for (const d of r.daily) lines.push([d.date, d.orders, (d.grossPaise / 100).toFixed(2)].map(csvCell).join(','));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="revenue.csv"' }).send(lines.join('\n'));
  });

  router.get('/audit', requireUser, (req, res) => {
    const beforeId = Number(req.query.before) || null;
    res.json({ entries: audit.list(req.actor, { limit: Math.min(Number(req.query.limit) || 50, 200), beforeId }), scope: can(req.actor, 'audit:read:any') ? 'all' : 'mine' });
  });
  router.get('/audit/verify', requirePermission('audit:verify'), (req, res) => res.json(audit.verify()));

  router.use((req, res) => res.status(404).json({ error: { code: 'not_found', message: 'No such endpoint.' } }));
  return router;
}
