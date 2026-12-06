import { api, ApiError } from '../api.js';
import { h } from '../dom.js';
import { navigate } from '../router.js';
import { refreshCart, state } from '../store.js';
import { buildSlip } from './slip.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause = (ms) => (reduced ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)));
const slipEl = () => document.getElementById('slip');

let model = null;
let busy = false;

function draw() {
  const el = slipEl();
  if (!model) {
    el.hidden = true;
    el.replaceChildren();
    return;
  }
  el.hidden = false;
  el.replaceChildren(...buildSlip(model, handlers));
}

export function closeSlip() {
  model = null;
  draw();
}

const handlers = {
  close: closeSlip,
  run: () => run(),
  pick(option) {
    if (option.href) {
      closeSlip();
      navigate(option.href);
    } else {
      ask(option.utterance);
    }
  },
};

export async function ask(text) {
  const clean = text.trim();
  if (!clean || busy) return;
  busy = true;
  model = { text: clean, plan: null, result: null, phase: 'reading', shown: 0 };
  draw();
  try {
    const { plan } = await api('/intent/plan', { method: 'POST', json: { text: clean, ...(state.orderRef && { context: { orderRef: state.orderRef } }) } });
    model.plan = plan;
    model.phase = 'planned';
    draw();
    if (plan.status === 'ready') await run();
  } catch (err) {
    model.error = err instanceof ApiError ? err.message : 'The request did not go through. Check your connection and try again.';
    model.phase = 'done';
    draw();
  } finally {
    busy = false;
  }
}

async function run() {
  const { plan } = model;
  model.phase = 'running';
  draw();
  try {
    const { result } = await api(`/intent/plans/${plan.id}/run`, { method: 'POST', json: plan.requiresConfirmation ? { confirm: true } : {} });
    model.result = result;
    for (let i = 0; i <= result.steps.length; i += 1) {
      model.shown = i;
      model.phase = i === result.steps.length ? 'done' : 'running';
      draw();
      if (i < result.steps.length) await pause(260);
    }
    for (const effect of result.effects) {
      if (effect.type === 'navigate') await navigate(effect.to);
    }
    await refreshCart();
  } catch (err) {
    model.error = err instanceof ApiError ? err.message : 'The plan could not run.';
    model.phase = 'done';
    draw();
  }
}

export function installAskShortcuts() {
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      document.getElementById('ask-input')?.focus();
    }
    if (event.key === 'Escape' && model) closeSlip();
  });
}

export function askForm() {
  const input = h('input', { id: 'ask-input', type: 'text', maxlength: 280, autocomplete: 'off', placeholder: 'Tell Counter what you need', 'aria-describedby': 'ask-help' });
  const list = h('div', { class: 'suggest', hidden: true });
  let examples = null;
  let loadedFor = null;

  async function showSuggestions() {
    if (input.value) return;
    if (loadedFor !== (state.user?.id ?? 'guest')) {
      examples = (await api('/intent/examples')).examples;
      loadedFor = state.user?.id ?? 'guest';
    }
    if (document.activeElement !== input || input.value) return;
    list.replaceChildren(h('p', {}, 'Try one of these'), ...examples.map((t) => h('button', { type: 'button', onMousedown: (e) => { e.preventDefault(); input.value = ''; list.hidden = true; ask(t); } }, t)));
    list.hidden = false;
  }

  input.addEventListener('focus', () => showSuggestions().catch(() => {}));
  input.addEventListener('input', () => { if (input.value) list.hidden = true; });
  input.addEventListener('blur', () => { list.hidden = true; });

  const form = h('form', { class: 'ask', role: 'search', onSubmit: (event) => { event.preventDefault(); const text = input.value; input.value = ''; list.hidden = true; input.blur(); ask(text); } },
    h('label', { class: 'sr-only', for: 'ask-input' }, 'Tell Counter what you need'),
    input,
    h('kbd', { 'aria-hidden': 'true' }, 'Ctrl K'),
    h('button', { type: 'submit' }, 'Ask'),
  );
  return h('div', { class: 'ask-row' }, form, list, h('p', { id: 'ask-help', class: 'sr-only' }, 'Describe a goal in plain words. Changes ask for confirmation first.'));
}

export function resetSuggestions() {
  /* suggestions are keyed to the signed-in user, so they refresh on their own */
}
