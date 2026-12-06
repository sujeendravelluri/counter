import { conflict, invalid, notFound } from '../errors.js';
import { assertCan } from '../security/authz.js';

export function createCart({ db, coupons }) {
  const ensure = (userId) => db.prepare('INSERT OR IGNORE INTO carts (user_id) VALUES (?)').run(userId);

  function view(actor) {
    const lines = db
      .prepare(
        `SELECT ci.product_id, ci.qty, p.slug, p.name, p.category, p.price_paise, p.stock
         FROM cart_items ci JOIN products p ON p.id = ci.product_id
         WHERE ci.user_id = ? ORDER BY p.id`,
      )
      .all(actor.id);
    const items = lines.map((l) => ({
      productId: l.product_id,
      slug: l.slug,
      name: l.name,
      category: l.category,
      qty: l.qty,
      unitPaise: l.price_paise,
      linePaise: l.price_paise * l.qty,
      stock: l.stock,
    }));
    const subtotalPaise = items.reduce((sum, i) => sum + i.linePaise, 0);
    const code = db.prepare('SELECT coupon_code FROM carts WHERE user_id = ?').get(actor.id)?.coupon_code ?? null;
    let coupon = null;
    let discountPaise = 0;
    if (code) {
      try {
        discountPaise = coupons.preview(code, subtotalPaise, actor.id).discountPaise;
        coupon = { code, valid: true, discountPaise, message: null };
      } catch (err) {
        coupon = { code, valid: false, discountPaise: 0, message: err.message };
      }
    }
    return { items, count: items.reduce((n, i) => n + i.qty, 0), subtotalPaise, coupon, discountPaise, totalPaise: subtotalPaise - discountPaise };
  }

  return {
    view,

    add(actor, productId, qty) {
      assertCan(actor, 'cart:write');
      db.transaction(() => {
        const product = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(productId);
        if (!product) throw notFound('Product');
        const held = db.prepare('SELECT qty FROM cart_items WHERE user_id = ? AND product_id = ?').get(actor.id, productId)?.qty ?? 0;
        const next = held + qty;
        if (next > 10) throw invalid('qty_limit', `You can order at most 10 of ${product.name}.`);
        if (next > product.stock) throw conflict('out_of_stock', `Only ${product.stock} of ${product.name} left.`);
        ensure(actor.id);
        db.prepare(
          `INSERT INTO cart_items (user_id, product_id, qty) VALUES (?, ?, ?)
           ON CONFLICT (user_id, product_id) DO UPDATE SET qty = excluded.qty`,
        ).run(actor.id, productId, next);
      })();
      return view(actor);
    },

    setQty(actor, productId, qty) {
      assertCan(actor, 'cart:write');
      const product = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(productId);
      if (!product) throw notFound('Product');
      if (qty > product.stock) throw conflict('out_of_stock', `Only ${product.stock} of ${product.name} left.`);
      const changed = db.prepare('UPDATE cart_items SET qty = ? WHERE user_id = ? AND product_id = ?').run(qty, actor.id, productId);
      if (!changed.changes) throw notFound('Cart item');
      return view(actor);
    },

    remove(actor, productId) {
      assertCan(actor, 'cart:write');
      db.prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?').run(actor.id, productId);
      return view(actor);
    },

    applyCoupon(actor, code) {
      assertCan(actor, 'cart:write');
      const current = view(actor);
      const { coupon } = coupons.preview(code, current.subtotalPaise, actor.id);
      ensure(actor.id);
      db.prepare('UPDATE carts SET coupon_code = ? WHERE user_id = ?').run(coupon.code, actor.id);
      return view(actor);
    },

    clearCoupon(actor) {
      assertCan(actor, 'cart:write');
      db.prepare('UPDATE carts SET coupon_code = NULL WHERE user_id = ?').run(actor.id);
      return view(actor);
    },
  };
}
