import { api, ApiError } from '../api.js';
import { h, inr, toast } from '../dom.js';
import { navigate } from '../router.js';
import { refreshCart, state } from '../store.js';
import { glyph } from './glyph.js';

export async function addToCart(product, qty = 1) {
  if (!state.user) return navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
  try {
    await api('/cart/items', { method: 'POST', json: { productId: product.id, qty } });
    await refreshCart();
    toast(`Added ${product.name} to your cart`);
  } catch (err) {
    toast(err instanceof ApiError ? err.message : 'Could not add that item', 'bad');
  }
}

export function tile(product, { onPick } = {}) {
  const low = product.stock > 0 && product.stock <= 15;
  return h('article', { class: 'tile' },
    h('div', { class: 'plate', dataset: { category: product.category } }, glyph(product.slug)),
    h('div', { class: 'tile-body' },
      h('div', { class: 'tile-meta' }, h('span', {}, product.category), low ? h('span', { class: 'low' }, `${product.stock} left`) : null),
      h('h3', {}, product.name),
      h('p', {}, product.blurb),
      h('div', { class: 'tile-foot' },
        h('span', { class: 'price' }, inr(product.pricePaise)),
        product.stock === 0
          ? h('span', { class: 'muted' }, 'Sold out')
          : h('button', { type: 'button', class: 'btn small', onClick: () => addToCart(product) }, 'Add to cart'),
      ),
      onPick ? h('label', { class: 'pick' }, h('input', { type: 'checkbox', onChange: (e) => onPick(product, e.target.checked, e.target) }), `Compare ${product.name}`) : null,
    ),
  );
}
