import { api, ApiError } from '../api.js';
import { causeBars, revenueChart } from '../components/chart.js';
import { FAILURE_TEXT, h, inr, statusBadge, toast, when } from '../dom.js';
import { navigate } from '../router.js';
import { isAdmin, isStaff, state } from '../store.js';

const DAY = 86_400_000;
const IST = 330 * 60_000;
const isoDay = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
const asDay = (v, fallback) => {
  if (!v) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  return Number.isFinite(Number(v)) ? isoDay(Number(v)) : fallback;
};
const dayStartMs = (iso) => Date.parse(`${iso}T00:00:00+05:30`);

function stats(items) {
  return h('dl', { class: 'stats' }, items.map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value))));
}

async function overview() {
  const o = await api('/admin/overview');
  return h('div', { class: 'stack' },
    stats([['Orders today', String(o.today.orders)], ['Gross today', inr(o.today.grossPaise)], ['Awaiting payment', String(o.pending)], ['Failed payments today', String(o.today.failedAttempts)]]),
    o.failures.total ? h('section', {}, h('h2', {}, 'Why payments failed today'), causeBars(o.failures.byCode, (c) => FAILURE_TEXT[c] ?? c), h('p', { class: 'legend-note' }, h('a', { href: '/admin?view=payments' }, 'See the failed attempts'))) : h('p', { class: 'muted' }, 'No failed payments so far today.'),
  );
}

async function orders(query) {
  const qs = new URLSearchParams();
  for (const k of ['status', 'failed', 'from', 'to']) if (query.get(k)) qs.set(k, query.get(k));
  const { orders: list } = await api(`/orders?${qs}`);
  return h('div', { class: 'stack' },
    h('nav', { class: 'tabs', 'aria-label': 'Order status' }, [['', 'All'], ['pending_payment', 'Awaiting payment'], ['paid', 'Paid'], ['refunded', 'Refunded']].map(([v, l]) => h('a', { href: `/admin?view=orders${v ? `&status=${v}` : ''}`, ...((query.get('status') ?? '') === v && query.get('failed') !== '1' ? { 'aria-current': 'page' } : {}) }, l))),
    list.length
      ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, ['Order', 'Customer', 'Placed', 'Status'].map((t) => h('th', {}, t)), h('th', { class: 'r' }, 'Total'))),
          h('tbody', {}, list.map((o) => h('tr', {}, h('td', {}, h('a', { class: 'num', href: `/orders/${o.id}` }, o.id)), h('td', {}, o.customer), h('td', {}, when(o.createdAt)), h('td', {}, statusBadge(o.status)), h('td', { class: 'r num' }, inr(o.totalPaise)))))))
      : h('div', { class: 'empty' }, h('p', {}, 'No orders in this view.')),
  );
}

async function payments(query) {
  const f = query.get('from');
  const t = query.get('to');
  const { total, byCode, recent } = await api(`/admin/payments/failures${f && t ? `?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}` : ''}`);
  return h('div', { class: 'stack' },
    h('p', { class: 'muted' }, f && t ? `Failed attempts from ${when(Number(f))} to ${when(Number(t))}.` : 'Failed attempts since midnight, India time.'),
    total ? h('section', {}, h('h2', {}, `${total} failed attempt${total === 1 ? '' : 's'}`), causeBars(byCode, (c) => FAILURE_TEXT[c] ?? c)) : h('div', { class: 'empty' }, h('p', {}, 'No failed payments in this window.')),
    recent.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['When', 'Order', 'Customer', 'Method', 'Reason', 'Outcome'].map((x) => h('th', {}, x)), h('th', { class: 'r' }, 'Amount'))),
      h('tbody', {}, recent.map((r) => h('tr', {}, h('td', {}, when(r.at)), h('td', {}, h('a', { class: 'num', href: `/orders/${r.orderRef}` }, r.orderRef)), h('td', {}, r.customer), h('td', {}, r.methodLabel), h('td', {}, FAILURE_TEXT[r.code] ?? r.code), h('td', {}, r.recovered ? h('span', { class: 'badge ok' }, 'Paid later') : h('span', { class: 'badge warn' }, 'Still open')), h('td', { class: 'r num' }, inr(r.amountPaise))))))) : null,
  );
}

