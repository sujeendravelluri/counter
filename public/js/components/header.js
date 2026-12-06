import { api } from '../api.js';
import { avatar, h, svg, toast } from '../dom.js';
import { navigate, onRoute } from '../router.js';
import { applySession, isStaff, onChange, state } from '../store.js';
import { askForm } from './intent.js';


function brandMark() {
  return svg('svg', { viewBox: '0 0 32 32', class: 'brand-mark', 'aria-hidden': 'true' },
    svg('rect', { width: 32, height: 32, rx: 6, fill: '#17203a' }),
    svg('path', { d: 'M8 21h16M10 21V12h12v9M13 12V9h6v3', fill: 'none', stroke: '#fbfcfe', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
}

export function mountChrome() {
  const top = document.getElementById('top');
  const foot = document.getElementById('foot');
  const ask = askForm();
  const nav = h('nav', { class: 'nav', 'aria-label': 'Main' });
  const who = h('div', { class: 'who' });

  async function signOut() {
    applySession(await api('/auth/logout', { method: 'POST' }));
    toast('Signed out');
    navigate('/');
  }

  function paint() {
    const here = location.pathname;
    const link = (href, text, match = href) => h('a', { href, ...(here === match || (match !== '/' && here.startsWith(`${match}/`)) ? { 'aria-current': 'page' } : {}) }, text);
    nav.replaceChildren(link('/shop', 'Shop'), ...(state.user ? [link('/orders', 'Orders')] : []), ...(isStaff() ? [link('/admin', 'Console')] : []));
    who.replaceChildren(
      ...(state.user
        ? [
            h('a', { class: 'cart-link', href: '/cart', 'aria-label': `Cart, ${state.cartCount} items` }, 'Cart', h('span', { class: 'cart-count' }, String(state.cartCount))),
            h('a', { href: '/account', 'aria-label': 'Your account', class: 'cart-link' }, avatar(state.user)),
            h('button', { type: 'button', class: 'link-btn', onClick: signOut }, 'Sign out'),
          ]
        : [h('a', { href: '/login' }, 'Sign in'), h('a', { class: 'btn small', href: '/signup' }, 'Create account')]),
    );
  }

  top.replaceChildren(h('div', { class: 'wrap' }, h('div', { class: 'top-row' }, h('a', { class: 'brand', href: '/' }, brandMark(), 'Counter'), nav, who), ask));
  foot.replaceChildren(
    h('div', { class: 'wrap' },
      h('p', {}, 'Counter is a hackathon build of a stationery shop with an intent-based interface. Payments use a sandbox provider.'),
      h('p', {}, 'Prices in rupees, inclusive of tax.'),
    ),
  );
  onChange(paint);
  onRoute(paint);
  paint();
}
