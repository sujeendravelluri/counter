import { newOrderRef, localDay } from './util.js';
import { FAILURE_MESSAGES } from './services/gateway.js';

export const DEMO_PASSWORD = 'counter-demo-2026'; // scan:allow public sample data

const PRODUCTS = [
  { slug: 'field-notebook', name: 'Field Notebook', category: 'Paper', price: 44900, stock: 80,
    blurb: 'Dot-grid pages that survive a back pocket. Lay-flat binding, sewn in signatures.',
    specs: { Size: 'A5, 148 × 210 mm', Pages: '192, dot grid', Paper: '120 gsm, ivory', Binding: 'Sewn, lay-flat', Weight: '290 g' } },
  { slug: 'ledger-notebook', name: 'Ledger Notebook', category: 'Paper', price: 64900, stock: 45,
    blurb: 'Ruled A4 with numbered pages and a ribbon. Built for accounts, logs and long meetings.',
    specs: { Size: 'A4, 210 × 297 mm', Pages: '160, ruled, numbered', Paper: '100 gsm, white', Binding: 'Sewn, hardcover', Weight: '640 g' } },
  { slug: 'sticky-slips', name: 'Sticky Slips', category: 'Paper', price: 29900, stock: 120,
    blurb: 'Six pads of repositionable slips in muted colours. Adhesive that lifts clean.',
    specs: { Size: '76 × 76 mm', Pages: '6 pads × 80 sheets', Paper: '70 gsm', Adhesive: 'Low-tack, residue free', Weight: '180 g' } },
  { slug: 'brass-pen', name: 'Brass Pen', category: 'Writing', price: 129900, stock: 30,
    blurb: 'Solid brass barrel that darkens with use. Takes standard D1 refills.',
    specs: { Material: 'Solid brass', Refill: 'D1, black 0.7 mm', Length: '138 mm', Finish: 'Raw, patinates', Weight: '48 g' } },
  { slug: 'steel-rollerball', name: 'Steel Rollerball', category: 'Writing', price: 89900, stock: 55,
    blurb: 'Brushed stainless rollerball with a twist cap and a low centre of balance.',
    specs: { Material: 'Stainless steel', Refill: 'Rollerball, blue 0.5 mm', Length: '141 mm', Finish: 'Brushed', Weight: '39 g' } },
  { slug: 'graphite-pencils', name: 'Graphite Pencils', category: 'Writing', price: 34900, stock: 150,
    blurb: 'Twelve cedar pencils, HB. Sharpen to a point that holds through a page of notes.',
    specs: { Material: 'Cedar, graphite core', Grade: 'HB', Count: '12', Finish: 'Unvarnished, natural', Weight: '60 g' } },
  { slug: 'felt-desk-mat', name: 'Felt Desk Mat', category: 'Desk', price: 179900, stock: 25,
    blurb: 'Merino felt with a non-slip underside. Quiet keys, steady mouse, no glare.',
    specs: { Size: '80 × 35 cm', Material: '3 mm merino wool felt', Underside: 'Natural rubber', Finish: 'Bound edge', Weight: '520 g' } },
  { slug: 'walnut-monitor-riser', name: 'Walnut Monitor Riser', category: 'Desk', price: 289900, stock: 12,
    blurb: 'Oiled walnut riser with a shelf for a keyboard to tuck under.',
    specs: { Size: '55 × 22 × 10 cm', Material: 'Solid walnut', Finish: 'Hard-wax oil', Load: 'Up to 25 kg', Weight: '2.1 kg' } },
  { slug: 'cable-weights', name: 'Cable Weights', category: 'Desk', price: 59900, stock: 90,
    blurb: 'Set of four weighted clips that hold cables where you left them.',
    specs: { Count: '4', Material: 'Zinc alloy, silicone grip', Fits: 'Cables up to 7 mm', Finish: 'Matte black', Weight: '160 g' } },
  { slug: 'waxed-canvas-pouch', name: 'Waxed Canvas Pouch', category: 'Carry', price: 79900, stock: 60,
    blurb: 'Zip pouch in waxed cotton canvas. Holds a pen roll, a charger and some loose ends.',
    specs: { Size: '22 × 12 × 6 cm', Material: 'Waxed cotton canvas', Zip: 'Brass', Lining: 'Cotton twill', Weight: '110 g' } },
  { slug: 'canvas-tote', name: 'Canvas Tote', category: 'Carry', price: 119900, stock: 40,
    blurb: 'Heavy 14 oz canvas with reinforced handles. Fits an A4 folder and a laptop.',
    specs: { Size: '40 × 36 × 10 cm', Material: '14 oz cotton canvas', Handles: 'Box-stitched, 62 cm drop', Pocket: 'Inner zip', Weight: '380 g' } },
  { slug: 'leather-card-sleeve', name: 'Leather Card Sleeve', category: 'Carry', price: 69900, stock: 70,
    blurb: 'Vegetable-tanned leather sleeve for four cards and folded notes.',
    specs: { Size: '10 × 7 cm', Material: 'Veg-tan leather', Capacity: '4 cards and notes', Stitch: 'Waxed thread', Weight: '28 g' } },
];

