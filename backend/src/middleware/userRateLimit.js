function createUserRateLimiter({ max = 20, windowMs = 60_000, now = Date.now } = {}) {
  const buckets = new Map()
  let operations = 0

  return function perUserRateLimit(req, res, next) {
    const userId = req.userId
    if (!userId) return res.status(401).json({ message: 'Authentication is required.' })
    const key = String(userId)
    const currentTime = now()
    let bucket = buckets.get(key)
    if (!bucket || currentTime >= bucket.resetAt) {
      bucket = { count: 0, resetAt: currentTime + windowMs }
      buckets.set(key, bucket)
    }
    bucket.count += 1
    res.set('RateLimit-Limit', String(max))
    res.set('RateLimit-Remaining', String(Math.max(0, max - bucket.count)))
    res.set('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)))
    if (bucket.count > max) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - currentTime) / 1000))))
      return res.status(429).json({ code: 'USER_RATE_LIMITED', message: 'Too many analyses were submitted. Try again shortly.' })
    }
    operations += 1
    if (operations % 256 === 0) {
      for (const [bucketUserId, value] of buckets) {
        if (currentTime >= value.resetAt) buckets.delete(bucketUserId)
      }
    }
    return next()
  }
}

module.exports = { createUserRateLimiter }
