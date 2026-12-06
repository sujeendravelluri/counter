import { api } from '../api.js';
import { addToCart } from '../components/product.js';
import { h, inr } from '../dom.js';

export async function compare({ query }) {
  const slugs = [...new Set((query.get('p') ?? '').split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 3);
  const found = (await Promise.all(slugs.map((s) => api(`/products/${encodeURIComponent(s)}`).then((r) => r.product).catch(() => null)))).filter(Boolean);
  if (found.length < 2) {
    return { title: 'Compare', node: h('div', { class: 'empty' }, h('h1', {}, 'Compare'), h('p', {}, 'Choose two or three products from the shop to compare them.'), h('a', { class: 'btn', href: '/shop' }, 'Go to the shop')) };
  }
  const specKeys = [...new Set(found.flatMap((p) => Object.keys(p.specs)))];
  const cheapest = Math.min(...found.map((p) => p.pricePaise));
  const row = (label, cell) => h('tr', {}, h('th', { scope: 'row' }, label), found.map((p) => h('td', {}, cell(p))));
  const node = h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Compare')),
    h('div', { class: 'table-wrap' },
      h('table', { class: 'table compare' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), found.map((p) => h('th', { scope: 'col' }, h('a', { href: `/shop?q=${encodeURIComponent(p.name)}` }, p.name))))),
        h('tbody', {},
          row('Price', (p) => h('span', {}, h('span', { class: 'price' }, inr(p.pricePaise)), p.pricePaise === cheapest ? h('span', { class: 'badge ok' }, 'Lowest') : null)),
          row('Category', (p) => p.category),
          row('In stock', (p) => (p.stock ? `${p.stock} units` : 'Sold out')),
          specKeys.map((k) => row(k, (p) => String(p.specs[k] ?? 'Not listed'))),
          row('', (p) => (p.stock ? h('button', { type: 'button', class: 'btn small', onClick: () => addToCart(p) }, 'Add to cart') : null)),
        ),
      ),
    ),
  );
  return { node, title: 'Compare' };
}
