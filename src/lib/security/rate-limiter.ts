/**
 * Simple in-memory rate limiter
 * For production, migrate to Redis/Upstash for distributed rate limiting
 */

type RateLimitRecord = {
  count: number;
  resetAt: number;
};

export class RateLimiter {
  private records = new Map<string, RateLimitRecord>();
  private cleanupInterval: NodeJS.Timeout;

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
  ) {
    // Cleanup old records every 5 minutes
    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, 5 * 60 * 1000);

    // Prevent the interval from blocking process exit
    if (this.cleanupInterval.unref) {
      this.cleanupInterval.unref();
    }
  }

  /**
   * Check if request is allowed for the given identifier
   * @param identifier - Usually IP address or user ID
   * @returns { allowed: boolean, remaining: number, resetAt: number }
   */
  check(identifier: string): {
    allowed: boolean;
    remaining: number;
    resetAt: number;
    retryAfter?: number;
  } {
    const now = Date.now();
    let record = this.records.get(identifier);

    // Create new record if doesn't exist or window expired
    if (!record || now >= record.resetAt) {
      record = {
        count: 1,
        resetAt: now + this.windowMs,
      };
      this.records.set(identifier, record);

      return {
        allowed: true,
        remaining: this.maxRequests - 1,
        resetAt: record.resetAt,
      };
    }

    // Increment count
    record.count += 1;

    // Check if limit exceeded
    if (record.count > this.maxRequests) {
      const retryAfter = Math.ceil((record.resetAt - now) / 1000);
      return {
        allowed: false,
        remaining: 0,
        resetAt: record.resetAt,
        retryAfter,
      };
    }

    return {
      allowed: true,
      remaining: this.maxRequests - record.count,
      resetAt: record.resetAt,
    };
  }

  /**
   * Reset rate limit for a specific identifier
   */
  reset(identifier: string): void {
    this.records.delete(identifier);
  }

  /**
   * Cleanup expired records
   */
  private cleanup(): void {
    const now = Date.now();
    for (const [key, record] of this.records.entries()) {
      if (now >= record.resetAt) {
        this.records.delete(key);
      }
    }
  }

  /**
   * Get current stats (for monitoring)
   */
  getStats(): {
    totalIdentifiers: number;
    activeIdentifiers: number;
  } {
    const now = Date.now();
    let activeCount = 0;

    for (const record of this.records.values()) {
      if (now < record.resetAt) {
        activeCount++;
      }
    }

    return {
      totalIdentifiers: this.records.size,
      activeIdentifiers: activeCount,
    };
  }

  /**
   * Cleanup on destroy
   */
  destroy(): void {
    clearInterval(this.cleanupInterval);
    this.records.clear();
  }
}

// Rate limiter instances for different endpoints
export const searchRateLimiter = new RateLimiter(
  5, // 5 requests
  60 * 60 * 1000, // per hour
);

export const exportRateLimiter = new RateLimiter(
  20, // 20 exports
  60 * 60 * 1000, // per hour
);

export const progressRateLimiter = new RateLimiter(
  100, // 100 SSE connections
  60 * 60 * 1000, // per hour
);

/**
 * Helper to get client IP from NextRequest
 */
export function getClientIp(request: Request): string {
  // Try to get real IP from headers (if behind proxy)
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0].trim();
  }

  const realIp = request.headers.get('x-real-ip');
  if (realIp) {
    return realIp;
  }

  // Fallback to generic identifier
  return 'unknown';
}
