import { FAILURE_TEXT, h, inr } from '../dom.js';

const STATE_LABEL = { waiting: 'waiting', ready: 'ready', running: 'running', done: 'done', failed: 'failed', denied: 'denied', skipped: 'skipped' };

function stepRow(step, i, model) {
  const ran = model.result?.steps[i];
  let state = 'waiting';
  if (ran) state = i < model.shown ? ran.status : 'running';
  else if (model.phase === 'running') state = i === 0 ? 'running' : 'waiting';
  else state = step.allowed ? 'ready' : 'denied';
  if (ran && i >= model.shown && model.phase !== 'done') state = i === model.shown ? 'running' : 'waiting';

  const meta = [];
  if (!step.allowed) meta.push(`needs ${step.needs.join(' or ')}, not allowed for your role`);
  else if (state === 'ready') meta.push(`needs ${step.needs.join(' or ')}`);
  if (state === 'done' && ran?.note) meta.push(ran.note);
  if (state === 'done' && ran?.verified) meta.push(`checked: ${ran.verified}`);
  if (state === 'done' && ran?.recovered) meta.push(ran.recovered);
  if ((state === 'failed' || state === 'denied') && ran?.note) meta.push(ran.note);

  return h('li', { class: 'step', dataset: { state } },
    h('span', { class: 'step-n' }, String(i + 1)),
    h('span', { class: 'step-verb' }, step.verb),
    h('span', { class: 'step-label' }, step.label),
    h('span', { class: 'step-state' }, STATE_LABEL[state]),
    meta.length ? h('span', { class: 'step-meta' }, meta.join('. ')) : null,
  );
}

function report(r) {
  if (!r) return null;
  if (r.kind === 'diagnosis') {
    return h('dl', { class: 'slip-findings' },
      h('dt', {}, 'Cause'), h('dd', {}, r.cause),
      h('dt', {}, 'Next step'), h('dd', {}, r.next),
      ...(r.evidence.length ? [h('dt', {}, 'Evidence'), h('dd', {}, r.evidence.join('. '))] : []),
    );
  }
  if (r.kind === 'failures') {
    return h('dl', { class: 'slip-findings' },
      ...r.byCode.slice(0, 4).flatMap((c) => [h('dt', {}, FAILURE_TEXT[c.code] ?? c.code), h('dd', {}, `${c.count} attempt${c.count === 1 ? '' : 's'} on ${c.orders} order${c.orders === 1 ? '' : 's'}`)]),
    );
  }
  if (r.kind === 'revenue') {
    const t = r.totals;
    return h('dl', { class: 'slip-findings' },
      h('dt', {}, 'Gross'), h('dd', {}, inr(t.grossPaise)),
      h('dt', {}, 'Refunds'), h('dd', {}, inr(t.refundsPaise)),
      h('dt', {}, 'Payment failures'), h('dd', {}, `${t.failedAttempts} of ${t.paymentAttempts} attempts`),
    );
  }
  return null;
}

function options(list, on) {
  if (!list?.length) return null;
  return h('div', { class: 'slip-options' }, list.map((o) => h('button', { type: 'button', class: 'btn quiet small', onClick: () => on.pick(o) }, o.label)));
}

/** The plan as a printed slip: what was asked, how it was read, each step with its permission, and the outcome. */
export function buildSlip(model, on) {
  const { plan, result } = model;
  const body = h('div', { class: 'slip-body' }, h('p', { class: 'slip-ask' }, model.text));

  if (!plan && !model.error) body.append(h('p', { class: 'slip-read' }, 'Reading your request'));
  if (plan?.intent) {
    body.append(h('p', { class: 'slip-read' }, 'Understood as ', h('b', {}, plan.intent.label), ' ', h('span', { class: 'conf' }, `${Math.round(plan.confidence * 100)}% match`)));
  }
  for (const a of plan?.assumptions ?? []) body.append(h('p', { class: 'slip-assume' }, a));
  if (plan?.steps.length) body.append(h('ol', { class: 'steps' }, plan.steps.map((s, i) => stepRow(s, i, model))));

  const status = plan?.status;
  const finished = model.phase === 'done' && result;
  let box = null;
  if (model.error) box = h('div', { class: 'slip-result bad' }, h('strong', {}, 'Could not complete that'), model.error);
  else if (status === 'refused' || status === 'blocked') box = h('div', { class: 'slip-result bad' }, h('strong', {}, status === 'refused' ? 'Not acted on' : 'Not allowed'), plan.message, options(plan.options, on));
  else if (status === 'invalid') box = h('div', { class: 'slip-result' }, plan.message, options(plan.options, on));
  else if (status === 'clarify') box = h('div', { class: 'slip-result' }, h('strong', {}, plan.clarification.question), options(plan.clarification.options, on));
  else if (finished && result.status === 'completed') box = h('div', { class: 'slip-result ok' }, h('strong', {}, 'Done'), result.summary, report(result.report));
  else if (finished) box = h('div', { class: 'slip-result bad' }, h('strong', {}, 'Stopped at a failed step'), result.failure.message, result.recovery ? h('p', {}, result.recovery.message) : null, options(result.recovery?.options, on));
  if (box) body.append(box);

  if (status === 'confirm' && !result && model.phase === 'planned') {
    body.append(h('p', { class: 'slip-assume' }, 'This changes data. Nothing happens until you run it.'));
    body.append(h('div', { class: 'slip-actions' },
      h('button', { type: 'button', class: 'btn primary small', onClick: on.run }, 'Run this plan'),
      h('button', { type: 'button', class: 'btn quiet small', onClick: on.close }, 'Cancel'),
    ));
  }
  if (plan) body.append(h('p', { class: 'slip-foot' }, `${plan.id} is single use and expires in 5 minutes. Every change is recorded in the audit trail.`));

  return [
    h('div', { class: 'slip-perf' }),
    h('div', { class: 'slip-head' }, h('span', {}, model.sample ? 'Sample request' : 'Request'), model.sample ? null : h('button', { type: 'button', 'aria-label': 'Close', onClick: on.close }, 'Close')),
    body,
  ];
}

export const SAMPLE = {
  sample: true,
  phase: 'done',
  shown: 2,
  text: 'Refund ORD-4F7K2M9Q',
  plan: {
    id: 'pln_sample',
    status: 'confirm',
    confidence: 0.95,
    intent: { label: 'Refund an order' },
    assumptions: [],
    steps: [
      { verb: 'READ', label: 'Load ORD-4F7K2M9Q', needs: ['orders:read:any'], allowed: true },
      { verb: 'WRITE', label: 'Refund ₹2,198 on ORD-4F7K2M9Q', needs: ['orders:refund'], allowed: true },
    ],
  },
  result: {
    status: 'completed',
    summary: 'Refunded ₹2,198 on ORD-4F7K2M9Q.',
    steps: [
      { status: 'done', note: 'ORD-4F7K2M9Q, paid, ₹2,198' },
      { status: 'done', note: '₹2,198 refunded', verified: 'order status is refunded' },
    ],
  },
};