const COUPONS = [
  { code: 'WELCOME10', percent: 10, min: 50000, max: 500 },
  { code: 'FLAT150', flat: 15000, min: 100000, max: 100 },
  { code: 'LAUNCH50', percent: 50, min: 150000, max: 3 },
  { code: 'EXPIRED20', percent: 20, min: 0, max: 100, expiresAt: Date.UTC(2025, 0, 1) },
];

export function seedCatalog(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM products').get().n > 0) return;
  const insertProduct = db.prepare(
    'INSERT INTO products (slug, name, category, blurb, specs_json, price_paise, stock) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const insertCoupon = db.prepare(
    `INSERT INTO coupons (code, percent_off, flat_off_paise, min_subtotal_paise, max_redemptions, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    for (const p of PRODUCTS) insertProduct.run(p.slug, p.name, p.category, p.blurb, JSON.stringify(p.specs), p.price, p.stock);
    for (const c of COUPONS) insertCoupon.run(c.code, c.percent ?? null, c.flat ?? null, c.min, c.max, c.expiresAt ?? null);
  })();
}

function prng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sample people and two months of order history so the console has something to investigate. */
export async function seedDemo(services, { now = Date.now() } = {}) {
  const { db, users, config } = services;
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) return null;

  const staff = [
    ['Ishaan Rao', 'admin@counter.test', 'admin'],
    ['Meera Nair', 'agent@counter.test', 'agent'],
  ];
  const people = [
    ['Maya Iyer', 'maya@counter.test'],
    ['Arjun Sethi', 'arjun@counter.test'],
    ['Kavya Reddy', 'kavya@counter.test'],
    ['Rohan Das', 'rohan@counter.test'],
    ['Anika Joshi', 'anika@counter.test'],
  ];
  for (const [displayName, email, role] of staff) await users.create({ email, displayName, password: DEMO_PASSWORD }, { role });
  const customers = [];
  for (const [displayName, email] of people) customers.push(await users.create({ email, displayName, password: DEMO_PASSWORD }));

  const rand = prng(20261206);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const products = db.prepare('SELECT id, name, price_paise FROM products').all();
  const welcome = db.prepare("SELECT id FROM coupons WHERE code = 'WELCOME10'").get();
  const dayStart = localDay(now, config.tzOffsetMinutes);
  const refs = new Set();
  const freshRef = () => {
    let ref;
    do ref = newOrderRef();
    while (refs.has(ref));
    refs.add(ref);
    return ref;
  };

  const insertOrder = db.prepare(
    `INSERT INTO orders (public_id, user_id, status, subtotal_paise, discount_paise, total_paise, coupon_code, created_at, paid_at, refunded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertItem = db.prepare('INSERT INTO order_items (order_id, product_id, name, unit_price_paise, qty) VALUES (?, ?, ?, ?, ?)');
  const insertAttempt = db.prepare(
    `INSERT INTO payment_attempts (order_id, gateway_ref, method, amount_paise, status, failure_code, failure_message, created_at, settled_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertEvent = db.prepare('INSERT INTO order_events (order_id, at, kind, detail) VALUES (?, ?, ?, ?)');
  const usedWelcome = new Set();
  let attemptCounter = 0;

  const failureCodes = ['card_declined', 'insufficient_funds', 'expired_card', 'gateway_timeout'];
  const methodFor = { card_declined: 'pm_test_declined', insufficient_funds: 'pm_test_insufficient', expired_card: 'pm_test_expired', gateway_timeout: 'pm_test_netbanking' };

  function addOrder({ customer, items, status, at, failures = [], coupon = false, paidMethod = 'pm_test_visa' }) {
    const subtotal = items.reduce((s, [p, q]) => s + p.price_paise * q, 0);
    let discount = 0;
    let code = null;
    if (coupon && !usedWelcome.has(customer.id) && subtotal >= 50000) {
      discount = Math.floor(subtotal / 10);
      code = 'WELCOME10';
      usedWelcome.add(customer.id);
    }
    const total = subtotal - discount;
    const settled = ['paid', 'shipped', 'refunded'].includes(status);
    const paidAt = settled ? at + (failures.length + 1) * 150_000 : null;
    const refundedAt = status === 'refunded' ? paidAt + 3 * 86_400_000 : null;
    const ref = freshRef();
    const id = Number(insertOrder.run(ref, customer.id, status, subtotal, discount, total, code, at, paidAt, Math.min(refundedAt ?? 0, now) || null).lastInsertRowid);
    for (const [p, q] of items) insertItem.run(id, p.id, p.name, p.price_paise, q);
    insertEvent.run(id, at, 'created', 'Order placed');
    if (code) {
      db.prepare('INSERT INTO coupon_redemptions (coupon_id, user_id, order_id, created_at) VALUES (?, ?, ?, ?)').run(welcome.id, customer.id, id, at);
      db.prepare('UPDATE coupons SET redeemed_count = redeemed_count + 1 WHERE id = ?').run(welcome.id);
    }
    failures.forEach((failure, i) => {
      const t = at + (i + 1) * 120_000;
      attemptCounter += 1;
      insertAttempt.run(id, `pay_seed${String(attemptCounter).padStart(6, '0')}`, methodFor[failure], total, 'failed', failure, FAILURE_MESSAGES[failure], t, t + 4000);
      insertEvent.run(id, t, 'payment_failed', `${methodFor[failure]}: ${failure}`);
    });
    if (settled) {
      attemptCounter += 1;
      insertAttempt.run(id, `pay_seed${String(attemptCounter).padStart(6, '0')}`, paidMethod, total, 'succeeded', null, null, paidAt - 20_000, paidAt);
      insertEvent.run(id, paidAt, 'payment_succeeded', paidMethod);
      if (status === 'refunded') insertEvent.run(id, Math.min(refundedAt, now), 'refunded', 'Refunded by Meera Nair: item arrived damaged');
    }
    if (status === 'cancelled') insertEvent.run(id, at + 3_600_000, 'cancelled', 'Cancelled by customer');
    return ref;
  }

  db.transaction(() => {
    for (let daysAgo = 60; daysAgo >= 1; daysAgo -= 1) {
      const orders = 1 + Math.floor(rand() * 4);
      for (let n = 0; n < orders; n += 1) {
        const customer = pick(customers);
        const items = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => [pick(products), 1 + Math.floor(rand() * 2)]);
        const unique = [...new Map(items.map((i) => [i[0].id, i])).values()];
        const at = dayStart - daysAgo * 86_400_000 + Math.floor(rand() * 12 + 8) * 3_600_000;
        const roll = rand();
        let status = 'shipped';
        if (daysAgo <= 4) status = roll < 0.6 ? 'paid' : 'shipped';
        if (roll > 0.93) status = 'refunded';
        else if (roll > 0.88 && daysAgo > 4) status = 'cancelled';
        const failures = status !== 'cancelled' && rand() < 0.28 ? [pick(failureCodes)] : [];
        addOrder({ customer, items: unique, status, at, failures, coupon: rand() < 0.25, paidMethod: pick(['pm_test_visa', 'pm_test_upi']) });
      }
    }

    // Today's trouble: five customers, six failed attempts, several distinct causes.
    const today = (minutesAgo) => Math.max(dayStart + 60_000, now - minutesAgo * 60_000);
    const byName = Object.fromEntries(customers.map((c) => [c.displayName.split(' ')[0], c]));
    const named = (...names) => names.map((n) => products.find((p) => p.name === n));
    addOrder({ customer: byName.Maya, items: [[named('Brass Pen')[0], 1], [named('Field Notebook')[0], 2]], status: 'pending_payment', at: today(190), failures: ['insufficient_funds'] });
    addOrder({ customer: byName.Arjun, items: [[named('Felt Desk Mat')[0], 1]], status: 'pending_payment', at: today(140), failures: ['card_declined', 'card_declined'] });
    addOrder({ customer: byName.Kavya, items: [[named('Walnut Monitor Riser')[0], 1]], status: 'pending_payment', at: today(95), failures: ['gateway_timeout'] });
    addOrder({ customer: byName.Rohan, items: [[named('Canvas Tote')[0], 1], [named('Cable Weights')[0], 1]], status: 'paid', at: today(60), failures: ['expired_card'], paidMethod: 'pm_test_upi' });
    addOrder({ customer: byName.Anika, items: [[named('Steel Rollerball')[0], 2]], status: 'pending_payment', at: today(25), failures: ['card_declined'] });
    addOrder({ customer: byName.Rohan, items: [[named('Sticky Slips')[0], 3]], status: 'paid', at: today(10) });
  })();

  return { password: DEMO_PASSWORD, accounts: [...staff.map((s) => s[1]), ...people.map((p) => p[1])] };
}
