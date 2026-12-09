const activeLimiters = []

/**
 * Sliding-window in-memory rate limiter middleware.
 * Sets standard X-RateLimit-* and Retry-After headers.
 */
function createRateLimiter({
  windowMs = 60 * 1000,
  max = 60,
  keyGenerator,
  message = 'Too many requests, please try again later.',
  skip,
} = {}) {
  const buckets = new Map()

  const middleware = (req, res, next) => {
    if (skip && skip(req)) {
      return next()
    }

    const now = Date.now()
    const key = keyGenerator
      ? keyGenerator(req)
      : req.user?._id?.toString() || req.ip || req.socket?.remoteAddress || 'anonymous'

    let timestamps = buckets.get(key) || []
    const cutoff = now - windowMs
    timestamps = timestamps.filter((ts) => ts > cutoff)

    if (timestamps.length >= max) {
      const oldest = timestamps[0]
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000))
      res.setHeader('X-RateLimit-Limit', String(max))
      res.setHeader('X-RateLimit-Remaining', '0')
      res.setHeader('Retry-After', String(retryAfterSec))
      return res.status(429).json({
        message,
        retryAfterSeconds: retryAfterSec,
      })
    }

    timestamps.push(now)
    buckets.set(key, timestamps)

    // Periodically prune map if it grows large
    if (buckets.size > 5000) {
      for (const [k, list] of buckets.entries()) {
        if (!list.length || list[list.length - 1] <= cutoff) {
          buckets.delete(k)
        }
      }
    }

    res.setHeader('X-RateLimit-Limit', String(max))
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - timestamps.length)))
    return next()
  }

  middleware.reset = () => buckets.clear()
  activeLimiters.push(middleware)
  return middleware
}

function resetAllRateLimiters() {
  for (const limiter of activeLimiters) {
    limiter.reset()
  }
}

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 30,
  message: 'Too many authentication attempts. Please wait a few minutes.',
})

const resumeRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RESUME_RATE_LIMIT_MAX) || 8,
  keyGenerator: (req) => `resume:${req.user?._id?.toString() || req.ip}`,
  message: 'Resume evaluation limit reached for this window. Please wait before submitting again.',
})

const syncRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: Number(process.env.SYNC_RATE_LIMIT_MAX) || 12,
  keyGenerator: (req) => `sync:${req.user?._id?.toString() || req.ip}`,
  message: 'Too many profile sync requests. Cached stats remain available.',
})

module.exports = {
  createRateLimiter,
  resetAllRateLimiters,
  authRateLimiter,
  resumeRateLimiter,
  syncRateLimiter,
}
