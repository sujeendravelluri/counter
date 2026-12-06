import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, conflict, invalid, unauthorized } from '../errors.js';
import { opaqueId, formatINR } from '../util.js';
import { createSandboxGateway, signPayload, methodLabel } from './gateway.js';

const eventSchema = z.strictObject({
  id: z.string().min(8).max(64),
  type: z.enum(['payment.succeeded', 'payment.failed']),
  created: z.number().int(),
  data: z.strictObject({
    attempt_ref: z.string().max(64),
    amount: z.number().int().positive(),
    currency: z.literal('INR'),
    failure_code: z.string().max(40).optional(),
    failure_message: z.string().max(200).optional(),
  }),
});

const TOLERANCE_SECONDS = 300;

export function createPayments({ db, config, audit }) {
  const gateway = createSandboxGateway({ secret: config.webhookSecret });

  function verifySignature(body, header) {
    const parts = Object.fromEntries(
      String(header ?? '')
        .split(',')
        .map((p) => p.trim().split('='))
        .filter((p) => p.length === 2),
    );
    const t = Number(parts.t);
    const given = parts.v1;
    if (!Number.isInteger(t) || !/^[0-9a-f]{64}$/.test(given ?? '')) throw unauthorized('Invalid webhook signature.');
    if (Math.abs(Date.now() / 1000 - t) > TOLERANCE_SECONDS) throw unauthorized('Webhook timestamp outside tolerance.');
    const expected = signPayload(config.webhookSecret, t, body);
    if (!crypto.timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'))) {
      throw unauthorized('Invalid webhook signature.');
    }
  }

  const settle = db.transaction((event) => {
    const fresh = db.prepare('INSERT OR IGNORE INTO payment_events (event_id, received_at) VALUES (?, ?)').run(event.id, Date.now());
    if (fresh.changes === 0) return { status: 'duplicate' };

    const attempt = db.prepare('SELECT * FROM payment_attempts WHERE gateway_ref = ?').get(event.data.attempt_ref);
    if (!attempt) throw invalid('unknown_attempt', 'No such payment attempt.');
    if (attempt.status !== 'processing') return { status: 'ignored' };
    if (attempt.amount_paise !== event.data.amount) throw conflict('amount_mismatch', 'Webhook amount does not match the attempt.');

    const now = Date.now();
    if (event.type === 'payment.succeeded') {
      const moved = db.prepare("UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ? AND status = 'pending_payment'").run(now, attempt.order_id);
      if (moved.changes !== 1) throw conflict('order_not_payable', 'The order can no longer be paid.');
      db.prepare("UPDATE payment_attempts SET status = 'succeeded', settled_at = ? WHERE id = ?").run(now, attempt.id);
      db.prepare('INSERT INTO order_events (order_id, at, kind, detail) VALUES (?, ?, ?, ?)')
        .run(attempt.order_id, now, 'payment_succeeded', `${formatINR(attempt.amount_paise)} via ${methodLabel(attempt.method)}`);
    } else {
      const code = event.data.failure_code ?? 'unknown';
      db.prepare("UPDATE payment_attempts SET status = 'failed', failure_code = ?, failure_message = ?, settled_at = ? WHERE id = ?")
        .run(code, event.data.failure_message ?? null, now, attempt.id);
      db.prepare('INSERT INTO order_events (order_id, at, kind, detail) VALUES (?, ?, ?, ?)')
        .run(attempt.order_id, now, 'payment_failed', `${methodLabel(attempt.method)}: ${code}`);
    }
    return { status: 'processed', orderId: attempt.order_id, type: event.type };
  });

  return {
    /** Single entry point for provider callbacks, used by the HTTP webhook and by the sandbox gateway alike. */
    handleWebhook(body, signatureHeader) {
      verifySignature(body, signatureHeader);
      let json;
      try {
        json = JSON.parse(body.toString('utf8'));
      } catch {
        throw new AppError(400, 'invalid_json', 'Webhook body is not JSON.');
      }
      const parsed = eventSchema.safeParse(json);
      if (!parsed.success) throw new AppError(400, 'invalid_event', 'Webhook event shape is invalid.');
      try {
        const result = settle(parsed.data);
        if (result.status === 'processed') {
          audit.record({
            action: parsed.data.type === 'payment.succeeded' ? 'payment.settled' : 'payment.failed',
            outcome: parsed.data.type === 'payment.succeeded' ? 'ok' : 'failed',
            subject: parsed.data.data.attempt_ref,
            detail: { event: parsed.data.id, code: parsed.data.data.failure_code ?? null },
          });
        }
        return result;
      } catch (err) {
        if (err instanceof AppError && err.code === 'amount_mismatch') {
          audit.record({ action: 'payment.amount_mismatch', outcome: 'flagged', subject: parsed.data.data.attempt_ref, detail: { event: parsed.data.id } });
        }
        throw err;
      }
    },

    /** Creates an attempt, asks the provider to charge, then feeds the signed result through the webhook path. */
    charge(orderRow, methodId) {
      const ref = opaqueId('pay');
      db.prepare(
        `INSERT INTO payment_attempts (order_id, gateway_ref, method, amount_paise, status, created_at)
         VALUES (?, ?, ?, ?, 'processing', ?)`,
      ).run(orderRow.id, ref, methodId, orderRow.total_paise, Date.now());
      const priorTimeouts = db
        .prepare("SELECT COUNT(*) AS n FROM payment_attempts WHERE order_id = ? AND method = ? AND failure_code = 'gateway_timeout'")
        .get(orderRow.id, methodId).n;
      const { body, signature } = gateway.authorize({ attemptRef: ref, amountPaise: orderRow.total_paise, methodId, priorTimeouts });
      this.handleWebhook(body, signature);
      return db.prepare('SELECT * FROM payment_attempts WHERE gateway_ref = ?').get(ref);
    },

    failures({ from, to, userId = null }) {
      const scope = userId ? 'AND o.user_id = ?' : '';
      const args = userId ? [from, to, userId] : [from, to];
      const byCode = db
        .prepare(
          `SELECT pa.failure_code AS code, COUNT(*) AS count, COUNT(DISTINCT pa.order_id) AS orders
           FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
           WHERE pa.status = 'failed' AND pa.created_at BETWEEN ? AND ? ${scope}
           GROUP BY pa.failure_code ORDER BY count DESC`,
        )
        .all(...args);
      const recent = db
        .prepare(
          `SELECT pa.gateway_ref, pa.method, pa.amount_paise, pa.failure_code, pa.created_at,
                  o.public_id AS order_ref, o.status AS order_status, u.display_name AS customer
           FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id JOIN users u ON u.id = o.user_id
           WHERE pa.status = 'failed' AND pa.created_at BETWEEN ? AND ? ${scope}
           ORDER BY pa.created_at DESC LIMIT 25`,
        )
        .all(...args);
      return {
        total: byCode.reduce((n, r) => n + r.count, 0),
        byCode,
        recent: recent.map((r) => ({
          attemptId: r.gateway_ref,
          orderRef: r.order_ref,
          customer: r.customer,
          method: r.method,
          methodLabel: methodLabel(r.method),
          amountPaise: r.amount_paise,
          code: r.failure_code,
          at: r.created_at,
          recovered: r.order_status === 'paid' || r.order_status === 'shipped',
        })),
      };
    },
  };
}
