import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_LIMITS = {
  api: { windowMs: 60_000, max: 300 },
  login: { windowMs: 15 * 60_000, max: 10 },
  signup: { windowMs: 60 * 60_000, max: 8 },
  coupon: { windowMs: 10 * 60_000, max: 10 },
  intent: { windowMs: 60_000, max: 30 },
  upload: { windowMs: 60 * 60_000, max: 10 },
};

export function loadConfig(overrides = {}) {
  const env = process.env;
  const production = (overrides.nodeEnv ?? env.NODE_ENV) === 'production';
  const dataDir = path.resolve(overrides.dataDir ?? env.DATA_DIR ?? 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const webhookSecret =
    overrides.webhookSecret ?? env.PAYMENT_WEBHOOK_SECRET ?? (production ? null : devSecret(dataDir));
  if (!webhookSecret || webhookSecret.length < 32) {
    throw new Error('PAYMENT_WEBHOOK_SECRET must be set (32+ characters) when NODE_ENV=production.');
  }

  return {
    production,
    port: Number(overrides.port ?? env.PORT ?? 3000),
    dataDir,
    dbFile: overrides.dbFile ?? path.join(dataDir, 'counter.db'),
    uploadDir: path.join(dataDir, 'uploads'),
    webhookSecret,
    cookieSecure: overrides.cookieSecure ?? (production || env.COOKIE_SECURE === '1'),
    trustProxy: overrides.trustProxy ?? (env.TRUST_PROXY ? Number(env.TRUST_PROXY) : false),
    demoMode: overrides.demoMode ?? env.DEMO_MODE === '1',
    passwordCost: overrides.passwordCost ?? 2 ** 14,
    tzOffsetMinutes: 330,
    sessionTtlMs: 7 * 24 * 60 * 60_000,
    accountLock: { maxFailures: 5, lockMs: 15 * 60_000, ...overrides.accountLock },
    limits: { ...DEFAULT_LIMITS, ...overrides.limits },
    adminEmail: overrides.adminEmail ?? env.ADMIN_EMAIL ?? null,
    adminPassword: overrides.adminPassword ?? env.ADMIN_PASSWORD ?? null,
  };
}

function devSecret(dataDir) {
  const file = path.join(dataDir, 'dev-webhook-secret');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    const secret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
}
