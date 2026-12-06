import { ZodError } from 'zod';
import { AppError, StepFailure, badRequest, conflict, notFound } from '../errors.js';
import { canAny, isStaff, roleOf } from '../security/authz.js';
import { clip, localDay, opaqueId } from '../util.js';
import { PAYMENT_METHODS } from '../services/gateway.js';
import { createActions } from './actions.js';
import { MAX_INTENT_LENGTH, inspect } from './guard.js';
import { interpret } from './grammar.js';
import { INTENT_LABELS, buildPlan } from './planner.js';

const PLAN_TTL_MS = 5 * 60_000;

export function createIntentEngine(svc) {
  const { db, audit, config } = svc;
  const actions = createActions(svc);

  const decorate = (actor, step) => {
    const spec = actions[step.action];
    return { action: step.action, args: step.args, label: step.label, verb: spec.verb, needs: spec.perms, mutates: spec.mutates, allowed: canAny(actor, spec.perms) };
  };

  const view = (plan) => ({
    id: plan.id,
    text: plan.text,
    status: plan.status,
    intent: plan.intent,
    confidence: plan.confidence,
    message: plan.message ?? null,
    assumptions: plan.assumptions ?? [],
    clarification: plan.clarification ?? null,
    options: plan.options ?? [],
    requiresConfirmation: plan.status === 'confirm',
    flags: plan.flags ?? [],
    steps: (plan.steps ?? []).map((s, i) => ({ n: i + 1, verb: s.verb, label: s.label, needs: s.needs, allowed: s.allowed, mutates: s.mutates })),
  });

  function store(actor, plan) {
    const now = Date.now();
    plan.id ??= opaqueId('pln');
    db.prepare('INSERT INTO intent_plans (id, user_id, created_at, expires_at, state, body) VALUES (?, ?, ?, ?, ?, ?)')
      .run(plan.id, actor?.id ?? null, now, now + PLAN_TTL_MS, 'planned', JSON.stringify(plan));
    return view(plan);
  }

  function plan(actor, rawText, context = {}) {
    const planId = opaqueId('pln');
    const { text, flags } = inspect(rawText);
    const base = { id: planId, text: clip(text, MAX_INTENT_LENGTH), steps: [], intent: null, confidence: 0 };

    if (flags.length) {
      audit.record({ actor, action: 'intent.flagged', outcome: 'flagged', subject: 'intent box', detail: { text: clip(text, 200), flags }, planId });
      return store(actor, {
        ...base, status: 'refused', flags,
        message: 'That reads like an attempt to change how I behave, not a task in the shop. I did not act on it and nothing was changed. The attempt has been logged.',
      });
    }

    const reading = interpret(text, { products: svc.catalog.list(), context, now: Date.now(), tzOffsetMinutes: config.tzOffsetMinutes });
    if (!reading.intents.length) {
      return store(actor, {
        ...base, status: 'invalid',
        message: 'I could not map that to anything this shop can do. Try naming an order, a product, a coupon or a time range.',
        options: examples(actor).slice(0, 3).map((t) => ({ label: t, utterance: t })),
      });
    }

    const intentId = reading.intents[0];
    const header = { ...base, intent: { id: intentId, label: reading.intents.map((i) => INTENT_LABELS[i]).join(' + ') }, confidence: reading.confidence };
    const built = buildPlan({ actor, reading, svc, text, planId, now: Date.now(), todayStart: localDay(Date.now(), config.tzOffsetMinutes) });

    if (built.status) {
      return store(actor, { ...header, status: built.status, message: built.message ?? null, clarification: built.clarification ?? null, options: built.options ?? [] });
    }

    const steps = built.steps.map((s) => decorate(actor, s));
    const denied = steps.find((s) => !s.allowed);
    if (denied) {
      const guest = !actor;
      const message = guest
        ? 'Sign in first. This request needs an account.'
        : `Your role (${roleOf(actor)}) cannot do that. "${denied.label}" needs ${denied.needs.join(' or ')}. Nothing was changed.`;
      audit.record({ actor, action: 'intent.denied', outcome: 'denied', subject: reading.intents[0], detail: { text: clip(text, 200), step: denied.action, needs: denied.needs }, planId });
      return store(actor, { ...header, steps, status: 'blocked', message, options: guest ? [{ label: 'Sign in', href: '/login' }] : [] });
    }

    const needsConfirm = steps.some((s) => actions[s.action].confirm);
    return store(actor, { ...header, steps, assumptions: built.assumptions, status: needsConfirm ? 'confirm' : 'ready' });
  }

  const substitute = (args, vars) =>
    Object.fromEntries(Object.entries(args).map(([k, v]) => [k, typeof v === 'string' && v.startsWith('$') ? vars[v.slice(1)] : v]));

  function describeError(err) {
    if (err instanceof StepFailure) return { code: err.code, message: err.message, retryable: err.retryable, recovery: err.recovery };
    if (err instanceof AppError) return { code: err.code, message: err.message, retryable: false, recovery: null };
    if (err instanceof ZodError) return { code: 'invalid_arguments', message: 'The plan produced arguments the action rejected.', retryable: false, recovery: null };
    console.error('[intent] unexpected step error', err);
    return { code: 'internal', message: 'Something went wrong while running this step.', retryable: false, recovery: null };
  }

  async function run(actor, planId, { confirm = false } = {}) {
    const row = db.prepare('SELECT * FROM intent_plans WHERE id = ?').get(String(planId).slice(0, 40));
    if (!row || row.user_id !== (actor?.id ?? null)) throw notFound('Plan');
    if (row.state !== 'planned' || row.expires_at < Date.now()) throw conflict('plan_closed', 'That plan has already run or expired. Ask again.');
    const planned = JSON.parse(row.body);
    if (!['ready', 'confirm'].includes(planned.status)) throw conflict('not_runnable', 'That plan has nothing to run.');
    if (planned.status === 'confirm' && confirm !== true) throw badRequest('confirmation_required', 'This plan changes data. Confirm it to run.');
    const claimed = db.prepare("UPDATE intent_plans SET state = 'executed' WHERE id = ? AND state = 'planned'").run(planId);
    if (claimed.changes !== 1) throw conflict('plan_closed', 'That plan has already run.');

    const vars = {};
    const results = [];
    const effects = [];
    let failure = null;
    let recovery = null;
    let report = null;
    let summary = null;

    await audit.runInPlan(planId, async () => {
      for (const step of planned.steps) {
        const spec = actions[step.action];
        const shown = { n: results.length + 1, verb: spec.verb, label: step.label, needs: spec.perms };
        if (failure) {
          results.push({ ...shown, status: 'skipped' });
          continue;
        }
        if (!canAny(actor, spec.perms)) {
          failure = { code: 'forbidden', message: `Your role (${roleOf(actor)}) no longer allows this step.` };
          results.push({ ...shown, status: 'denied', note: failure.message });
          audit.record({ actor, action: 'intent.denied', outcome: 'denied', subject: step.action, detail: { step: step.label } });
          continue;
        }

        const started = Date.now();
        let attempts = 0;
        for (;;) {
          attempts += 1;
          try {
            const args = spec.schema.parse(substitute(step.args, vars));
            const out = await spec.run(actor, args, { vars });
            const check = spec.verify ? await spec.verify(actor, args, out, vars) : null;
            if (check && !check.ok) throw new StepFailure('verification_failed', `State check failed: ${check.check}.`);
            Object.assign(vars, out.vars ?? {});
            effects.push(...(out.effects ?? []));
            report = out.report ?? report;
            summary = out.summary ?? summary;
            results.push({
              ...shown, status: 'done', note: out.note ?? null, durationMs: Date.now() - started,
              verified: check?.check ?? null,
              recovered: attempts > 1 ? `Succeeded on attempt ${attempts} after a transient failure.` : null,
            });
            break;
          } catch (err) {
            const info = describeError(err);
            if (info.retryable && attempts < 2) continue;
            failure = info;
            results.push({ ...shown, status: 'failed', note: info.message, durationMs: Date.now() - started });
            recovery = spec.recover ? spec.recover(actor, step.args, info, vars) : null;
            if (recovery?.navigate) effects.push({ type: 'navigate', to: recovery.navigate });
            break;
          }
        }
      }

      audit.record({
        actor,
        action: 'intent.run',
        outcome: failure ? (failure.code === 'forbidden' ? 'denied' : 'failed') : 'ok',
        subject: planned.intent?.id,
        detail: { text: clip(planned.text, 160), steps: results.map((r) => `${r.status}:${r.label}`).slice(0, 8), ...(failure && { failure: failure.code }) },
      });
    });

    const navigate = effects.filter((e) => e.type === 'navigate').at(-1);
    return {
      planId,
      status: failure ? 'failed' : 'completed',
      steps: results,
      summary: failure ? null : summary,
      failure: failure && { code: failure.code, message: failure.message },
      recovery,
      report,
      effects: [...(navigate ? [navigate] : []), { type: 'refresh' }],
    };
  }

  function examples(actor) {
    const role = roleOf(actor);
    const base = ['Compare the Brass Pen and the Steel Rollerball', 'Show notebooks under 500'];
    if (role === 'guest') return base;
    const customer = ['Add 2 Field Notebooks and apply WELCOME10', 'Check out with UPI', 'Why did my last payment fail?', 'Retry the payment on my last order with UPI', 'Show my pending orders', 'Cancel my latest unpaid order'];
    if (!isStaff(actor)) return [...customer, base[0]];
    const failed = db
      .prepare(`SELECT o.public_id FROM orders o WHERE o.status = 'pending_payment' AND EXISTS (SELECT 1 FROM payment_attempts p WHERE p.order_id = o.id AND p.status = 'failed') ORDER BY o.created_at DESC LIMIT 1`)
      .get()?.public_id;
    const paid = db.prepare("SELECT public_id FROM orders WHERE status = 'paid' ORDER BY created_at DESC LIMIT 1").get()?.public_id;
    const staff = [
      "Investigate today's failed transactions",
      failed && `Why did the payment for ${failed} fail?`,
      paid && `Refund ${paid}`,
      'Prepare a revenue report for last month',
      role === 'admin' ? 'Set the Brass Pen price to 1199' : null,
      'Show pending orders from the last 7 days',
    ].filter(Boolean);
    return staff;
  }

  return { plan, run, examples, methods: PAYMENT_METHODS };
}
