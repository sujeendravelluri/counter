import { AppError, forbidden, tooMany, unauthorized } from '../errors.js';
import { assertCan, assertCanAny } from './authz.js';

export const sessionCookieName = (config) => (config.cookieSecure ? '__Host-sid' : 'sid');

function readCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

export function attachSession({ users, config }) {
  const name = sessionCookieName(config);
  return (req, res, next) => {
    const token = readCookie(req.headers.cookie, name);
    const found = users.session.resolve(token);
    req.sessionToken = found ? token : null;
    req.actor = found?.user ?? null;
    req.csrf = found?.csrf ?? null;
    next();
  };
}

export function setSessionCookie(res, config, session) {
  res.cookie(sessionCookieName(config), session.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge: session.maxAgeMs,
  });
}

export function clearSessionCookie(res, config) {
  res.clearCookie(sessionCookieName(config), { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/' });
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Unsafe methods need a same-origin Origin header (when sent) and, once signed in, the session's CSRF token. */
export function csrfGuard(req, res, next) {
  if (SAFE.has(req.method)) return next();
  const origin = req.get('origin');
  if (origin) {
    let host = null;
    try {
      host = new URL(origin).host;
    } catch {
      /* falls through to rejection */
    }
    if (host !== req.get('host')) return next(forbidden('Cross-site request blocked.'));
  }
  if (req.actor && req.get('x-csrf-token') !== req.csrf) return next(forbidden('Missing or invalid CSRF token.'));
  return next();
}

export const requireUser = (req, res, next) => (req.actor ? next() : next(unauthorized()));

export const requirePermission = (permission) => (req, res, next) => {
  try {
    assertCan(req.actor, permission);
    next();
  } catch (err) {
    next(err);
  }
};

export const requireAnyPermission = (permissions) => (req, res, next) => {
  try {
    assertCanAny(req.actor, permissions);
    next();
  } catch (err) {
    next(err);
  }
};

export const limitBy = (limiter, keyOf, message) => (req, res, next) => {
  const hit = limiter.hit(keyOf(req));
  return hit.allowed ? next() : next(tooMany(hit.retryAfterMs, message));
};

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof AppError) {
    if (err.extra?.retryAfterSeconds) res.set('Retry-After', String(err.extra.retryAfterSeconds));
    return res.status(err.status).json({ error: { code: err.code, message: err.message, ...err.extra } });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'too_large', message: 'That upload is too large.' } });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'invalid_json', message: 'The request body is not valid JSON.' } });
  }
  console.error(`[error] ${req.method} ${req.path}`, err);
  return res.status(500).json({ error: { code: 'internal', message: 'Something went wrong on our side.' } });
}
