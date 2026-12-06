import { api, ApiError } from '../api.js';
import { h, toast } from '../dom.js';
import { navigate } from '../router.js';
import { applySession, refreshCart, state } from '../store.js';

const DEMO = [
  ['maya@counter.test', 'Customer'],
  ['agent@counter.test', 'Support agent'],
  ['admin@counter.test', 'Admin'],
];

function safeNext(raw) {
  return raw && /^\/(?!\/)[\w\-./?=&%,]*$/.test(raw) ? raw : '/';
}

function field(id, label, props = {}, help) {
  return h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, name: id, required: true, ...props }), help ? h('small', { id: `${id}-help`, class: 'muted' }, help) : null);
}

function authForm(mode, next) {
  const signup = mode === 'signup';
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const submit = h('button', { class: 'btn primary', type: 'submit' }, signup ? 'Create account' : 'Sign in');
  const form = h('form', { class: 'form', novalidate: true, onSubmit: async (e) => {
    e.preventDefault();
    error.hidden = true;
    submit.disabled = true;
    const f = Object.fromEntries(new FormData(form));
    try {
      const body = signup ? { email: f.email, displayName: f.displayName, password: f.password } : { email: f.email, password: f.password };
      const res = await api(`/auth/${mode}`, { method: 'POST', json: body });
      applySession(res);
      await refreshCart();
      toast(signup ? 'Account created' : 'Signed in');
      navigate(next, { replace: true });
    } catch (err) {
      error.textContent = err instanceof ApiError ? err.message + (err.retryAfter ? ` Try again in ${Math.ceil(err.retryAfter / 60)} min.` : '') : 'Could not reach the server.';
      error.hidden = false;
    } finally {
      submit.disabled = false;
    }
  } },
    signup ? field('displayName', 'Name', { autocomplete: 'name', maxlength: 40 }) : null,
    field('email', 'Email', { type: 'email', autocomplete: 'email', maxlength: 254 }),
    field('password', 'Password', { type: 'password', autocomplete: signup ? 'new-password' : 'current-password', minlength: signup ? 10 : 1, maxlength: 128 }, signup ? 'At least 10 characters.' : null),
    error, submit);
  return form;
}

export async function login({ query }) {
  if (state.user) {
    navigate(safeNext(query.get('next')), { replace: true });
    return { node: h('div', {}), title: 'Sign in' };
  }
  const next = safeNext(query.get('next'));
  const node = h('div', { class: 'auth' },
    h('h1', {}, 'Sign in'),
    authForm('login', next),
    h('p', { class: 'alt' }, 'New here? ', h('a', { href: '/signup' }, 'Create an account')),
    state.meta.demoMode ? h('div', { class: 'demo' }, h('strong', {}, 'Demo accounts'), h('p', { class: 'muted' }, 'Password for all: counter-demo-2026'), h('ul', {}, DEMO.map(([email, role]) => h('li', {}, `${email} (${role})`)))) : null,
  );
  return { node, title: 'Sign in' };
}

export async function signup() {
  if (state.user) {
    navigate('/', { replace: true });
    return { node: h('div', {}), title: 'Create account' };
  }
  return { node: h('div', { class: 'auth' }, h('h1', {}, 'Create account'), authForm('signup', '/'), h('p', { class: 'alt' }, 'Already registered? ', h('a', { href: '/login' }, 'Sign in'))), title: 'Create account' };
}
