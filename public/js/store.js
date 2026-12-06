import { api, setCsrf } from './api.js';

export const state = { user: null, meta: null, cartCount: 0, orderRef: null };
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const notify = () => listeners.forEach((fn) => fn());

export const isStaff = () => ['agent', 'admin'].includes(state.user?.role);
export const isAdmin = () => state.user?.role === 'admin';

export function applySession({ user, csrfToken }) {
  state.user = user;
  setCsrf(csrfToken);
  if (!user) state.cartCount = 0;
  notify();
}

export async function refreshCart() {
  if (!state.user) return;
  try {
    state.cartCount = (await api('/cart')).cart.count;
  } catch {
    /* the badge is cosmetic */
  }
  notify();
}

export async function boot() {
  const [meta, session] = await Promise.all([api('/meta'), api('/session')]);
  state.meta = meta;
  applySession(session);
  await refreshCart();
}
