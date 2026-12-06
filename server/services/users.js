import crypto from 'node:crypto';
import { conflict } from '../errors.js';
import { opaqueId, sha256 } from '../util.js';
import { hashPassword, verifyPassword } from '../security/passwords.js';

export function createUsers({ db, config, audit }) {
  let dummyHash;

  const toActor = (row) =>
    row && {
      id: row.id,
      publicId: row.public_id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      avatarUrl: row.avatar_file ? `/media/avatars/${row.avatar_file}` : null,
    };

  return {
    toActor,

    byId: (id) => toActor(db.prepare('SELECT * FROM users WHERE id = ?').get(id)),
    byEmail: (email) => db.prepare('SELECT * FROM users WHERE email = ?').get(email),
    rawById: (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id),

    /** `role` is an internal argument for seeding and bootstrap. No HTTP route passes it. */
    async create({ email, displayName, password }, { role = 'customer' } = {}) {
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
        throw conflict('email_taken', 'An account with that email already exists.');
      }
      const passwordHash = await hashPassword(password, config.passwordCost);
      const info = db
        .prepare('INSERT INTO users (public_id, email, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(opaqueId('usr'), email, displayName, passwordHash, role, Date.now());
      const user = toActor(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid));
      audit.record({ actor: user, action: 'account.created', subject: user.publicId, detail: { role } });
      return user;
    },

    /** Always spends one password hash, so unknown emails cost the same as wrong passwords. */
    async authenticate(email, password) {
      const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      dummyHash ??= await hashPassword(crypto.randomBytes(8).toString('hex'), config.passwordCost);
      const ok = await verifyPassword(password, row?.password_hash ?? dummyHash);
      return ok && row ? toActor(row) : null;
    },

    rename(actor, displayName) {
      db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, actor.id);
      audit.record({ actor, action: 'profile.renamed', subject: actor.publicId });
      return toActor(db.prepare('SELECT * FROM users WHERE id = ?').get(actor.id));
    },

    setAvatar(actor, file) {
      const previous = db.prepare('SELECT avatar_file FROM users WHERE id = ?').get(actor.id)?.avatar_file;
      db.prepare('UPDATE users SET avatar_file = ? WHERE id = ?').run(file, actor.id);
      audit.record({ actor, action: 'profile.avatar_changed', subject: actor.publicId });
      return previous;
    },

    session: {
      create(userId) {
        const token = crypto.randomBytes(32).toString('base64url');
        const csrf = crypto.randomBytes(24).toString('base64url');
        const now = Date.now();
        db.prepare('INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
          .run(sha256(token), userId, csrf, now, now + config.sessionTtlMs);
        return { token, csrf, maxAgeMs: config.sessionTtlMs };
      },
      resolve(token) {
        if (!token || token.length > 128) return null;
        const row = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(sha256(token));
        if (!row) return null;
        if (row.expires_at <= Date.now()) {
          db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(row.token_hash);
          return null;
        }
        const user = toActor(db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id));
        return user && { user, csrf: row.csrf_token };
      },
      destroy(token) {
        if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
      },
    },
  };
}
