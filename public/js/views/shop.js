import { api } from '../api.js';
import { tile } from '../components/product.js';
import { h, toast } from '../dom.js';
import { navigate } from '../router.js';
import { state } from '../store.js';

export async function shop({ query }) {
  const q = query.get('q') ?? '';
  const category = query.get('category') ?? '';
  const max = query.get('max') ?? '';
  const sort = query.get('sort') ?? '';
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries({ q, category, max, sort })) if (v) qs.set(k, v);
  const { products } = await api(`/products?${qs}`);
  const picked = new Map();

  const bar = h('div', { class: 'compare-bar', hidden: true });
  const paintBar = () => {
    bar.hidden = picked.size === 0;
    bar.replaceChildren(
      h('span', {}, `${picked.size} selected${picked.size < 2 ? '. Pick at least 2 to compare.' : ''}`),
      h('button', { type: 'button', class: 'btn small', disabled: picked.size < 2, onClick: () => navigate(`/compare?p=${[...picked.keys()].join(',')}`) }, 'Compare'),
    );
  };
  const onPick = (p, on, box) => {
    if (on && picked.size >= 3) {
      box.checked = false;
      toast('Compare up to 3 products at a time', 'bad');
      return;
    }
    if (on) picked.set(p.slug, p);
    else picked.delete(p.slug);
    paintBar();
  };

  const form = h('form', { class: 'filters', role: 'search', onSubmit: (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const next = new URLSearchParams();
    for (const [k, v] of f) if (String(v).trim()) next.set(k, String(v).trim());
    navigate(`/shop?${next}`);
  } },
    h('div', { class: 'field' }, h('label', { for: 'f-q' }, 'Search'), h('input', { id: 'f-q', name: 'q', value: q, maxlength: 60 })),
    h('div', { class: 'field' }, h('label', { for: 'f-c' }, 'Category'),
      h('select', { id: 'f-c', name: 'category' }, h('option', { value: '' }, 'All'), state.meta.categories.map((c) => h('option', { value: c, selected: c === category }, c)))),
    h('div', { class: 'field' }, h('label', { for: 'f-m' }, 'Up to (₹)'), h('input', { id: 'f-m', name: 'max', type: 'number', min: 1, max: 100000, inputmode: 'numeric', value: max })),
    h('div', { class: 'field' }, h('label', { for: 'f-s' }, 'Sort'),
      h('select', { id: 'f-s', name: 'sort' }, h('option', { value: '' }, 'Featured'), h('option', { value: 'price-asc', selected: sort === 'price-asc' }, 'Price, low to high'), h('option', { value: 'price-desc', selected: sort === 'price-desc' }, 'Price, high to low'))),
    h('button', { class: 'btn', type: 'submit' }, 'Apply'),
  );

  const grid = h('div', { class: 'grid' }, products.map((p) => tile(p, { onPick })));
  const node = h('div', {},
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Shop'), h('p', {}, `${products.length} item${products.length === 1 ? '' : 's'}${q ? ` matching “${q}”` : ''}.`))),
    form,
    products.length ? grid : h('div', { class: 'empty' }, h('p', {}, 'Nothing matches those filters.'), h('a', { class: 'btn quiet', href: '/shop' }, 'Clear filters')),
    bar,
  );
  return { node, title: 'Shop' };
}
