import { formatINR } from '../util.js';
import { PAYMENT_METHODS, methodLabel } from '../services/gateway.js';
import { isStaff } from '../security/authz.js';

export const INTENT_LABELS = {
  'product.search': 'Browse the catalog',
  'product.compare': 'Compare products',
  'product.setPrice': 'Change a product price',
  'cart.add': 'Add to cart',
  'cart.remove': 'Remove from cart',
  'cart.show': 'Open the cart',
  'cart.applyCoupon': 'Apply a coupon',
  'order.checkout': 'Check out',
  'order.show': 'Open an order',
  'orders.list': 'List orders',
  'order.cancel': 'Cancel an order',
  'order.refund': 'Refund an order',
  'payment.diagnose': 'Diagnose a payment',
  'payment.retry': 'Retry a payment',
  'payments.failures': 'Investigate failed payments',
  'report.revenue': 'Prepare a revenue report',
};

const stop = (message, options = []) => ({ stop: { status: 'invalid', message, options } });
const ask = (question, options = []) => ({ stop: { status: 'clarify', clarification: { question, options } } });

function lookupOrder(actor, svc, ref) {
  try {
    return svc.orders.get(actor, ref);
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

function resolveOrder(c, { status, paymentFailed, verb }) {
  const { actor, e, svc } = c;
  if (e.orderInvalid) return stop('That does not look like an order reference. They look like ORD-7K3F9QXM.');
  if (e.order) {
    const order = lookupOrder(actor, svc, e.order.ref);
    return order ? { order } : stop(`I could not find ${e.order.ref}. Check the reference and try again.`);
  }
  if (e.latest) {
    const row = svc.orders.latestFor(actor, { status, paymentFailed });
    if (!row) return stop('You do not have a matching order yet.');
    return { order: svc.orders.get(actor, row.id), assumption: `Using your latest matching order, ${row.id}.` };
  }
  if (e.contextOrder) {
    const order = lookupOrder(actor, svc, e.contextOrder);
    if (order) return { order, assumption: `Using the order you have open, ${order.id}.` };
  }
  if (!isStaff(actor)) {
    const row = svc.orders.latestFor(actor, { status, paymentFailed });
    if (!row) return stop('You do not have a matching order yet.');
    return { order: svc.orders.get(actor, row.id), assumption: `Using your latest matching order, ${row.id}.` };
  }
  const choices = svc.orders.list(actor, { status, paymentFailed, limit: 5 });
  if (!choices.length) return stop('There are no matching orders.');
  return ask('Which order do you mean?', choices.map((o) => ({ label: `${o.id} · ${o.customer} · ${formatINR(o.totalPaise)}`, utterance: `${verb} ${o.id}` })));
}

function resolveMethod(c, verbPhrase) {
  if (c.e.method) return { method: c.e.method };
  return ask(
    'Which payment method should I use?',
    PAYMENT_METHODS.map((m) => ({ label: `${m.label} · ${m.hint}`, utterance: `${verbPhrase} with ${m.id === 'pm_test_upi' ? 'UPI' : m.id === 'pm_test_netbanking' ? 'netbanking' : `card ending ${m.label.match(/\d{4}$/)?.[0] ?? '4242'}`}` })),
  );
}

function disambiguate(c, mention) {
  return ask(
    `Which one do you mean by "${mention.text}"?`,
    mention.candidates.map((p) => ({ label: `${p.name} · ${formatINR(p.pricePaise)}`, utterance: c.text.replace(mention.text, p.name) })),
  );
}

const handlers = {
  'product.search': (c) => {
    const { e } = c;
    const args = { ...(e.query && { q: e.query }), ...(e.category && { category: e.category }), ...(e.maxPaise != null && { maxPaise: e.maxPaise }), ...(e.sort && { sort: e.sort }) };
    const bits = [e.query && `"${e.query}"`, e.category && e.category, e.maxPaise != null && `under ${formatINR(e.maxPaise)}`].filter(Boolean);
    return { steps: [{ action: 'catalog.search', args, label: `Search the catalog${bits.length ? ` for ${bits.join(', ')}` : ''}` }] };
  },

  'product.compare': (c) => {
    const ambiguous = c.e.products.find((m) => m.status === 'ambiguous');
    if (ambiguous) return disambiguate(c, ambiguous);
    const picked = [...new Map(c.e.products.filter((m) => m.status === 'resolved').map((m) => [m.product.id, m.product])).values()];
    if (picked.length < 2) return ask('Which products should I compare? Name at least two.', []);
    return { steps: [{ action: 'catalog.compare', args: { productIds: picked.slice(0, 4).map((p) => p.id) }, label: `Compare ${picked.map((p) => p.name).join(', ')}` }] };
  },

  'cart.show': () => ({ steps: [{ action: 'cart.view', args: {}, label: 'Open your cart' }] }),

  'cart.add': (c) => {
    const ambiguous = c.e.products.find((m) => m.status === 'ambiguous');
    if (ambiguous) return disambiguate(c, ambiguous);
    const steps = [];
    for (const m of c.e.products.filter((x) => x.status === 'resolved')) {
      if (m.qty < 1 || m.qty > 10) return stop(`I can add between 1 and 10 of an item, so ${m.qty} of ${m.product.name} is out of range.`);
      steps.push({ action: 'cart.add', args: { productId: m.product.id, qty: m.qty }, label: `Add ${m.qty} × ${m.product.name} to the cart` });
    }
    return { steps };
  },

  'cart.remove': (c) => {
    const ambiguous = c.e.products.find((m) => m.status === 'ambiguous');
    if (ambiguous) return disambiguate(c, ambiguous);
    return { steps: c.e.products.filter((m) => m.status === 'resolved').map((m) => ({ action: 'cart.remove', args: { productId: m.product.id }, label: `Remove ${m.product.name} from the cart` })) };
  },

  'cart.applyCoupon': (c) => {
    if (!c.e.coupon) return ask('Which coupon code should I apply?', []);
    return { steps: [{ action: 'cart.applyCoupon', args: { code: c.e.coupon.code }, label: `Apply coupon ${c.e.coupon.code}` }] };
  },

  'order.checkout': (c) => {
    const m = resolveMethod(c, 'check out');
    if (m.stop) return m;
    const cartNow = c.svc.cart.view(c.actor);
    const adding = c.composed.includes('cart.add');
    if (!cartNow.items.length && !adding) {
      return stop('Your cart is empty. Add something first, then check out.', [{ label: 'Browse the shop', href: '/shop' }]);
    }
    return {
      steps: [
        { action: 'cart.review', args: {}, label: 'Review the cart and totals' },
        { action: 'order.create', args: { idempotencyKey: `intent-${c.planId}` }, label: 'Place the order from the cart' },
        { action: 'payment.pay', args: { orderRef: '$orderRef', method: m.method }, label: `Pay with ${methodLabel(m.method)}` },
      ],
    };
  },

  'order.show': (c) => {
    const r = resolveOrder(c, { verb: 'open' });
    if (r.stop) return r;
    return { steps: [{ action: 'order.get', args: { orderRef: r.order.id }, label: `Open ${r.order.id}` }], assumptions: r.assumption ? [r.assumption] : [] };
  },

  'orders.list': (c) => {
    const { e } = c;
    const args = { ...(e.status && { status: e.status }), ...(e.failedOnly && { paymentFailed: true }), ...(e.range && { from: e.range.from, to: e.range.to, rangeKey: e.range.key }) };
    const bits = [e.status && e.status.replace('_', ' '), e.failedOnly && 'with failed payments', e.range && e.range.label].filter(Boolean);
    return { steps: [{ action: 'orders.list', args, label: `List ${isStaff(c.actor) ? 'all' : 'your'} orders${bits.length ? `: ${bits.join(', ')}` : ''}` }] };
  },

  'payment.diagnose': (c) => {
    const noTarget = !c.e.order && !c.e.latest && !c.e.contextOrder;
    if (noTarget && isStaff(c.actor)) return handlers['payments.failures'](c);
    const r = resolveOrder(c, { paymentFailed: true, verb: 'why did the payment fail for' });
    if (r.stop) return r;
    return {
      steps: [
        { action: 'order.get', args: { orderRef: r.order.id }, label: `Load ${r.order.id} and its payment attempts` },
        { action: 'payment.diagnose', args: { orderRef: r.order.id }, label: 'Work out why the payment failed' },
      ],
      assumptions: r.assumption ? [r.assumption] : [],
    };
  },

  'payments.failures': (c) => {
    const range = c.e.range ?? { key: 'today', label: 'today', from: c.todayStart, to: c.now };
    return { steps: [{ action: 'payments.failures', args: { from: range.from, to: range.to, rangeKey: range.key, label: range.label }, label: `Group failed payments from ${range.label} by cause` }] };
  },

  'payment.retry': (c) => {
    const r = resolveOrder(c, { status: 'pending_payment', paymentFailed: true, verb: 'retry payment for' });
    if (r.stop) return r;
    const m = resolveMethod(c, `retry payment for ${r.order.id}`);
    if (m.stop) return m;
    return {
      steps: [
        { action: 'order.get', args: { orderRef: r.order.id }, label: `Load ${r.order.id}` },
        { action: 'payment.pay', args: { orderRef: r.order.id, method: m.method }, label: `Charge ${formatINR(r.order.totalPaise)} with ${methodLabel(m.method)}` },
      ],
      assumptions: r.assumption ? [r.assumption] : [],
    };
  },

  'order.cancel': (c) => {
    const r = resolveOrder(c, { status: 'pending_payment', verb: 'cancel' });
    if (r.stop) return r;
    return {
      steps: [
        { action: 'order.get', args: { orderRef: r.order.id }, label: `Load ${r.order.id}` },
        { action: 'order.cancel', args: { orderRef: r.order.id }, label: `Cancel ${r.order.id}, release stock and coupon` },
      ],
      assumptions: r.assumption ? [r.assumption] : [],
    };
  },

  'order.refund': (c) => {
    const r = resolveOrder(c, { verb: 'refund' });
    if (r.stop) return r;
    return {
      steps: [
        { action: 'order.get', args: { orderRef: r.order.id }, label: `Load ${r.order.id}` },
        { action: 'order.refund', args: { orderRef: r.order.id }, label: `Refund ${formatINR(r.order.totalPaise)} on ${r.order.id}` },
      ],
      assumptions: r.assumption ? [r.assumption] : [],
    };
  },

  'report.revenue': (c) => {
    const range = c.e.range ?? { key: '30d', label: 'the last 30 days', from: c.todayStart - 29 * 86_400_000, to: c.now };
    return { steps: [{ action: 'report.revenue', args: { from: range.from, to: range.to, label: range.label }, label: `Total revenue, refunds and failures for ${range.label}` }] };
  },

  'product.setPrice': (c) => {
    const m = c.e.products[0];
    if (!m) return ask('Which product should I reprice?', []);
    if (m.status === 'ambiguous') return disambiguate(c, m);
    if (c.e.targetPaise == null) return ask(`What should the new price of ${m.product.name} be?`, []);
    if (c.e.targetPaise < 100 || c.e.targetPaise > 10_000_000) return stop('Prices must be between ₹1 and ₹1,00,000.');
    return {
      steps: [{ action: 'product.setPrice', args: { productId: m.product.id, pricePaise: c.e.targetPaise }, label: `Set ${m.product.name} from ${formatINR(m.product.pricePaise)} to ${formatINR(c.e.targetPaise)}` }],
    };
  },
};

/** Turns a reading of the request into concrete steps, or says what is missing. */
export function buildPlan({ actor, reading, svc, text, planId, now, todayStart }) {
  const steps = [];
  const assumptions = [];
  for (const intent of reading.intents) {
    const out = handlers[intent]({ actor, svc, e: reading.entities, text, planId, now, todayStart, composed: reading.intents });
    if (out.stop) return out.stop;
    steps.push(...out.steps);
    assumptions.push(...(out.assumptions ?? []));
  }
  if (!steps.length) return { status: 'invalid', message: 'I understood the request but found nothing to act on. Try naming a product or an order.', options: [] };
  return { steps, assumptions };
}
