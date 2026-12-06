import { AsyncLocalStorage } from 'node:async_hooks';
import { sha256, clip } from '../util.js';
import { can } from '../security/authz.js';

const planScope = new AsyncLocalStorage();

/** Tamper-evident action trail: every row commits to the hash of the row before it. */
export function createAudit({ db }) {
  const latest = db.prepare('SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1');
  const insert = db.prepare(`
    INSERT INTO audit_log (at, actor_id, actor_role, action, outcome, subject, detail, plan_id, prev_hash, hash)
    VALUES (@at, @actor_id, @actor_role, @action, @outcome, @subject, @detail, @plan_id, @prev_hash, @hash)`);

  const digest = (row) =>
    sha256(JSON.stringify([row.prev_hash, row.at, row.actor_id, row.actor_role, row.action, row.outcome, row.subject, row.detail, row.plan_id]));

  const write = db.transaction((row) => {
    row.prev_hash = latest.get()?.hash ?? 'genesis';
    row.hash = digest(row);
    return insert.run(row).lastInsertRowid;
  });

  return {
    runInPlan: (planId, fn) => planScope.run({ planId }, fn),

    record({ actor = null, action, outcome = 'ok', subject = null, detail = null, planId = null }) {
      return write({
        at: Date.now(),
        actor_id: actor?.id ?? null,
        actor_role: actor?.role ?? 'system',
        action,
        outcome,
        subject: subject ? clip(subject, 120) : null,
        detail: detail == null ? null : clip(detail, 1500),
        plan_id: planId ?? planScope.getStore()?.planId ?? null,
        prev_hash: '',
        hash: '',
      });
    },

    list(actor, { limit = 50, beforeId = null } = {}) {
      const everyone = can(actor, 'audit:read:any');
      const rows = db
        .prepare(
          `SELECT a.*, u.display_name AS actor_name FROM audit_log a
           LEFT JOIN users u ON u.id = a.actor_id
           WHERE (? = 1 OR a.actor_id = ?) AND (? IS NULL OR a.id < ?)
           ORDER BY a.id DESC LIMIT ?`,
        )
        .all(everyone ? 1 : 0, actor.id, beforeId, beforeId, Math.min(limit, 200));
      return rows.map((r) => ({
        id: r.id,
        at: r.at,
        actor: r.actor_name ?? (r.actor_role === 'system' ? 'system' : 'guest'),
        role: r.actor_role,
        action: r.action,
        outcome: r.outcome,
        subject: r.subject,
        detail: r.detail,
        planId: r.plan_id,
        hash: r.hash.slice(0, 12),
      }));
    },

    verify() {
      let prev = 'genesis';
      let checked = 0;
      for (const row of db.prepare('SELECT * FROM audit_log ORDER BY id').iterate()) {
        if (row.prev_hash !== prev || digest(row) !== row.hash) return { ok: false, checked, brokenAt: row.id };
        prev = row.hash;
        checked += 1;
      }
      return { ok: true, checked, brokenAt: null };
    },
  };
}
