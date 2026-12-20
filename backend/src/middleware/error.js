import { HttpError } from '../errors.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

// Single error handler: never leaks stack traces or SQL to the client.
export function errorHandler(config) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({
        error: { code: err.code, message: err.message, details: err.details },
      });
    }
    if (err?.type === 'entity.parse.failed') {
      return res
        .status(400)
        .json({ error: { code: 'VALIDATION_ERROR', message: 'Malformed JSON body' } });
    }
    if (err?.type === 'entity.too.large') {
      return res
        .status(413)
        .json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' } });
    }
    if (err?.message === 'Not allowed by CORS') {
      return res.status(403).json({ error: { code: 'CORS', message: 'Origin not allowed' } });
    }
    if (!config.isTest) console.error(err);
    return res
      .status(500)
      .json({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
  };
}
