import type { H3Event } from 'h3'
import { setResponseHeader } from 'h3'

interface RateBucket {
  timestamps: number[]
}

const buckets = new Map<string, RateBucket>()
let lastCleanupMs = Date.now()

function cleanupStaleBuckets(now: number, maxWindowMs: number) {
  if (now - lastCleanupMs < 60_000) return
  lastCleanupMs = now
  for (const [key, bucket] of buckets.entries()) {
    bucket.timestamps = bucket.timestamps.filter(ts => now - ts < maxWindowMs)
    if (bucket.timestamps.length === 0) {
      buckets.delete(key)
    }
  }
}

/**
 * Per-user sliding-window rate limiter for AI & external-fetch endpoints.
 * Protects Gemini API free-tier quota against loops or abuse.
 */
export function enforceRateLimit(
  event: H3Event,
  userId: string,
  options: {
    bucket: string
    maxRequests: number
    windowMs?: number
  },
) {
  const windowMs = options.windowMs ?? 60_000
  const now = Date.now()
  cleanupStaleBuckets(now, Math.max(windowMs, 120_000))

  const key = `${options.bucket}:${userId}`
  const existing = buckets.get(key) || { timestamps: [] }
  const recent = existing.timestamps.filter(ts => now - ts < windowMs)

  if (recent.length >= options.maxRequests) {
    const oldest = recent[0] || now
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000))
    setResponseHeader(event, 'Retry-After', String(retryAfterSec))
    throw createError({
      statusCode: 429,
      statusMessage: 'Too Many Requests',
      message: `Забагато запитів до ШІ. Спробуйте ще раз через ${retryAfterSec} сек.`,
    })
  }

  recent.push(now)
  buckets.set(key, { timestamps: recent })
}
