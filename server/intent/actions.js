import { z } from 'zod';
import { StepFailure } from '../errors.js';
import { ORDER_REF_PATTERN, formatINR, localDateKey } from '../util.js';
import { PAYMENT_METHODS, PAYMENT_METHOD_IDS, methodLabel } from '../services/gateway.js';
import { diagnosePayment } from '../services/diagnosis.js';
import { isStaff } from '../security/authz.js';

const orderRef = z.string().regex(ORDER_REF_PATTERN);
const stamp = z.number().int().nonnegative();
const OTHER_METHODS = ['pm_test_visa', 'pm_test_upi'];

/**
 * The only things the intent engine can do. Each action names the permission it needs, validates its own
 * arguments, and (when it changes state) says how to check afterwards that the change really happened.
 * Anything not listed here cannot be reached from the intent box, whatever the text says.
 */
export function createActions(svc) {
  const { catalog, cart, orders, payments, reports, config } = svc;
  const retryHints = (ref, exclude) =>
    PAYMENT_METHODS.filter((m) => OTHER_METHODS.includes(m.id) && m.id !== exclude).map((m) => ({
      label: `Retry with ${m.label}`,
      utterance: `retry payment for ${ref} with ${m.id === 'pm_test_upi' ? 'UPI' : 'Visa'}`,
    }));

  return {
    'catalog.search': {
      verb: 'READ', perms: ['catalog:read'], mutates: false, confirm: false,
      schema: z.strictObject({ q: z.string().max(60).optional(), category: z.string().max(20).optional(), maxPaise: z.number().int().positive().optional(), sort: z.enum(['price-asc', 'price-desc']).optional() }),
      run(actor, a) {
        const found = catalog.list(a);
        const qs = new URLSearchParams({ ...(a.q && { q: a.q }), ...(a.category && { category: a.category }), ...(a.maxPaise && { max: String(a.maxPaise / 100) }), ...(a.sort && { sort: a.sort }) });
        return { note: `${found.length} matching item${found.length === 1 ? '' : 's'}`, summary: `Showing ${found.length} matching item${found.length === 1 ? '' : 's'}.`, effects: [{ type: 'navigate', to: `/shop${qs.size ? `?${qs}` : ''}` }] };
      },
    },

    'catalog.compare': {
      verb: 'READ', perms: ['catalog:read'], mutates: false, confirm: false,
      schema: z.strictObject({ productIds: z.array(z.number().int().positive()).min(2).max(4) }),
      run(actor, a) {
        const items = a.productIds.map((id) => catalog.byId(id));
        return { note: items.map((i) => i.name).join(' vs '), summary: `Comparing ${items.map((i) => i.name).join(', ')}.`, effects: [{ type: 'navigate', to: `/compare?p=${items.map((i) => i.slug).join(',')}` }] };
      },
    },

    'cart.view': {
      verb: 'READ', perms: ['cart:write'], mutates: false, confirm: false,
      schema: z.strictObject({}),
      run(actor) {
        const c = cart.view(actor);
        return { note: `${c.count} item${c.count === 1 ? '' : 's'}, ${formatINR(c.totalPaise)}`, summary: c.count ? `Your cart holds ${c.count} item${c.count === 1 ? '' : 's'}.` : 'Your cart is empty.', effects: [{ type: 'navigate', to: '/cart' }] };
      },
    },

    'cart.review': {
      verb: 'READ', perms: ['cart:write'], mutates: false, confirm: false,
      schema: z.strictObject({}),
      run(actor) {
        const c = cart.view(actor);
        if (!c.items.length) throw new StepFailure('cart_empty', 'Your cart is empty, so there is nothing to check out.');
        if (c.coupon && !c.coupon.valid) throw new StepFailure('coupon_invalid', c.coupon.message);
        return { note: `${c.count} item${c.count === 1 ? '' : 's'}, ${formatINR(c.totalPaise)} after discounts` };
      },
    },

    'cart.add': {
      verb: 'WRITE', perms: ['cart:write'], mutates: true, confirm: false,
      schema: z.strictObject({ productId: z.number().int().positive(), qty: z.number().int().min(1).max(10) }),
      run(actor, a) {
        const c = cart.add(actor, a.productId, a.qty);
        return { note: `Cart now ${c.count} item${c.count === 1 ? '' : 's'}`, summary: `Added to your cart. It now holds ${c.count} item${c.count === 1 ? '' : 's'}.`, effects: [{ type: 'navigate', to: '/cart' }] };
      },
      verify(actor, a) {
        const line = cart.view(actor).items.find((i) => i.productId === a.productId);
        return { ok: Boolean(line) && line.qty >= a.qty, check: 'cart contains the item' };
      },
    },

    'cart.remove': {
      verb: 'WRITE', perms: ['cart:write'], mutates: true, confirm: false,
      schema: z.strictObject({ productId: z.number().int().positive() }),
      run(actor, a) {
        const c = cart.remove(actor, a.productId);
        return { note: `Cart now ${c.count} item${c.count === 1 ? '' : 's'}`, summary: 'Removed from your cart.', effects: [{ type: 'navigate', to: '/cart' }] };
      },
      verify(actor, a) {
        return { ok: !cart.view(actor).items.some((i) => i.productId === a.productId), check: 'item is no longer in the cart' };
      },
    },

    'cart.applyCoupon': {
      verb: 'WRITE', perms: ['cart:write'], mutates: true, confirm: false,
      schema: z.strictObject({ code: z.string().min(3).max(24).regex(/^[A-Za-z0-9_-]+$/) }),
      run(actor, a) {
        const c = cart.applyCoupon(actor, a.code);
        return { note: `${c.coupon.code} saves ${formatINR(c.discountPaise)}`, summary: `${c.coupon.code} applied. You save ${formatINR(c.discountPaise)}.`, effects: [{ type: 'navigate', to: '/cart' }] };
      },
      verify(actor, a) {
        const { coupon } = cart.view(actor);
        return { ok: coupon?.code === a.code.toUpperCase() && coupon.valid, check: 'cart carries a valid coupon' };
      },
    },

    'order.create': {
      verb: 'WRITE', perms: ['orders:create'], mutates: true, confirm: true,
      schema: z.strictObject({ idempotencyKey: z.string().min(8).max(64) }),
      run(actor, a) {
        const { order } = orders.placeFromCart(actor, { idempotencyKey: a.idempotencyKey });
        return { note: `${order.id}, ${formatINR(order.totalPaise)} due`, summary: `Order ${order.id} placed.`, vars: { orderRef: order.id }, effects: [{ type: 'navigate', to: `/orders/${order.id}` }] };
      },
      verify(actor, a, out) {
        const order = orders.get(actor, out.vars.orderRef);
        return { ok: order.status === 'pending_payment' && cart.view(actor).items.length === 0, check: 'order is open and the cart is empty' };
      },
    },

    'order.get': {
      verb: 'READ', perms: ['orders:read:own', 'orders:read:any'], mutates: false, confirm: false,
      schema: z.strictObject({ orderRef }),
      run(actor, a) {
        const o = orders.get(actor, a.orderRef);
        return { note: `${o.id}, ${o.statusLabel}, ${formatINR(o.totalPaise)}`, summary: `${o.id} is ${o.statusLabel}.`, vars: { orderRef: o.id }, effects: [{ type: 'navigate', to: `/orders/${o.id}` }] };
      },
    },

    'orders.list': {
      verb: 'READ', perms: ['orders:read:own', 'orders:read:any'], mutates: false, confirm: false,
      schema: z.strictObject({ status: z.enum(['pending_payment', 'paid', 'shipped', 'cancelled', 'refunded']).optional(), paymentFailed: z.boolean().optional(), from: stamp.optional(), to: stamp.optional(), rangeKey: z.string().max(20).optional() }),
      run(actor, a) {
        const rows = orders.list(actor, a);
        const qs = new URLSearchParams({ ...(a.status && { status: a.status }), ...(a.paymentFailed && { failed: '1' }), ...(a.rangeKey && { range: a.rangeKey, from: String(a.from), to: String(a.to) }) });
        const to = isStaff(actor) ? `/admin?view=orders${qs.size ? `&${qs}` : ''}` : `/orders${qs.size ? `?${qs}` : ''}`;
        return { note: `${rows.length} order${rows.length === 1 ? '' : 's'}`, summary: `Found ${rows.length} order${rows.length === 1 ? '' : 's'}.`, effects: [{ type: 'navigate', to }] };
      },
    },

    'payment.diagnose': {
      verb: 'ANALYSE', perms: ['orders:read:own', 'orders:read:any'], mutates: false, confirm: false,
      schema: z.strictObject({ orderRef }),
      run(actor, a) {
        const d = diagnosePayment(orders.get(actor, a.orderRef));
        return { note: d.headline, summary: `${d.headline} ${d.cause}`, report: { kind: 'diagnosis', ...d }, effects: [{ type: 'navigate', to: `/orders/${a.orderRef}` }] };
      },
    },

    'payments.failures': {
      verb: 'ANALYSE', perms: ['orders:read:own', 'orders:read:any'], mutates: false, confirm: false,
      schema: z.strictObject({ from: stamp, to: stamp, rangeKey: z.string().max(20), label: z.string().max(40) }),
      run(actor, a) {
        const f = payments.failures({ from: a.from, to: a.to, userId: isStaff(actor) ? null : actor.id });
        const top = f.byCode[0];
        const to = isStaff(actor) ? `/admin?view=payments&range=${a.rangeKey}&from=${a.from}&to=${a.to}` : `/orders?failed=1&from=${a.from}&to=${a.to}`;
        return {
          note: `${f.total} failed attempt${f.total === 1 ? '' : 's'} ${a.label}`,
          summary: f.total ? `${f.total} failed attempt${f.total === 1 ? '' : 's'} ${a.label}. Most common cause: ${top.code} (${top.count}).` : `No failed payments ${a.label}.`,
          report: { kind: 'failures', label: a.label, ...f },
          effects: [{ type: 'navigate', to }],
        };
      },
    },

    'payment.pay': {
      verb: 'WRITE', perms: ['orders:pay:own'], mutates: true, confirm: true,
      schema: z.strictObject({ orderRef, method: z.enum(PAYMENT_METHOD_IDS) }),
      run(actor, a) {
        const { order, attempt } = orders.pay(actor, a.orderRef, a.method);
        if (attempt.status === 'failed') {
          throw new StepFailure(attempt.failureCode, `${attempt.failureMessage} (${attempt.failureCode})`, {
            retryable: attempt.failureCode === 'gateway_timeout',
            recovery: { orderRef: order.id, method: a.method },
          });
        }
        return { note: `${formatINR(order.totalPaise)} via ${methodLabel(a.method)}`, summary: `Paid ${formatINR(order.totalPaise)} for ${order.id} with ${methodLabel(a.method)}.`, vars: { orderRef: order.id }, effects: [{ type: 'navigate', to: `/orders/${order.id}` }] };
      },
      verify(actor, a, out) {
        const order = orders.get(actor, out.vars.orderRef);
        return { ok: order.status === 'paid' && order.attempts.at(-1)?.status === 'succeeded', check: 'order status is paid' };
      },
      recover(actor, a, failure) {
        const ref = failure.recovery?.orderRef ?? a.orderRef;
        return {
          message: `${failure.message}. The order is still open, so nothing is lost.`,
          options: [...retryHints(ref, a.method), { label: 'Why did it fail?', utterance: `why did the payment for ${ref} fail` }],
          navigate: `/orders/${ref}`,
        };
      },
    },

    'order.cancel': {
      verb: 'WRITE', perms: ['orders:cancel:own', 'orders:cancel:any'], mutates: true, confirm: true,
      schema: z.strictObject({ orderRef }),
      run(actor, a) {
        const o = orders.cancel(actor, a.orderRef);
        return { note: `${o.id} cancelled`, summary: `${o.id} is cancelled. Stock and any coupon were released.`, effects: [{ type: 'navigate', to: `/orders/${o.id}` }] };
      },
      verify(actor, a) {
        return { ok: orders.get(actor, a.orderRef).status === 'cancelled', check: 'order status is cancelled' };
      },
    },

    'order.refund': {
      verb: 'WRITE', perms: ['orders:refund'], mutates: true, confirm: true,
      schema: z.strictObject({ orderRef }),
      run(actor, a) {
        const o = orders.refund(actor, a.orderRef, 'Refunded via intent request');
        return { note: `${formatINR(o.totalPaise)} refunded`, summary: `Refunded ${formatINR(o.totalPaise)} on ${o.id}.`, effects: [{ type: 'navigate', to: `/orders/${o.id}` }] };
      },
      verify(actor, a) {
        const o = orders.get(actor, a.orderRef);
        return { ok: o.status === 'refunded' && Boolean(o.refundedAt), check: 'order status is refunded' };
      },
    },

    'report.revenue': {
      verb: 'ANALYSE', perms: ['reports:read'], mutates: false, confirm: false,
      schema: z.strictObject({ from: stamp, to: stamp, label: z.string().max(40) }),
      run(actor, a) {
        const r = reports.revenue(a);
        const qs = new URLSearchParams({ view: 'reports', from: localDateKey(a.from, config.tzOffsetMinutes), to: localDateKey(a.to, config.tzOffsetMinutes) });
        return {
          note: `${r.totals.orders} orders, net ${formatINR(r.totals.netPaise)}`,
          summary: `Net revenue for ${a.label}: ${formatINR(r.totals.netPaise)} from ${r.totals.orders} orders.`,
          report: { kind: 'revenue', label: a.label, totals: r.totals },
          effects: [{ type: 'navigate', to: `/admin?${qs}` }],
        };
      },
    },

    'product.setPrice': {
      verb: 'WRITE', perms: ['catalog:price'], mutates: true, confirm: true,
      schema: z.strictObject({ productId: z.number().int().positive(), pricePaise: z.number().int().min(100).max(10_000_000) }),
      run(actor, a) {
        const p = catalog.setPrice(actor, a.productId, a.pricePaise);
        return { note: `${p.name} now ${formatINR(p.pricePaise)}`, summary: `${p.name} now costs ${formatINR(p.pricePaise)}.`, effects: [{ type: 'navigate', to: '/admin?view=pricing' }] };
      },
      verify(actor, a) {
        return { ok: catalog.byId(a.productId).pricePaise === a.pricePaise, check: 'catalog price matches' };
      },
    },
  };
}