async function reports(query) {
  if (!state.user || !['admin', 'agent'].includes(state.user.role)) throw new ApiError(403, null);
  const today = isoDay(Date.now());
  const from = asDay(query.get('from'), isoDay(Date.now() - 29 * DAY));
  const to = asDay(query.get('to'), today);
  const r = await api(`/reports/revenue?from=${from}&to=${to}`);
  const t = r.totals;
  const form = h('form', { class: 'range', onSubmit: (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    navigate(`/admin?view=reports&from=${f.get('from')}&to=${f.get('to')}`);
  } },
    h('div', { class: 'field' }, h('label', { for: 'r-from' }, 'From'), h('input', { id: 'r-from', name: 'from', type: 'date', value: from, max: today })),
    h('div', { class: 'field' }, h('label', { for: 'r-to' }, 'To'), h('input', { id: 'r-to', name: 'to', type: 'date', value: to, max: today })),
    h('button', { class: 'btn', type: 'submit' }, 'Update'),
    h('a', { class: 'btn quiet', href: `/api/reports/revenue.csv?from=${from}&to=${to}`, download: 'revenue.csv' }, 'Download CSV'));
  const cats = r.categories.length ? h('section', {}, h('h2', {}, 'By category'), h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Category'), h('th', { class: 'r' }, 'Gross'))),
    h('tbody', {}, r.categories.map((c) => h('tr', {}, h('td', {}, c.category), h('td', { class: 'r num' }, inr(c.grossPaise)))))))) : null;
  return h('div', { class: 'stack' }, form,
    stats([['Gross', inr(t.grossPaise)], ['Refunds', inr(t.refundsPaise)], ['Orders', String(t.orders)], ['Failed payments', `${Math.round(t.failureRate * 100)}%`]]),
    revenueChart(r.daily), cats);
}

async function pricing() {
  if (!isAdmin()) throw new ApiError(403, null);
  const { products } = await api('/products');
  return h('div', { class: 'stack' },
    h('p', { class: 'muted' }, 'Changes apply to new carts and orders. Existing orders keep the price they were placed at. Every change is audited.'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Product'), h('th', {}, 'Category'), h('th', { class: 'r' }, 'Price (₹)'))),
      h('tbody', {}, products.map((p) => {
        const input = h('input', { type: 'number', min: 1, max: 100000, step: 1, value: String(p.pricePaise / 100), 'aria-label': `Price for ${p.name}` });
        return h('tr', {}, h('td', {}, p.name), h('td', {}, p.category), h('td', { class: 'r' }, h('form', { class: 'price-edit', onSubmit: async (e) => {
          e.preventDefault();
          try {
            const rupees = Number(input.value);
            const res = await api(`/admin/products/${p.id}/price`, { method: 'PATCH', json: { pricePaise: Math.round(rupees * 100) } });
            toast(`${res.product.name} is now ${inr(res.product.pricePaise)}`);
          } catch (err) {
            toast(err instanceof ApiError ? err.message : 'Could not change the price', 'bad');
          }
        } }, input, h('button', { class: 'btn small', type: 'submit' }, 'Save'))));
      })))));
}

async function audit() {
  const { entries, scope } = await api('/audit?limit=100');
  const status = h('span', { class: 'muted', role: 'status' });
  return h('div', { class: 'stack' },
    h('div', { class: 'verdict' },
      h('p', { class: 'muted' }, scope === 'all' ? 'Every recorded action. Each row is chained to the one before it.' : 'Your own recorded actions.'),
      isAdmin() ? h('button', { type: 'button', class: 'btn quiet small', onClick: async () => {
        status.textContent = 'Checking the chain';
        const v = await api('/audit/verify');
        status.textContent = v.ok ? `Chain intact across ${v.checked} entries.` : `Chain broken at entry ${v.brokenAt}.`;
      } }, 'Verify chain') : null, status),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['When', 'Who', 'Action', 'Subject', 'Outcome', 'Plan'].map((x) => h('th', {}, x)))),
      h('tbody', {}, entries.map((e) => h('tr', {}, h('td', {}, when(e.at)), h('td', {}, `${e.actor} (${e.role})`), h('td', { class: 'num' }, e.action), h('td', { class: 'num' }, e.subject ?? ''), h('td', {}, h('span', { class: `badge ${e.outcome === 'ok' ? 'ok' : e.outcome === 'denied' ? 'bad' : 'warn'}` }, e.outcome)), h('td', { class: 'num' }, e.planId ?? '')))))),
  );
}

const VIEWS = { overview, orders, payments, reports, pricing, audit };
const LABEL = { overview: 'Overview', orders: 'Orders', payments: 'Payments', reports: 'Reports', pricing: 'Pricing', audit: 'Audit' };

export async function admin({ query }) {
  if (!isStaff()) throw new ApiError(403, null);
  const view = VIEWS[query.get('view')] ? query.get('view') : 'overview';
  const tabs = Object.keys(VIEWS).filter((v) => v !== 'pricing' || isAdmin());
  const body = await VIEWS[view](query);
  const node = h('div', {},
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Console'), h('p', {}, `Signed in as ${state.user.displayName}, ${state.user.role}.`))),
    h('nav', { class: 'tabs', 'aria-label': 'Console sections' }, tabs.map((v) => h('a', { href: `/admin?view=${v}`, ...(v === view ? { 'aria-current': 'page' } : {}) }, LABEL[v]))),
    h('div', { class: 'section' }, body),
  );
  return { node, title: LABEL[view] };
}
