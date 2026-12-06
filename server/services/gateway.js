import crypto from 'node:crypto';

/**
 * Sandbox payment provider. It plays the role of Razorpay/Stripe: it decides the outcome of a charge and
 * reports it back as an HMAC-signed webhook. The shop only ever marks an order paid from a verified webhook.
 */
export const PAYMENT_METHODS = [
  { id: 'pm_test_visa', label: 'Visa ending 4242', hint: 'Always succeeds', outcome: 'success' },
  { id: 'pm_test_upi', label: 'UPI test handle', hint: 'Always succeeds', outcome: 'success' },
  { id: 'pm_test_netbanking', label: 'Netbanking', hint: 'Times out once, then succeeds', outcome: 'flaky' },
  { id: 'pm_test_declined', label: 'Card ending 0002', hint: 'Declined by the bank', outcome: 'card_declined' },
  { id: 'pm_test_insufficient', label: 'Card ending 9995', hint: 'Insufficient funds', outcome: 'insufficient_funds' },
  { id: 'pm_test_expired', label: 'Card ending 0069', hint: 'Expired card', outcome: 'expired_card' },
];

export const PAYMENT_METHOD_IDS = PAYMENT_METHODS.map((m) => m.id);
export const methodLabel = (id) => PAYMENT_METHODS.find((m) => m.id === id)?.label ?? id;

export const FAILURE_MESSAGES = {
  card_declined: 'The issuing bank declined the card.',
  insufficient_funds: 'The account did not have enough balance.',
  expired_card: 'The card on file has expired.',
  gateway_timeout: 'The bank did not respond in time.',
};

export function signPayload(secret, timestamp, body) {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex');
}

export function createSandboxGateway({ secret }) {
  return {
    /** Returns the webhook the provider would deliver for this charge. */
    authorize({ attemptRef, amountPaise, methodId, priorTimeouts }) {
      const method = PAYMENT_METHODS.find((m) => m.id === methodId);
      let failureCode = null;
      if (method.outcome === 'flaky') failureCode = priorTimeouts === 0 ? 'gateway_timeout' : null;
      else if (method.outcome !== 'success') failureCode = method.outcome;

      const event = {
        id: `evt_${crypto.randomBytes(10).toString('hex')}`,
        type: failureCode ? 'payment.failed' : 'payment.succeeded',
        created: Math.floor(Date.now() / 1000),
        data: {
          attempt_ref: attemptRef,
          amount: amountPaise,
          currency: 'INR',
          ...(failureCode && { failure_code: failureCode, failure_message: FAILURE_MESSAGES[failureCode] }),
        },
      };
      const body = Buffer.from(JSON.stringify(event));
      const t = event.created;
      return { body, signature: `t=${t},v1=${signPayload(secret, t, body)}` };
    },
  };
}
