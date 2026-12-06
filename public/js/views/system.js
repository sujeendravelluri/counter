import { h } from '../dom.js';

export async function notFound({ error } = {}) {
  const gone = !error || error.status === 404;
  return {
    title: gone ? 'Not found' : 'Something went wrong',
    node: h('div', { class: 'empty' },
      h('h1', {}, gone ? 'Nothing here' : 'Something went wrong'),
      h('p', {}, gone ? 'This page does not exist, or it is not yours to see.' : (error.message ?? 'Try again in a moment.')),
      h('a', { class: 'btn', href: '/' }, 'Back to the shop')),
  };
}
