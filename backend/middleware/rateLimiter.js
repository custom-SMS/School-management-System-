const net = require('net');
const { Ratelimit } = require('@upstash/ratelimit');
const { Redis } = require('@upstash/redis');

// ─── Redis client (reuses existing Upstash credentials) ───────────────────────
let redis;
try {
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    redis = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    });
  }
} catch (err) {
  console.warn('[rateLimiter] Failed to initialise Redis client — rate limiting will be disabled.', err?.message);
}

// ─── Trusted Cloudflare Edge IP Ranges ────────────────────────────────────────
// CF-Connecting-IP is only honored when the immediate upstream proxy IP belongs
// to Cloudflare's published ranges so clients cannot spoof CF-Connecting-IP.
const CLOUDFLARE_CIDRS = [
  ['173.245.48.0', 20],
  ['103.21.244.0', 22],
  ['103.22.200.0', 22],
  ['103.31.4.0', 22],
  ['141.101.64.0', 18],
  ['108.162.192.0', 18],
  ['190.93.240.0', 20],
  ['188.114.96.0', 20],
  ['197.234.240.0', 22],
  ['198.41.128.0', 17],
  ['162.158.0.0', 15],
  ['104.16.0.0', 13],
  ['104.24.0.0', 14],
  ['172.64.0.0', 13],
  ['131.0.72.0', 22],
  ['2400:cb00::', 32],
  ['2606:4700::', 32],
  ['2803:f800::', 32],
  ['2405:b500::', 32],
  ['2405:8100::', 32],
  ['2a06:98c0::', 29],
  ['2c0f:f248::', 32],
];

const cloudflareBlockList = new net.BlockList();
CLOUDFLARE_CIDRS.forEach(([addr, prefix]) => {
  cloudflareBlockList.addSubnet(addr, prefix, net.isIP(addr) === 6 ? 'ipv6' : 'ipv4');
});

const normalizeIp = (rawIp) => {
  if (!rawIp) return null;
  let ip = String(rawIp).trim();
  if (!ip) return null;
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  return net.isIP(ip) ? ip : null;
};

const isCloudflareIp = (ip) => {
  const family = net.isIP(ip);
  if (!family) return false;
  return cloudflareBlockList.check(ip, family === 6 ? 'ipv6' : 'ipv4');
};

// ─── Helper: Safely extract real client IP ────────────────────────────────────
// Never read raw X-Forwarded-For from the request; rely on Express `req.ip`
// (computed from trusted proxy hops) and only honor CF-Connecting-IP when the
// upstream hop itself is a verified Cloudflare IP.
const getClientIp = (req) => {
  const resolvedIp = normalizeIp(req.ip || req.socket?.remoteAddress) || '127.0.0.1';
  const cfConnectingIp = normalizeIp(req.headers?.['cf-connecting-ip']);
  if (cfConnectingIp && isCloudflareIp(resolvedIp)) {
    return cfConnectingIp;
  }
  return resolvedIp;
};

const isLoopbackIp = (ip) => {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1' || ip === 'localhost';
};

// ─── Helper: build an Express middleware from an @upstash/ratelimit instance ──
const buildLimiter = (ratelimit, identifier) => async (req, res, next) => {
  // Graceful fallback: if Redis is not available, skip rate limiting
  if (!redis || !ratelimit) {
    return next();
  }

  // Bypass rate limiting on local loopback IP only during local development
  const clientIp = getClientIp(req);
  if (process.env.NODE_ENV === 'development' && isLoopbackIp(clientIp)) {
    return next();
  }

  try {
    const key = identifier(req);
    const { success, limit, remaining, reset } = await ratelimit.limit(key);

    // Set standard rate-limit headers
    res.setHeader('X-RateLimit-Limit', limit);
    res.setHeader('X-RateLimit-Remaining', remaining);
    res.setHeader('X-RateLimit-Reset', new Date(reset).toISOString());

    if (!success) {
      return res.status(429).json({
        message: 'Too many login or request attempts. Please try again in a few minutes.',
        retryAfter: new Date(reset).toISOString(),
      });
    }

    next();
  } catch (err) {
    // If Upstash is unreachable, log and let the request through (fail open)
    console.warn('[rateLimiter] Rate limit check failed — allowing request.', err?.message);
    next();
  }
};

// ─── Tier 1: Auth Limiter ─────────────────────────────────────────────────────
// Strict: 10 requests per 15 minutes, keyed strictly by trusted client IP so
// rotating identifiers or spoofed X-Forwarded-For headers cannot reset the counter.
const authRatelimit = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(10, '15 m'),
      analytics: true,
      prefix: 'sms:v2:auth',
    })
  : null;

