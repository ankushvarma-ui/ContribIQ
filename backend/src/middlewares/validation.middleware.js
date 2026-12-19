// Request validation with zod.
import { AppError } from '../utils/AppError.js';

/** validate({ params, query, body }) with zod schemas; the cleaned values go to req.valid. */
export function validate(schemas) {
  return (req, res, next) => {
    req.valid = {};
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (!result.success) {
        const details = result.error.issues.map((i) => ({ path: [part, ...i.path].join('.'), message: i.message }));
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request', details);
      }
      req.valid[part] = result.data;
    }
    next();
  };
}
