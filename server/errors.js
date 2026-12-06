export class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const badRequest = (code, message, extra) => new AppError(400, code, message, extra);
export const unauthorized = (message = 'Sign in to continue.') => new AppError(401, 'unauthorized', message);
export const forbidden = (message = 'Your role does not allow that.') => new AppError(403, 'forbidden', message);
export const notFound = (what = 'That') => new AppError(404, 'not_found', `${what} was not found.`);
export const conflict = (code, message, extra) => new AppError(409, code, message, extra);
export const invalid = (code, message, extra) => new AppError(422, code, message, extra);
export const tooMany = (retryAfterMs, message = 'Too many attempts.') =>
  new AppError(429, 'rate_limited', message, { retryAfterSeconds: Math.ceil(retryAfterMs / 1000) });

/** A step that ran but did not achieve its goal; carries a recovery hint for the intent engine. */
export class StepFailure extends Error {
  constructor(code, message, { retryable = false, recovery = null } = {}) {
    super(message);
    this.name = 'StepFailure';
    this.code = code;
    this.retryable = retryable;
    this.recovery = recovery;
  }
}
