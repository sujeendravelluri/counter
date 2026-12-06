import { ask } from '../components/intent.js';
import { buildSlip, SAMPLE } from '../components/slip.js';
import { tile } from '../components/product.js';
import { api } from '../api.js';
import { h } from '../dom.js';
import { state } from '../store.js';

const REQUESTS = [
  ['Show notebooks under ₹500', 'Search with a price ceiling'],
  ['Why did my payment fail?', 'Reads your latest order'],
  ['Add 2 field notebooks and apply WELCOME10', 'Cart and coupon in one go'],
  ['Compare the brass pen and the steel rollerball', 'Opens a side by side'],
];

const STEPS = [
  ['Read', 'Counter reads the request and picks one action from a fixed list.'],
  ['Check', 'Your role is checked for every step before anything runs.'],
  ['Plan', 'You see the steps. Anything that changes data waits for you to confirm.'],
  ['Run', 'Each step runs against the real shop, retrying a timeout once.'],
  ['Verify', 'The result is read back from the database and written to the audit trail.'],
];

export async function home() {
  const { products } = await api('/products?sort=price-desc');
  const picks = products.slice(0, 3);
  const slip = h('aside', { class: 'slip inline', 'aria-label': 'Example of a plan' });
  slip.replaceChildren(...buildSlip(SAMPLE, { close() {}, run() {}, pick() {} }));

  const node = h('div', {},
    h('section', { class: 'hero' },
      h('div', {},
        h('h1', {}, 'Say what you need. Counter does the clicking.'),
        h('p', { class: 'hero-lede' }, 'A stationery shop where you can type a goal instead of hunting through pages, and see exactly what will happen before it does.'),
        h('div', { class: 'requests' }, REQUESTS.map(([text, hint]) => h('button', { type: 'button', onClick: () => ask(text) }, h('span', { class: 'req-text' }, text), h('span', { class: 'req-hint' }, hint)))),
        h('p', { class: 'requests-note' }, state.user ? 'These run as you, with your permissions.' : 'Searching works as a guest. Sign in to use your cart and orders.'),
      ),
      slip,
    ),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' }, h('h2', {}, 'How a request is handled')),
      h('ol', { class: 'route' }, STEPS.map(([title, text], i) => h('li', {}, h('b', {}, `Step ${i + 1}`), h('h3', {}, title), h('p', {}, text)))),
    ),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' }, h('h2', {}, 'From the shelves'), h('a', { href: '/shop' }, 'See everything')),
      h('div', { class: 'grid' }, picks.map((p) => tile(p))),
    ),
  );
  return { node, title: '' };
}
