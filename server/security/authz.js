import { forbidden, unauthorized } from '../errors.js';

const customer = [
  'catalog:read',
  'cart:write',
  'orders:create',
  'orders:read:own',
  'orders:pay:own',
  'orders:cancel:own',
  'profile:write',
];
const agent = [
  ...customer,
  'orders:read:any',
  'orders:cancel:any',
  'orders:refund',
  'reports:read',
  'audit:read:any',
];
const admin = [...agent, 'catalog:price', 'audit:verify'];

const ROLE_PERMISSIONS = {
  guest: new Set(['catalog:read']),
  customer: new Set(customer),
  agent: new Set(agent),
  admin: new Set(admin),
};

export const roleOf = (actor) => actor?.role ?? 'guest';
export const can = (actor, permission) => ROLE_PERMISSIONS[roleOf(actor)].has(permission);
export const canAny = (actor, permissions) => permissions.some((p) => can(actor, p));
export const isStaff = (actor) => can(actor, 'orders:read:any');

export function assertCan(actor, permission) {
  if (!actor) throw unauthorized();
  if (!can(actor, permission)) throw forbidden();
}

export function assertCanAny(actor, permissions) {
  if (!actor) throw unauthorized();
  if (!canAny(actor, permissions)) throw forbidden();
}

export const ownsOrder = (actor, order) => Boolean(actor) && order.userId === actor.id;
