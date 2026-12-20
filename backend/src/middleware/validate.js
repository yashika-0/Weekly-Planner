import { ZodError } from 'zod';
import { badRequest } from '../errors.js';

// parse(schema, data) -> parsed data, or throws a 400 with field details.
export function parse(schema, data) {
  try {
    return schema.parse(data);
  } catch (err) {
    if (err instanceof ZodError) {
      throw badRequest(
        'Invalid request',
        err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
      );
    }
    throw err;
  }
}
