const SVG_NS = 'http://www.w3.org/2000/svg';

/** Builds DOM from data. Children become text nodes, never markup, so user content cannot inject HTML. */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'href') el.setAttribute('href', safeHref(value));
    else if (key === 'value' || key === 'checked' || key === 'disabled' || key === 'selected') el[key] = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}

export function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) if (value != null) el.setAttribute(key, String(value));
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

const safeHref = (value) => (/^(\/(?!\/)|#|\?)/.test(value) ? value : '/');

export const inr = (paise) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: paise % 100 ? 2 : 0 }).format(paise / 100);

export const when = (ms) =>
  new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const dateOnly = (ms) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export const initials = (name) => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();

export const STATUS = {
  pending_payment: ['Awaiting payment', 'warn'],
  paid: ['Paid', 'ok'],
  shipped: ['Shipped', 'ok'],
  cancelled: ['Cancelled', ''],
  refunded: ['Refunded', 'info'],
};

export function statusBadge(status) {
  const [label, tone] = STATUS[status] ?? [status, ''];
  return h('span', { class: `badge ${tone}` }, label);
}

export const FAILURE_TEXT = {
  card_declined: 'Card declined',
  insufficient_funds: 'Insufficient funds',
  expired_card: 'Card expired',
  gateway_timeout: 'Bank timed out',
};

export function toast(text, tone = '') {
  const box = document.getElementById('toasts');
  const el = h('div', { class: `toast ${tone}` }, text);
  box.append(el);
  setTimeout(() => el.remove(), 4200);
}

export const avatar = (user) =>
  user.avatarUrl ? h('img', { class: 'avatar', src: user.avatarUrl, alt: '', width: 32, height: 32 }) : h('span', { class: 'avatar', 'aria-hidden': 'true' }, initials(user.displayName));
