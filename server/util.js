import crypto from 'node:crypto';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function randomCode(length) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += CROCKFORD[crypto.randomInt(CROCKFORD.length)];
  return out;
}

export const ORDER_REF_PATTERN = /^ORD-[0-9A-HJKMNP-TV-Z]{8}$/;
export const newOrderRef = () => `ORD-${randomCode(8)}`;
export const opaqueId = (prefix) => `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
export const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

export function formatINR(paise) {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: paise % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export const likeEscape = (value) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

export function clip(value, max) {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Day and month boundaries in the shop's timezone (a fixed offset; IST has no DST). */
export function localDay(ms, offsetMinutes) {
  const off = offsetMinutes * 60_000;
  return Math.floor((ms + off) / 86_400_000) * 86_400_000 - off;
}

export function localMonthStart(ms, offsetMinutes, monthDelta = 0) {
  const off = offsetMinutes * 60_000;
  const d = new Date(ms + off);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + monthDelta, 1) - off;
}

export function localDateKey(ms, offsetMinutes) {
  return new Date(ms + offsetMinutes * 60_000).toISOString().slice(0, 10);
}