const authLimiter = buildLimiter(authRatelimit, (req) => {
  return `auth:ip:${getClientIp(req)}`;
});

// ─── Per-Account Failed Login Protection ──────────────────────────────────────
// Blocks distributed brute-force attempts targeting the same account across many IPs.
const ACCOUNT_FAIL_LIMIT = 10;
const ACCOUNT_FAIL_WINDOW_SECONDS = 15 * 60;
const ACCOUNT_FAIL_WINDOW_MS = ACCOUNT_FAIL_WINDOW_SECONDS * 1000;
const inMemoryAccountFailures = new Map();

const normalizeAccountKey = (identifier) => {
  const clean = String(identifier || '').toLowerCase().trim();
  return clean ? `sms:v2:auth:acct:${clean}` : null;
};

const checkAccountLoginLimit = async (identifier) => {
  const key = normalizeAccountKey(identifier);
  if (!key) return { allowed: true };

  if (redis) {
    try {
      const count = Number((await redis.get(key)) || 0);
      if (count >= ACCOUNT_FAIL_LIMIT) {
        const ttlSec = Number(await redis.ttl(key));
        const retryMs = ttlSec > 0 ? ttlSec * 1000 : ACCOUNT_FAIL_WINDOW_MS;
        return { allowed: false, retryAfter: new Date(Date.now() + retryMs).toISOString() };
      }
      return { allowed: true };
    } catch (err) {
      console.warn('[rateLimiter] Redis account limit check failed — falling back to memory.', err?.message);
    }
  }

  const now = Date.now();
  const entry = inMemoryAccountFailures.get(key);
  if (entry && entry.expiresAt > now) {
    if (entry.count >= ACCOUNT_FAIL_LIMIT) {
      return { allowed: false, retryAfter: new Date(entry.expiresAt).toISOString() };
    }
    return { allowed: true };
  }
  if (entry) inMemoryAccountFailures.delete(key);
  return { allowed: true };
};

const recordFailedLoginAttempt = async (identifier) => {
  const key = normalizeAccountKey(identifier);
  if (!key) return;

  if (redis) {
    try {
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, ACCOUNT_FAIL_WINDOW_SECONDS);
      }
      return;
    } catch (err) {
      console.warn('[rateLimiter] Redis failed-login increment failed — falling back to memory.', err?.message);
    }
  }

  const now = Date.now();
  const entry = inMemoryAccountFailures.get(key);
  if (!entry || entry.expiresAt <= now) {
    inMemoryAccountFailures.set(key, { count: 1, expiresAt: now + ACCOUNT_FAIL_WINDOW_MS });
  } else {
    entry.count += 1;
  }
};

const clearFailedLoginAttempts = async (identifier) => {
  const key = normalizeAccountKey(identifier);
  if (!key) return;

  if (redis) {
    try {
      await redis.del(key);
    } catch (err) {
      console.warn('[rateLimiter] Redis failed-login clear failed.', err?.message);
    }
  }
  inMemoryAccountFailures.delete(key);
};

// ─── Tier 2: Global API Limiter ───────────────────────────────────────────────
// Moderate: 100 requests per minute, keyed by userId or IP.
const apiRatelimit = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(100, '1 m'),
      analytics: true,
      prefix: 'sms:v2:api',
    })
  : null;

const apiLimiter = buildLimiter(apiRatelimit, (req) => {
  const userId = req.user?._id || req.user?.id;
  if (userId) return `user:${userId}`;
  return `ip:${getClientIp(req)}`;
});

// ─── Tier 3: Sensitive Operations Limiter ────────────────────────────────────
// 30 requests per minute, keyed by userId or IP.
const sensitiveRatelimit = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(30, '1 m'),
      analytics: true,
      prefix: 'sms:v2:sensitive',
    })
  : null;

const sensitiveLimiter = buildLimiter(sensitiveRatelimit, (req) => {
  const userId = req.user?._id || req.user?.id;
  if (userId) return `user:${userId}`;
  return `ip:${getClientIp(req)}`;
});

module.exports = {
  authLimiter,
  apiLimiter,
  sensitiveLimiter,
  getClientIp,
  checkAccountLoginLimit,
  recordFailedLoginAttempt,
  clearFailedLoginAttempts,
  _inMemoryAccountFailures: inMemoryAccountFailures,
};
