import { conflict, invalid } from '../errors.js';
import { formatINR } from '../util.js';

export function createCoupons({ db, audit }) {
  const byCode = db.prepare('SELECT * FROM coupons WHERE code = ?');
  const usedBy = db.prepare('SELECT 1 FROM coupon_redemptions WHERE coupon_id = ? AND user_id = ?');

  function check(code, subtotalPaise, userId) {
    const coupon = byCode.get(String(code).slice(0, 24));
    if (!coupon) throw invalid('coupon_invalid', 'That code is not valid.');
    if (coupon.expires_at && coupon.expires_at <= Date.now()) throw invalid('coupon_expired', `${coupon.code} has expired.`);
    if (coupon.redeemed_count >= coupon.max_redemptions) throw invalid('coupon_exhausted', `${coupon.code} has been fully redeemed.`);
    if (usedBy.get(coupon.id, userId)) throw invalid('coupon_used', `You have already used ${coupon.code}.`);
    if (subtotalPaise < coupon.min_subtotal_paise) {
      throw invalid('coupon_minimum', `${coupon.code} needs a cart of at least ${formatINR(coupon.min_subtotal_paise)}.`);
    }
    const raw = coupon.percent_off ? Math.floor((subtotalPaise * coupon.percent_off) / 100) : coupon.flat_off_paise;
    const discount = Math.max(0, Math.min(raw, subtotalPaise - 100));
    return { coupon, discountPaise: discount };
  }

  return {
    /** Read-only validation used by the cart. Nothing is consumed here. */
    preview: check,

    /**
     * Consumes one redemption. The guarded UPDATE enforces the global cap and the primary key enforces
     * one-per-customer, so concurrent callers cannot exceed either. Call inside the order transaction.
     */
    redeem({ code, userId, orderId, subtotalPaise }) {
      const { coupon, discountPaise } = check(code, subtotalPaise, userId);
      const taken = db
        .prepare(
          `UPDATE coupons SET redeemed_count = redeemed_count + 1
           WHERE id = ? AND redeemed_count < max_redemptions AND (expires_at IS NULL OR expires_at > ?)`,
        )
        .run(coupon.id, Date.now());
      if (taken.changes !== 1) throw conflict('coupon_exhausted', `${coupon.code} has been fully redeemed.`);
      try {
        db.prepare('INSERT INTO coupon_redemptions (coupon_id, user_id, order_id, created_at) VALUES (?, ?, ?, ?)')
          .run(coupon.id, userId, orderId, Date.now());
      } catch (err) {
        if (String(err.code).startsWith('SQLITE_CONSTRAINT')) throw conflict('coupon_used', `You have already used ${coupon.code}.`);
        throw err;
      }
      return { code: coupon.code, discountPaise };
    },

    release(orderId) {
      const row = db.prepare('SELECT coupon_id FROM coupon_redemptions WHERE order_id = ?').get(orderId);
      if (!row) return;
      db.prepare('DELETE FROM coupon_redemptions WHERE order_id = ?').run(orderId);
      db.prepare('UPDATE coupons SET redeemed_count = redeemed_count - 1 WHERE id = ? AND redeemed_count > 0').run(row.coupon_id);
    },
  };
}
