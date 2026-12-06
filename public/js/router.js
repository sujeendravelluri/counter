import { ApiError } from './api.js';
import { state } from './store.js';

const table = [];
let outlet;
let ticket = 0;
let first = true;
let notFoundView;
const afterRender = new Set();

export const onRoute = (fn) => afterRender.add(fn);

export function route(pattern, load) {
  const keys = [];
  const source = pattern.replace(/:([a-z]+)/g, (_, key) => {
    keys.push(key);
    return '([^/]+)';
  });
  table.push({ re: new RegExp(`^${source}/?$`), keys, load });
}

export async function navigate(to, { replace = false } = {}) {
  const url = new URL(to, location.origin);
  if (url.origin !== location.origin) return;
  history[replace ? 'replaceState' : 'pushState']({}, '', url.pathname + url.search);
  await render();
}

async function render() {
  const mine = ++ticket;
  state.orderRef = null;
  const url = new URL(location.href);
  const hit = table.map((r) => ({ r, m: r.re.exec(url.pathname) })).find((x) => x.m);
  const ctx = { path: url.pathname, query: url.searchParams, params: {} };
  hit?.r.keys.forEach((k, i) => {
    ctx.params[k] = decodeURIComponent(hit.m[i + 1]);
  });
  let view;
  try {
    view = hit ? await hit.r.load(ctx) : await notFoundView(ctx);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return navigate(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, { replace: true });
    view = await notFoundView({ ...ctx, error: err });
  }
  if (mine !== ticket) return;
  outlet.replaceChildren(view.node);
  document.title = view.title ? `${view.title} | Counter` : 'Counter';
  afterRender.forEach((fn) => fn(url));
  if (!first) {
    window.scrollTo(0, 0);
    outlet.focus({ preventScroll: true });
  }
  first = false;
}

export function start(el, notFound) {
  outlet = el;
  notFoundView = notFound;
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const a = event.target.closest('a[href]');
    if (!a || a.target || a.hasAttribute('download') || a.origin !== location.origin) return;
    if (a.pathname.startsWith('/api/') || a.pathname.startsWith('/media/')) return;
    event.preventDefault();
    navigate(a.pathname + a.search);
  });
  window.addEventListener('popstate', render);
  return render();
}
