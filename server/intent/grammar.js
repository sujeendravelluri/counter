import { localDay, localMonthStart } from '../util.js';

const DAY = 86_400_000;
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const ORDER_REF_G = /\bORD-[0-9A-Z]{8}\b/gi;
const GENERIC_NAME_WORDS = new Set(['set', 'pack', 'of', 'pad', 'cm', 'mm', 'a4', 'a5']);
const CATEGORIES = { paper: 'Paper', writing: 'Writing', desk: 'Desk', carry: 'Carry', stationery: null };
const FILLER = new Set(
  ('a an the my me to of for in on and please can could you i want need would like some any with from into it this that is are be your our ' +
    'cart basket add put buy get show find list display view see open search looking browse go take under below over above than less more up upto ' +
    'price cheapest cheap rs inr rupees items item products product what do have got there anything something look at is whats what\'s s').split(' '),
);

export const stem = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
export const wordsOf = (s) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(stem);

function withinOne(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else {
      edits += 1;
      if (edits > 1) return false;
      if (a.length > b.length) i += 1;
      else if (b.length > a.length) j += 1;
      else {
        i += 1;
        j += 1;
      }
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

const stripRefs = (raw) => raw.replace(ORDER_REF_G, ' ');
const stripMoney = (s) =>
  s
    .replace(/(?:₹|rs\.?|inr)\s*\d[\d,]*(?:\.\d+)?/gi, ' ')
    .replace(/\b(?:under|below|over|above|than|upto|up to|within|max|maximum|to|at)\s+\d[\d,]*(?:\.\d+)?/gi, ' ')
    .replace(/\b(?:last|past|previous)\s+\d+\s+days?\b/gi, ' ');

function segmentQuantity(segment) {
  const cleaned = stripMoney(stripRefs(segment));
  const digits = cleaned.match(/(?<![\w.-])(-?\d+)(?![\w.])/);
  if (digits) return Number(digits[1]);
  const word = cleaned.toLowerCase().match(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/);
  if (word) return NUMBER_WORDS[word[1]];
  return 1;
}

/** Maps phrases in the request onto catalog products, one segment at a time. */
export function matchProducts(raw, products) {
  const segments = stripRefs(raw)
    .split(/,|;|&|\band\b|\bvs\.?\b|\bversus\b|\bplus\b|\bthen\b|\bwith\b/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const index = products.map((p) => ({ p, tokens: wordsOf(p.name).filter((t) => !GENERIC_NAME_WORDS.has(t)) }));
  const mentions = [];
  for (const segment of segments) {
    const words = wordsOf(segment);
    const scored = index
      .map(({ p, tokens }) => {
        const hits = tokens.filter((t) => words.some((w) => w === t || (t.length >= 5 && w.length >= 5 && withinOne(w, t)))).length;
        return { p, hits, score: hits / tokens.length };
      })
      .filter((s) => s.hits > 0)
      .sort((a, b) => b.score - a.score);
    if (!scored.length) continue;
    const best = scored[0];
    const exact = best.score >= 0.99 && scored.filter((s) => s.score >= 0.99).length === 1;
    if (exact || (scored.length === 1 && best.score >= 0.5)) {
      mentions.push({ text: segment, qty: segmentQuantity(segment), status: 'resolved', product: best.p });
    } else if (scored.length > 1) {
      mentions.push({ text: segment, qty: segmentQuantity(segment), status: 'ambiguous', candidates: scored.slice(0, 4).map((s) => s.p) });
    }
  }
  return mentions;
}

export function timeRange(lower, now, offset) {
  const today = localDay(now, offset);
  const mondayDelta = (new Date(today + offset * 60_000).getUTCDay() + 6) % 7;
  const monday = today - mondayDelta * DAY;
  if (/\btoday'?s?\b/.test(lower)) return { key: 'today', label: 'today', from: today, to: now };
  if (/\byesterday'?s?\b/.test(lower)) return { key: 'yesterday', label: 'yesterday', from: today - DAY, to: today - 1 };
  const n = lower.match(/\b(?:last|past|previous)\s+(\d{1,3})\s+days?\b/);
  if (n) {
    const days = Math.min(Number(n[1]), 365);
    return { key: `${days}d`, label: `the last ${days} days`, from: today - (days - 1) * DAY, to: now };
  }
  if (/\bthis week\b/.test(lower)) return { key: 'this-week', label: 'this week', from: monday, to: now };
  if (/\blast week\b/.test(lower)) return { key: 'last-week', label: 'last week', from: monday - 7 * DAY, to: monday - 1 };
  if (/\bthis month\b/.test(lower)) return { key: 'this-month', label: 'this month', from: localMonthStart(now, offset, 0), to: now };
  if (/\blast month\b/.test(lower)) {
    return { key: 'last-month', label: 'last month', from: localMonthStart(now, offset, -1), to: localMonthStart(now, offset, 0) - 1 };
  }
  return null;
}

const toPaise = (text) => Math.round(Number.parseFloat(text.replace(/,/g, '')) * 100);

function ceilingPrice(raw) {
  const m = raw.match(/\b(?:under|below|less than|upto|up to|within|max(?:imum)?|cheaper than|not more than|at most)\s*(?:₹|rs\.?\s*|inr\s*)?(\d[\d,]*(?:\.\d+)?)/i);
  return m ? toPaise(m[1]) : null;
}

function targetPrice(raw) {
  const m =
    raw.match(/\b(?:price|cost|pricing)\b[^\d₹]{0,20}(?:₹|rs\.?\s*|inr\s*)?(\d[\d,]*(?:\.\d+)?)/i) ??
    raw.match(/\b(?:to|at|as)\s*(?:₹|rs\.?\s*|inr\s*)?(\d[\d,]*(?:\.\d+)?)\s*(?:rupees|rs|inr)?\s*$/i) ??
    raw.match(/(?:₹|rs\.?\s*|inr\s*)(\d[\d,]*(?:\.\d+)?)/i);
  return m ? toPaise(m[1]) : null;
}

export function paymentMethod(lower) {
  if (/\b0002\b|\bdeclin/.test(lower)) return 'pm_test_declined';
  if (/\b9995\b|insufficient/.test(lower)) return 'pm_test_insufficient';
  if (/\b0069\b|\bexpired\b/.test(lower)) return 'pm_test_expired';
  if (/\bupi\b/.test(lower)) return 'pm_test_upi';
  if (/\bnet ?banking\b/.test(lower)) return 'pm_test_netbanking';
  if (/\bvisa\b|\b4242\b|\bcard\b|\bcredit\b|\bdebit\b/.test(lower)) return 'pm_test_visa';
  return null;
}

function couponCode(raw) {
  const cleaned = stripRefs(raw);
  const shouty = cleaned.match(/\b([A-Z][A-Z0-9_-]{3,23})\b/g)?.find((t) => /\d/.test(t));
  if (shouty) return { code: shouty.toUpperCase(), hasDigit: true };
  const keyed = cleaned.match(/\b(?:coupon|promo|voucher|code)\s+(?:code\s+)?["']?([A-Za-z][A-Za-z0-9_-]{2,23})\b/i)?.[1];
  if (keyed && !FILLER.has(keyed.toLowerCase()) && !/^(to|on|for|and|at|in)$/i.test(keyed)) return { code: keyed.toUpperCase(), hasDigit: false };
  return null;
}

const STATUS_WORDS = [
  [/\b(pending|unpaid|awaiting|outstanding)\b/, 'pending_payment'],
  [/\bshipped\b/, 'shipped'],
  [/\b(cancell?ed)\b/, 'cancelled'],
  [/\brefunded\b/, 'refunded'],
  [/\bpaid\b/, 'paid'],
];

const has = {
  why: /\b(why|investigate|diagnos\w*|root cause|what (went wrong|happened|is wrong)|figure out|find out|reason)\b/,
  failure: /\b(fail\w*|declin\w+|reject\w*|bounc\w+|didn'?t (go through|work)|not (go|went) through|error|stuck|problem)\b/,
  payment: /\b(payments?|paying|pay|charges?|transactions?|card|upi|billing)\b/,
  order: /\b(orders?|purchases?)\b/,
  cart: /\b(cart|basket|bag)\b/,
  show: /\b(show|list|display|view|see|open|find|pull up|bring up|go to|take me to|where|which|how many)\b/,
  add: /\b(add|put|throw|toss|buy|get me|i want|i need|i'd like|order me|grab|pick up)\b|\border\s+(?:-?\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten)\b/,
  remove: /\b(remove|delete|drop|take out|take off|discard|get rid of)\b/,
  apply: /\b(apply|use|redeem|enter|try)\b/,
  coupon: /\b(coupons?|promo|voucher|discount code|code)\b/,
  checkout: /\b(check ?out|place (my |the |an? )?order|complete (my |the )?(purchase|order)|buy (it|these|everything|now)|pay for (my |the )?(cart|basket)|purchase (it|these|everything))\b/,
  cancel: /\b(cancel|call off|abort)\b/,
  refund: /\b(refund|reimburse|money back|give back)\b/,
  retry: /\b(retry|try again|pay again|re-?pay|redo the payment|complete (the |my )?payment|pay for)\b/,
  report: /\b(report|revenue|sales|takings|earnings|summary|summari[sz]e|export|income)\b/,
  change: /\b(set|change|update|make|edit|reprice|adjust|raise|lower)\b/,
  price: /\b(price|cost|pricing)\b/,
  compare: /\b(compare|versus|vs\.?|difference between|differences between|which is better|side by side)\b/,
  track: /\b(track|where is|where's|status|progress)\b/,
  search: /\b(show|find|search|browse|looking for|any|anything|got|have|cheapest|under|below|list)\b/,
};
const test = (re, t) => re.test(t);

const COMPOSABLE = ['cart.remove', 'cart.add', 'cart.applyCoupon', 'order.checkout'];

const RULES = [
  ['product.setPrice', (t, e) => (test(has.change, t) && test(has.price, t) && (e.targetPaise != null || e.products.length) ? 0.96 : 0)],
  ['order.refund', (t) => (test(has.refund, t) ? 0.95 : 0)],
  ['order.cancel', (t) => (test(has.cancel, t) ? 0.9 : 0)],
  ['order.checkout', (t) => (test(has.checkout, t) ? 0.92 : 0)],
  ['payment.retry', (t, e) => (test(has.retry, t) && !test(has.cart, t) && (e.hasOrderWord || e.order || e.latest || e.contextOrder) ? 0.86 : 0)],
  ['payment.diagnose', (t, e) => {
    if (!test(has.why, t) || !(test(has.failure, t) || test(has.payment, t))) return 0;
    return e.order || e.latest || e.contextOrder ? 0.93 : 0.8;
  }],
  ['payments.failures', (t, e) => (!e.order && (test(has.show, t) || test(has.why, t)) && test(has.failure, t) && /\b(payments|transactions|orders|failures|charges)\b/.test(t) ? 0.9 : 0)],
  ['report.revenue', (t) => (test(has.report, t) ? 0.9 : 0)],
  ['order.show', (t, e) => ((test(has.show, t) || test(has.track, t)) && (test(has.order, t) || e.order) && (e.order || e.latest || e.contextOrder) ? 0.86 : 0)],
  ['orders.list', (t, e) => (test(has.order, t) && (test(has.show, t) || e.status || e.range) && !e.order ? 0.75 : 0)],
  ['cart.applyCoupon', (t, e) => (e.coupon && test(has.apply, t) && (test(has.coupon, t) || e.coupon.hasDigit) ? 0.9 : e.coupon?.hasDigit && test(has.add, t) ? 0.82 : 0)],
  ['cart.remove', (t, e) => (test(has.remove, t) && e.products.length ? 0.87 : 0)],
  ['cart.add', (t, e) => (test(has.add, t) && e.products.length && !test(has.compare, t) ? 0.85 : 0)],
  ['cart.show', (t) => (test(has.cart, t) && (test(has.show, t) || /what'?s in/.test(t)) ? 0.84 : 0)],
  ['product.compare', (t) => (test(has.compare, t) ? 0.95 : 0)],
  ['product.search', (t, e) => (test(has.search, t) && (e.query || e.category || e.maxPaise != null) ? 0.7 : e.products.length ? 0.55 : 0)],
];

function leftoverQuery(lower) {
  const words = stripMoney(stripRefs(lower)).match(/[a-z0-9]+/g) ?? [];
  return words.map(stem).filter((w) => !FILLER.has(w) && !CATEGORIES[w] && !/^\d+$/.test(w)).slice(0, 4).join(' ');
}

export function interpret(text, { products, context = {}, now = Date.now(), tzOffsetMinutes = 330 }) {
  const lower = text.toLowerCase();
  const ref = text.match(/\bORD-[0-9A-HJKMNP-TV-Z]{8}\b/i)?.[0]?.toUpperCase();
  const e = {
    order: ref ? { ref } : null,
    orderInvalid: !ref && /\bORD-\S+/i.test(text),
    latest: !ref && /\b(last|latest|most recent|recent|previous|newest)\b/.test(lower) && /\b(order|payment|purchase|transaction)\b/.test(lower),
    contextOrder: !ref ? context.orderRef ?? null : null,
    hasOrderWord: /\b(order|purchase)\b/.test(lower) || /\bmy\b.*\b(payment|payments)\b/.test(lower),
    products: matchProducts(text, products),
    coupon: couponCode(text),
    method: paymentMethod(lower),
    range: timeRange(lower, now, tzOffsetMinutes),
    status: STATUS_WORDS.find(([re]) => re.test(lower))?.[1] ?? null,
    failedOnly: has.failure.test(lower),
    maxPaise: ceilingPrice(text),
    targetPaise: targetPrice(stripRefs(text)),
    category: Object.entries(CATEGORIES).find(([w, v]) => v && new RegExp(`\\b${w}\\b`).test(lower))?.[1] ?? null,
    query: leftoverQuery(lower),
    sort: /\b(cheapest|lowest price|least expensive)\b/.test(lower) ? 'price-asc' : /\b(priciest|most expensive|premium)\b/.test(lower) ? 'price-desc' : null,
  };

  const scored = RULES.map(([id, fn]) => ({ id, score: fn(lower, e) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return { intents: [], confidence: 0, entities: e, alternatives: [] };

  const top = scored[0];
  let intents = [top.id];
  if (COMPOSABLE.includes(top.id)) {
    intents = COMPOSABLE.filter((id) => scored.some((r) => r.id === id && r.score >= 0.8));
  }
  return {
    intents,
    confidence: top.score,
    entities: e,
    alternatives: scored.filter((r) => !intents.includes(r.id)).slice(0, 2).map((r) => r.id),
  };
}
