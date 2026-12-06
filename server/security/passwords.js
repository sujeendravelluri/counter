import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const KEY_LENGTH = 64;
const MAX_MEMORY = 128 * 1024 * 1024;

const COMMON = new Set([
  'password123', 'password1234', '1234567890', '12345678910', 'qwertyuiop', 'iloveyou123',
  'letmein1234', 'welcome1234', 'admin12345', 'administrator', 'changeme123', 'passw0rd123',
]);

export async function hashPassword(password, cost) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEY_LENGTH, { N: cost, r: 8, p: 1, maxmem: MAX_MEMORY });
  return `scrypt$${cost}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, cost, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(cost), r: 8, p: 1, maxmem: MAX_MEMORY,
  });
  return crypto.timingSafeEqual(actual, expected);
}

/** Returns a human-readable reason when the password is unacceptable, otherwise null. */
export function passwordProblem(password, email) {
  if (COMMON.has(password.toLowerCase())) return 'That password is too common.';
  const local = email.split('@')[0].toLowerCase();
  if (local.length >= 4 && password.toLowerCase().includes(local)) return 'Do not include your email name in the password.';
  if (/^(.)\1+$/.test(password)) return 'Use more than one repeated character.';
  return null;
}
