import { z } from 'zod';
import { AppError } from './errors.js';
import { ORDER_REF_PATTERN } from './util.js';
import { PAYMENT_METHOD_IDS } from './services/gateway.js';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address.'));
const displayName = z
  .string()
  .trim()
  .min(2, 'Use at least 2 characters.')
  .max(40, 'Use at most 40 characters.')
  .regex(/^\p{L}[\p{L}\p{M}\p{N} .'_-]*$/u, "Start with a letter. Letters, numbers, spaces and . ' _ - only.");
const orderRef = z.string().regex(ORDER_REF_PATTERN);
const productId = z.number().int().positive();
const qty = z.number().int().min(1, 'Quantity must be at least 1.').max(10, 'At most 10 per item.');

export const schemas = {
  signup: z.strictObject({
    email,
    displayName,
    password: z.string().min(10, 'Use at least 10 characters.').max(128, 'Use at most 128 characters.'),
  }),
  login: z.strictObject({ email, password: z.string().min(1).max(128) }),
  profile: z.strictObject({ displayName }),
  cartAdd: z.strictObject({ productId, qty }),
  cartSet: z.strictObject({ qty }),
  coupon: z.strictObject({ code: z.string().trim().min(3).max(24).regex(/^[A-Za-z0-9_-]+$/) }),
  checkout: z.strictObject({ idempotencyKey: z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/) }),
  pay: z.strictObject({ method: z.enum(PAYMENT_METHOD_IDS) }),
  refund: z.strictObject({ reason: z.string().trim().max(200).optional() }),
  setPrice: z.strictObject({ pricePaise: z.number().int().min(100).max(10_000_000) }),
  intentPlan: z.strictObject({
    text: z.string().trim().min(1).max(280),
    context: z
      .strictObject({
        path: z.string().max(200).optional(),
        orderRef: orderRef.optional(),
      })
      .optional(),
  }),
  intentRun: z.strictObject({ confirm: z.boolean().optional() }),
  orderRef,
};

export function parse(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (result.success) return result.data;
  const fields = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || (issue.code === 'unrecognized_keys' ? issue.keys.join(',') : 'body');
    fields[key] ??= issue.code === 'unrecognized_keys' ? 'This field is not accepted.' : issue.message;
  }
  throw new AppError(400, 'invalid_input', 'Some fields need attention.', { fields });
}
