import { api, ApiError } from '../api.js';
import { FAILURE_TEXT, h, inr, statusBadge, toast, when } from '../dom.js';
import { navigate } from '../router.js';
import { isStaff, state } from '../store.js';

const FILTERS = [['', 'All'], ['pending_payment', 'Awaiting payment'], ['paid', 'Paid'], ['cancelled', 'Cancelled'], ['refunded', 'Refunded']];

export async function ordersList({ query }) {
  const status = query.get('status') ?? '';
  const failed = query.get('failed') === '1';
  const qs = new URLSearchParams();
  if (status) qs.set('status', status);
  if (failed) qs.set('failed', '1');
  if (query.get('from') && query.get('to')) {
    qs.set('from', query.get('from'));
    qs.set('to', query.get('to'));
  }
  if (isStaff() && query.get('mine') === '1') qs.set('mine', '1');
  const { orders } = await api(`/orders?${qs}`);

  const tab = (value, label) => {
    const next = new URLSearchParams(query);
    if (value) next.set('status', value);
    else next.delete('status');
    return h('a', { href: `/orders?${next}`, ...((status === value && !failed) || (!value && !status) ? { 'aria-current': 'page' } : {}) }, label);
  };

  const node = h('div', {},
    h('div', { class: 'page-head' },
      h('div', {}, h('h1', {}, isStaff() && query.get('mine') !== '1' ? 'All orders' : 'Your orders'),
        failed ? h('p', {}, 'Showing orders with at least one failed payment attempt.', ' ', h('a', { href: '/orders' }, 'Clear')) : null)),
    h('nav', { class: 'tabs', 'aria-label': 'Filter by status' }, FILTERS.map(([v, l]) => tab(v, l))),
    orders.length
      ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Order'), isStaff() ? h('th', {}, 'Customer') : null, h('th', {}, 'Placed'), h('th', {}, 'Status'), h('th', { class: 'r' }, 'Items'), h('th', { class: 'r' }, 'Total'))),
          h('tbody', {}, orders.map((o) => h('tr', {},
            h('td', {}, h('a', { href: `/orders/${o.id}`, class: 'num' }, o.id)),
            isStaff() ? h('td', {}, o.customer) : null,
            h('td', {}, when(o.createdAt)),
            h('td', {}, statusBadge(o.status)),
            h('td', { class: 'r num' }, String(o.itemCount)),
            h('td', { class: 'r num' }, inr(o.totalPaise)))))))
      : h('div', { class: 'empty' }, h('p', {}, 'No orders match this view.'), h('a', { class: 'btn', href: '/shop' }, 'Browse the shop')),
  );
  return { node, title: 'Orders' };
}

export async function orderDetail({ params }) {
  state.orderRef = params.ref;
  const node = h('div', {});
  let method = state.meta.paymentMethods[0].id;
  let busy = false;

  async function load() {
    const { order } = await api(`/orders/${encodeURIComponent(params.ref)}`);
    draw(order);
  }
  async function act(fn, ok) {
    if (busy) return;
    busy = true;
    try {
      const res = await fn();
      if (ok) toast(ok(res), res?.attempt?.status === 'failed' ? 'bad' : '');
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'That did not work', 'bad');
    } finally {
      busy = false;
    }
  }

  function draw(o) {
    const payable = o.status === 'pending_payment';
    const canRefund = ['paid', 'shipped'].includes(o.status) && isStaff();
    const payBox = payable
      ? h('form', { class: 'form', onSubmit: (e) => {
          e.preventDefault();
          act(() => api(`/orders/${o.id}/pay`, { method: 'POST', json: { method } }), (r) => (r.attempt.status === 'failed' ? `Payment failed: ${r.attempt.failureMessage}` : r.attempt.status === 'processing' ? 'Payment is processing' : 'Payment received'));
        } },
        h('fieldset', { class: 'methods' }, h('legend', {}, 'Payment method (sandbox)'),
          state.meta.paymentMethods.map((m) => h('label', { class: 'method' }, h('input', { type: 'radio', name: 'method', value: m.id, checked: m.id === method, onChange: () => { method = m.id; } }), h('span', {}, m.label, h('small', {}, m.hint))))),
        h('button', { class: 'btn primary', type: 'submit' }, `Pay ${inr(o.totalPaise)}`),
        h('button', { class: 'btn quiet', type: 'button', onClick: () => act(() => api(`/orders/${o.id}/cancel`, { method: 'POST' }), () => 'Order cancelled') }, 'Cancel order'))
      : null;

    node.replaceChildren(
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', { class: 'num' }, o.id), h('p', {}, `Placed ${when(o.createdAt)} by ${o.customer}`)),
        h('div', { class: 'verdict' }, statusBadge(o.status), canRefund ? h('button', { type: 'button', class: 'btn quiet small', onClick: () => act(() => api(`/orders/${o.id}/refund`, { method: 'POST', json: {} }), () => 'Order refunded') }, 'Refund') : null)),
      h('div', { class: 'cols' },
        h('div', { class: 'stack' },
          h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
            h('thead', {}, h('tr', {}, h('th', {}, 'Item'), h('th', { class: 'r' }, 'Price'), h('th', { class: 'r' }, 'Qty'), h('th', { class: 'r' }, 'Total'))),
            h('tbody', {}, o.items.map((i) => h('tr', {}, h('td', {}, i.name), h('td', { class: 'r num' }, inr(i.unitPaise)), h('td', { class: 'r num' }, String(i.qty)), h('td', { class: 'r num' }, inr(i.linePaise))))))),
          h('section', {}, h('h2', {}, 'History'),
            h('ol', { class: 'timeline' }, o.events.map((e) => h('li', { dataset: { kind: e.kind } }, h('time', {}, when(e.at)), e.detail)))),
          o.attempts.length ? h('section', {}, h('h2', {}, 'Payment attempts'),
            h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
              h('thead', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Method'), h('th', {}, 'Result'), h('th', { class: 'r' }, 'Amount'))),
              h('tbody', {}, o.attempts.map((a) => h('tr', {}, h('td', {}, when(a.createdAt)), h('td', {}, a.methodLabel),
                h('td', {}, h('span', { class: `badge ${a.status === 'succeeded' ? 'ok' : a.status === 'failed' ? 'bad' : 'warn'}` }, a.status === 'failed' ? (FAILURE_TEXT[a.failureCode] ?? 'Failed') : a.status)),
                h('td', { class: 'r num' }, inr(a.amountPaise)))))))) : null),
        h('aside', { class: 'summary', 'aria-label': 'Order totals' },
          h('h2', {}, 'Totals'),
          h('dl', {},
            h('div', {}, h('dt', {}, 'Subtotal'), h('dd', {}, inr(o.subtotalPaise))),
            o.discountPaise ? h('div', {}, h('dt', {}, o.couponCode ? `Coupon ${o.couponCode}` : 'Discount'), h('dd', {}, `−${inr(o.discountPaise)}`)) : null,
            h('div', { class: 'total' }, h('dt', {}, 'Total'), h('dd', {}, inr(o.totalPaise)))),
          payBox,
          h('p', { class: 'muted' }, 'Try the ask bar: “Why did my payment fail?”'))),
    );
  }
  await load();
  return { node, title: params.ref };
}
