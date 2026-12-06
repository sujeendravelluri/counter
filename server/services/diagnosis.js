import { formatINR } from '../util.js';
import { methodLabel } from './gateway.js';

const GUIDANCE = {
  card_declined: {
    cause: 'The customer’s bank declined the card.',
    next: 'Try a different card or UPI. Retrying the same card will usually fail again.',
    transient: false,
  },
  insufficient_funds: {
    cause: 'The account behind this method did not have enough balance.',
    next: 'Pay with another method, or top up and retry.',
    transient: false,
  },
  expired_card: {
    cause: 'The card has expired.',
    next: 'Use a card with a valid expiry date or switch to UPI.',
    transient: false,
  },
  gateway_timeout: {
    cause: 'The bank did not answer before the gateway timed out. Nothing was charged.',
    next: 'This is transient. The same method usually works on a retry.',
    transient: true,
  },
};

/** Turns an order's payment history into a verdict a person can act on. */
export function diagnosePayment(order) {
  const attempts = order.attempts;
  const failed = attempts.filter((a) => a.status === 'failed');
  const evidence = attempts.map(
    (a, i) => `Attempt ${i + 1}: ${methodLabel(a.method)}, ${formatINR(a.amountPaise)}, ${a.status}${a.failureCode ? ` (${a.failureCode})` : ''}`,
  );

  if (!attempts.length) {
    return { verdict: 'no_attempt', headline: 'No payment was attempted.', cause: 'The order was created but never paid.', next: 'Pay for the order to continue.', transient: false, evidence };
  }
  if (order.status === 'paid' || order.status === 'shipped' || order.status === 'refunded') {
    const headline = failed.length
      ? `Paid after ${failed.length} failed attempt${failed.length > 1 ? 's' : ''}.`
      : 'The payment succeeded on the first attempt.';
    return { verdict: 'recovered', headline, cause: failed.length ? GUIDANCE[failed.at(-1).failureCode]?.cause ?? 'An earlier attempt failed.' : 'Nothing failed.', next: 'No action needed.', transient: false, evidence };
  }
  const last = failed.at(-1);
  if (!last) return { verdict: 'in_flight', headline: 'A payment is still processing.', cause: 'The provider has not reported a result yet.', next: 'Check again shortly.', transient: true, evidence };
  const guide = GUIDANCE[last.failureCode] ?? { cause: 'The provider reported an error.', next: 'Retry with another method.', transient: false };
  const sameMethod = failed.filter((a) => a.method === last.method).length;
  return {
    verdict: 'failed',
    headline: `Payment failed: ${last.failureCode}.`,
    cause: guide.cause,
    next: sameMethod > 1 ? `${guide.next} This method has now failed ${sameMethod} times.` : guide.next,
    transient: guide.transient,
    failureCode: last.failureCode,
    lastMethod: last.method,
    evidence,
  };
}
