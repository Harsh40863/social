'use strict';

/**
 * validateRequest — wraps a Zod schema and validates req.body.
 * Returns 422 with structured field errors on failure.
 *
 * @param {import('zod').ZodTypeAny} schema
 */
const validateRequest = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);

  if (!result.success) {
    // Zod v4 uses `.issues`, v3 used `.errors` (keep both for compatibility)
    const issues = result.error.issues ?? result.error.errors ?? [];
    const errors = issues.map((e) => ({
      field: e.path.join('.'),
      message: e.message,
    }));
    return res.status(422).json({
      success: false,
      message: 'Validation failed',
      errors,
    });
  }

  // Replace req.body with parsed+coerced data from Zod
  req.body = result.data;
  next();
};

module.exports = validateRequest;
