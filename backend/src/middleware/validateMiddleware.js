const { z } = require('zod')

/**
 * Centralized Zod validation middleware for body, query, and params.
 * Strips unknown keys / blocks NoSQL operator objects when strict schemas are used.
 */
function validate({ body, query, params } = {}) {
  return (req, res, next) => {
    try {
      if (params) {
        const result = params.safeParse(req.params)
        if (!result.success) {
          const errors = formatZodErrors(result.error)
          return res.status(400).json({
            message: buildValidationMessage(errors, 'Invalid URL parameters'),
            errors,
          })
        }
        req.validatedParams = result.data
      }

      if (query) {
        const result = query.safeParse(req.query)
        if (!result.success) {
          const errors = formatZodErrors(result.error)
          return res.status(400).json({
            message: buildValidationMessage(errors, 'Invalid query parameters'),
            errors,
          })
        }
        req.validatedQuery = result.data
      }

      if (body) {
        const result = body.safeParse(req.body)
        if (!result.success) {
          const errors = formatZodErrors(result.error)
          return res.status(400).json({
            message: buildValidationMessage(errors, 'Validation failed'),
            errors,
          })
        }
        req.body = result.data
      }

      return next()
    } catch (err) {
      return next(err)
    }
  }
}

function formatZodErrors(zodError) {
  return zodError.issues.map((issue) => ({
    field: issue.path.join('.') || 'root',
    message: issue.message,
  }))
}

function buildValidationMessage(errors, fallback) {
  const details = errors
    .map((item) => item.message)
    .filter(Boolean)
  return details.length > 0 ? details.join('. ') : fallback
}

const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, 'Must be a valid 24-character ID')

module.exports = {
  validate,
  objectIdSchema,
  z,
}
