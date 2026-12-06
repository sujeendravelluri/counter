import { conflict, forbidden, invalid, notFound, unauthorized } from '../errors.js';
import { assertCan, can, canAny } from '../security/authz.js';
import { ORDER_REF_PATTERN, formatINR, newOrderRef } from '../util.js';
import { methodLabel } from './gateway.js';

const STATUS_LABEL = {
  pending_payment: 'awaiting payment',
  paid: 'paid',
  shipped: 'shipped',
  cancelled: 'cancelled',
  refunded: 'refunded',
};

const ORDER_SELECT = `
  SELECT o.*, u.display_name AS customer_name, u.public_id AS customer_public_id
  FROM orders o JOIN users u ON u.id = o.user_id`;

export function createOrders({ db, audit, coupons, payments }) {
  const summary = (r) => ({
    id: r.public_id,
    status: r.status,
    statusLabel: STATUS_LABEL[r.status],
    subtotalPaise: r.subtotal_paise,
    discountPaise: r.discount_paise,
    totalPaise: r.total_paise,
    couponCode: r.coupon_code,
    createdAt: r.created_at,
    paidAt: r.paid_at,
    refundedAt: r.refunded_at,
    customer: r.customer_name,
    itemCount: db.prepare('SELECT COALESCE(SUM(qty), 0) AS n FROM order_items WHERE order_id = ?').get(r.id).n,
    userId: r.user_id,
  });

  function detail(r) {
    const base = summary(r);
    return {
      ...base,
      items: db
        .prepare('SELECT product_id, name, unit_price_paise, qty FROM order_items WHERE order_id = ? ORDER BY product_id')
        .all(r.id)
        .map((i) => ({ productId: i.product_id, name: i.name, unitPaise: i.unit_price_paise, qty: i.qty, linePaise: i.unit_price_paise * i.qty })),
      attempts: db
        .prepare('SELECT * FROM payment_attempts WHERE order_id = ? ORDER BY created_at, id')
        .all(r.id)
        .map((a) => ({
          id: a.gateway_ref,
          method: a.method,
          methodLabel: methodLabel(a.method),
          amountPaise: a.amount_paise,
          status: a.status,
          failureCode: a.failure_code,
          failureMessage: a.failure_message,
          createdAt: a.created_at,
          settledAt: a.settled_at,
        })),
      events: db
        .prepare('SELECT at, kind, detail FROM order_events WHERE order_id = ? ORDER BY at, id')
        .all(r.id)
        .map((e) => ({ at: e.at, kind: e.kind, detail: e.detail })),
    };
  }

  /** Unknown orders and orders that belong to someone else are indistinguishable to the caller. */
  function authorizedRow(actor, ref) {
    if (!actor) throw unauthorized();
    if (typeof ref !== 'string' || !ORDER_REF_PATTERN.test(ref)) throw notFound('Order');
    const row = db.prepare(`${ORDER_SELECT} WHERE o.public_id = ?`).get(ref);
    if (!row) throw notFound('Order');
    const allowed = can(actor, 'orders:read:any') || (can(actor, 'orders:read:own') && row.user_id === actor.id);
    if (!allowed) throw notFound('Order');
    return row;
  }

  const logEvent = (orderId, kind, text) =>
    db.prepare('INSERT INTO order_events (order_id, at, kind, detail) VALUES (?, ?, ?, ?)').run(orderId, Date.now(), kind, text);

  const restock = (orderId) => {
    for (const i of db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(orderId)) {
      db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(i.qty, i.product_id);
    }
  };

  return {
    STATUS_LABEL,

    get(actor, ref) {
      return detail(authorizedRow(actor, ref));
    },

    list(actor, { status, paymentFailed, from, to, mine = false, limit = 50 } = {}) {
      if (!actor) throw unauthorized();
      const where = [];
      const params = [];
      if (mine || !can(actor, 'orders:read:any')) {
        assertCan(actor, 'orders:read:own');
        where.push('o.user_id = ?');
        params.push(actor.id);
      }
      if (status) {
        where.push('o.status = ?');
        params.push(status);
      }
      if (from != null && to != null) {
        where.push('o.created_at BETWEEN ? AND ?');
        params.push(from, to);
      }
      if (paymentFailed) {
        where.push(`EXISTS (SELECT 1 FROM payment_attempts pa WHERE pa.order_id = o.id AND pa.status = 'failed'
                            AND (? IS NULL OR pa.created_at BETWEEN ? AND ?))`);
        params.push(from ?? null, from ?? 0, to ?? 0);
      }
      const rows = db
        .prepare(`${ORDER_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY o.created_at DESC LIMIT ?`)
        .all(...params, Math.min(limit, 100));
      return rows.map(summary);
    },

    placeFromCart(actor, { idempotencyKey }) {
      assertCan(actor, 'orders:create');
      return db.transaction(() => {
        const replay = db.prepare('SELECT public_id FROM orders WHERE user_id = ? AND idempotency_key = ?').get(actor.id, idempotencyKey);
        if (replay) return { order: this.get(actor, replay.public_id), replayed: true };

        const lines = db
          .prepare(
            `SELECT ci.product_id, ci.qty, p.name, p.price_paise, p.stock, p.active
             FROM cart_items ci JOIN products p ON p.id = ci.product_id WHERE ci.user_id = ?`,
          )
          .all(actor.id);
        if (!lines.length) throw invalid('cart_empty', 'Your cart is empty.');
        for (const l of lines) {
          if (!l.active) throw conflict('unavailable', `${l.name} is no longer available.`);
          if (l.qty > l.stock) throw conflict('out_of_stock', `Only ${l.stock} of ${l.name} left.`);
        }
        const subtotal = lines.reduce((sum, l) => sum + l.price_paise * l.qty, 0);
        const couponCode = db.prepare('SELECT coupon_code FROM carts WHERE user_id = ?').get(actor.id)?.coupon_code ?? null;

        const ref = newOrderRef();
        const created = db
          .prepare(
            `INSERT INTO orders (public_id, user_id, status, subtotal_paise, discount_paise, total_paise, coupon_code, idempotency_key, created_at)
             VALUES (?, ?, 'pending_payment', ?, 0, ?, NULL, ?, ?)`,
          )
          .run(ref, actor.id, subtotal, subtotal, idempotencyKey, Date.now());
        const orderId = Number(created.lastInsertRowid);

        let discount = 0;
        if (couponCode) {
          const redeemed = coupons.redeem({ code: couponCode, userId: actor.id, orderId, subtotalPaise: subtotal });
          discount = redeemed.discountPaise;
          db.prepare('UPDATE orders SET discount_paise = ?, total_paise = ?, coupon_code = ? WHERE id = ?')
            .run(discount, subtotal - discount, redeemed.code, orderId);
          audit.record({ actor, action: 'coupon.redeemed', subject: redeemed.code, detail: { order: ref, discountPaise: discount } });
        }

        for (const l of lines) {
          db.prepare('INSERT INTO order_items (order_id, product_id, name, unit_price_paise, qty) VALUES (?, ?, ?, ?, ?)')
            .run(orderId, l.product_id, l.name, l.price_paise, l.qty);
          const taken = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?').run(l.qty, l.product_id, l.qty);
          if (taken.changes !== 1) throw conflict('out_of_stock', `${l.name} just sold out.`);
        }
        db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(actor.id);
        db.prepare('UPDATE carts SET coupon_code = NULL WHERE user_id = ?').run(actor.id);
        logEvent(orderId, 'created', `Order placed, ${formatINR(subtotal - discount)} due`);
        audit.record({ actor, action: 'order.created', subject: ref, detail: { totalPaise: subtotal - discount } });
        return { order: this.get(actor, ref), replayed: false };
      })();
    },

    pay(actor, ref, methodId) {
      assertCan(actor, 'orders:pay:own');
      const row = authorizedRow(actor, ref);
      if (row.user_id !== actor.id) throw forbidden('Only the customer who placed an order can pay for it.');
      if (row.status !== 'pending_payment') throw conflict('not_payable', `This order is ${STATUS_LABEL[row.status]}.`);
      const attempt = payments.charge(row, methodId);
      return { order: this.get(actor, ref), attempt: { id: attempt.gateway_ref, status: attempt.status, failureCode: attempt.failure_code, failureMessage: attempt.failure_message, method: attempt.method } };
    },

    cancel(actor, ref) {
      const row = authorizedRow(actor, ref);
      const mayCancel = row.user_id === actor.id ? can(actor, 'orders:cancel:own') : can(actor, 'orders:cancel:any');
      if (!mayCancel) throw forbidden('Your role cannot cancel this order.');
      if (row.status !== 'pending_payment') {
        throw conflict('not_cancellable', `This order is ${STATUS_LABEL[row.status]}. Only unpaid orders can be cancelled.`);
      }
      db.transaction(() => {
        const moved = db.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = 'pending_payment'").run(row.id);
        if (moved.changes !== 1) throw conflict('not_cancellable', 'This order changed while you were cancelling it.');
        restock(row.id);
        coupons.release(row.id);
        logEvent(row.id, 'cancelled', `Cancelled by ${actor.displayName}`);
        audit.record({ actor, action: 'order.cancelled', subject: ref });
      })();
      return this.get(actor, ref);
    },

    refund(actor, ref, reason = null) {
      assertCan(actor, 'orders:refund');
      const row = authorizedRow(actor, ref);
      if (!['paid', 'shipped'].includes(row.status)) {
        throw conflict('not_refundable', `This order is ${STATUS_LABEL[row.status]}, so there is nothing to refund.`);
      }
      db.transaction(() => {
        const moved = db
          .prepare("UPDATE orders SET status = 'refunded', refunded_at = ? WHERE id = ? AND status IN ('paid', 'shipped')")
          .run(Date.now(), row.id);
        if (moved.changes !== 1) throw conflict('not_refundable', 'This order changed while you were refunding it.');
        restock(row.id);
        logEvent(row.id, 'refunded', `${formatINR(row.total_paise)} refunded by ${actor.displayName}${reason ? `: ${reason}` : ''}`);
        audit.record({ actor, action: 'order.refunded', subject: ref, detail: { totalPaise: row.total_paise, reason } });
      })();
      return this.get(actor, ref);
    },

    latestFor(actor, { status, paymentFailed } = {}) {
      return this.list(actor, { mine: true, status, paymentFailed, limit: 1 })[0] ?? null;
    },

    canSeeAll: (actor) => canAny(actor, ['orders:read:any']),
  };
}
