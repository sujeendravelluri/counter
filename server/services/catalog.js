import { notFound } from '../errors.js';
import { assertCan } from '../security/authz.js';
import { likeEscape } from '../util.js';

const toDTO = (r) => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  category: r.category,
  blurb: r.blurb,
  specs: JSON.parse(r.specs_json),
  pricePaise: r.price_paise,
  stock: r.stock,
});

export function createCatalog({ db, audit }) {
  return {
    list({ q, category, maxPaise, sort } = {}) {
      const where = ['active = 1'];
      const params = [];
      for (const term of (q ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5)) {
        where.push(`(lower(name) LIKE ? ESCAPE '\\' OR lower(blurb) LIKE ? ESCAPE '\\' OR lower(category) LIKE ? ESCAPE '\\')`);
        const like = `%${likeEscape(term)}%`;
        params.push(like, like, like);
      }
      if (category) {
        where.push('lower(category) = lower(?)');
        params.push(category);
      }
      if (Number.isInteger(maxPaise)) {
        where.push('price_paise <= ?');
        params.push(maxPaise);
      }
      const order = { 'price-asc': 'price_paise ASC', 'price-desc': 'price_paise DESC' }[sort] ?? 'id ASC';
      return db.prepare(`SELECT * FROM products WHERE ${where.join(' AND ')} ORDER BY ${order}`).all(...params).map(toDTO);
    },

    byId(id) {
      const row = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(id);
      if (!row) throw notFound('Product');
      return toDTO(row);
    },

    bySlug(slug) {
      const row = db.prepare('SELECT * FROM products WHERE slug = ? AND active = 1').get(String(slug).slice(0, 80));
      if (!row) throw notFound('Product');
      return toDTO(row);
    },

    setPrice(actor, id, pricePaise) {
      assertCan(actor, 'catalog:price');
      return db.transaction(() => {
        const before = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
        if (!before) throw notFound('Product');
        db.prepare('UPDATE products SET price_paise = ? WHERE id = ?').run(pricePaise, id);
        audit.record({
          actor,
          action: 'price.changed',
          subject: before.slug,
          detail: { fromPaise: before.price_paise, toPaise: pricePaise },
        });
        return toDTO(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
      })();
    },
  };
}
