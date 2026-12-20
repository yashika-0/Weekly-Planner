export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (what = 'Resource') =>
  new HttpError(404, 'NOT_FOUND', `${what} not found`);
export const badRequest = (message, details) =>
  new HttpError(400, 'VALIDATION_ERROR', message, details);
export const unprocessable = (message, details) =>
  new HttpError(422, 'UNPROCESSABLE', message, details);
export const conflict = (message) => new HttpError(409, 'CONFLICT', message);
export const unauthorized = (message = 'Authentication required') =>
  new HttpError(401, 'UNAUTHORIZED', message);

// Express 4 does not catch rejected promises; wrap async handlers.
export const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
