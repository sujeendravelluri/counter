import { api, ApiError } from '../api.js';
import { h, inr, toast } from '../dom.js';
import { navigate } from '../router.js';
import { refreshCart, state } from '../store.js';

export async function cart() {
  const node = h('div', {});
  let busy = false;
  let key = crypto.randomUUID();

  async function load() {
    const { cart: c } = await api('/cart');
    draw(c);
  }
  const act = (fn, okText) => async () => {
    if (busy) return;
    busy = true;
    try {
      const res = await fn();
      if (okText) toast(okText);
      draw(res?.cart ?? (await api('/cart')).cart);
      await refreshCart();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'That did not work', 'bad');
    } finally {
      busy = false;
    }
  };

  function draw(c) {
    if (!c.items.length) {
      node.replaceChildren(h('div', { class: 'page-head' }, h('h1', {}, 'Cart')), h('div', { class: 'empty' }, h('p', {}, 'Your cart is empty.'), h('a', { class: 'btn', href: '/shop' }, 'Browse the shop')));
      return;
    }
    const couponInput = h('input', { id: 'coupon', name: 'code', maxlength: 24, autocomplete: 'off', placeholder: 'Coupon code' });
    const rows = c.items.map((i) => h('tr', {},
      h('td', {}, h('a', { href: `/shop?q=${encodeURIComponent(i.name)}` }, i.name), i.qty > i.stock ? h('div', { class: 'form-error' }, `Only ${i.stock} in stock`) : null),
      h('td', { class: 'r num' }, inr(i.unitPaise)),
      h('td', { class: 'r' }, h('div', { class: 'price-edit' },
        h('button', { type: 'button', class: 'btn quiet small', 'aria-label': `One fewer ${i.name}`, onClick: act(() => (i.qty > 1 ? api(`/cart/items/${i.productId}`, { method: 'PATCH', json: { qty: i.qty - 1 } }) : api(`/cart/items/${i.productId}`, { method: 'DELETE' }))) }, '−'),
        h('span', { class: 'num', 'aria-live': 'polite' }, String(i.qty)),
        h('button', { type: 'button', class: 'btn quiet small', 'aria-label': `One more ${i.name}`, disabled: i.qty >= Math.min(state.meta.maxQty, i.stock), onClick: act(() => api(`/cart/items/${i.productId}`, { method: 'PATCH', json: { qty: i.qty + 1 } })) }, '+'),
      )),
      h('td', { class: 'r num' }, inr(i.linePaise)),
      h('td', { class: 'r' }, h('button', { type: 'button', class: 'link-btn', onClick: act(() => api(`/cart/items/${i.productId}`, { method: 'DELETE' }), `Removed ${i.name}`) }, 'Remove')),
    ));

    const summary = h('aside', { class: 'summary', 'aria-label': 'Order summary' },
      h('h2', {}, 'Summary'),
      h('form', { class: 'form', onSubmit: (e) => { e.preventDefault(); const code = couponInput.value.trim(); if (code) act(() => api('/cart/coupon', { method: 'POST', json: { code } }), 'Coupon applied')(); } },
        h('div', { class: 'field' }, h('label', { for: 'coupon' }, 'Coupon'), couponInput),
        h('button', { class: 'btn quiet', type: 'submit' }, 'Apply coupon')),
      c.coupon ? h('p', { class: c.coupon.valid ? '' : 'form-error' }, c.coupon.valid ? `${c.coupon.code} applied. ` : `${c.coupon.code}: ${c.coupon.message} `, h('button', { type: 'button', class: 'link-btn', onClick: act(() => api('/cart/coupon', { method: 'DELETE' })) }, 'Remove')) : null,
      h('dl', {},
        h('div', {}, h('dt', {}, 'Subtotal'), h('dd', {}, inr(c.subtotalPaise))),
        c.discountPaise ? h('div', {}, h('dt', {}, 'Discount'), h('dd', {}, `−${inr(c.discountPaise)}`)) : null,
        h('div', { class: 'total' }, h('dt', {}, 'Total'), h('dd', {}, inr(c.totalPaise))),
      ),
      h('button', { type: 'button', class: 'btn primary', onClick: async () => {
        if (busy) return;
        busy = true;
        try {
          const { order } = await api('/orders', { method: 'POST', json: { idempotencyKey: key } });
          key = crypto.randomUUID();
          await refreshCart();
          navigate(`/orders/${order.id}`);
        } catch (err) {
          toast(err instanceof ApiError ? err.message : 'Could not place the order', 'bad');
        } finally {
          busy = false;
        }
      } }, 'Place order'),
      h('p', { class: 'muted' }, 'You pay on the next screen. The server recalculates every price.'),
    );

    node.replaceChildren(
      h('div', { class: 'page-head' }, h('h1', {}, 'Cart')),
      h('div', { class: 'cols' },
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Item'), h('th', { class: 'r' }, 'Price'), h('th', { class: 'r' }, 'Qty'), h('th', { class: 'r' }, 'Total'), h('th', {}, h('span', { class: 'sr-only' }, 'Actions')))),
          h('tbody', {}, rows))),
        summary,
      ),
    );
  }
  await load();
  return { node, title: 'Cart' };
}
