process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.local';
process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-token';

const mockBuckets = new Map();
const mockKvStore = new Map();

jest.mock('@upstash/redis', () => ({
  Redis: jest.fn().mockImplementation(() => ({
    get: jest.fn(async (k) => (mockKvStore.has(k) ? mockKvStore.get(k) : null)),
    incr: jest.fn(async (k) => {
      const next = Number(mockKvStore.get(k) || 0) + 1;
      mockKvStore.set(k, next);
      return next;
    }),
    expire: jest.fn(async () => 1),
    ttl: jest.fn(async () => 900),
    del: jest.fn(async (k) => {
      mockKvStore.delete(k);
      return 1;
    }),
  })),
}));

jest.mock('@upstash/ratelimit', () => {
  const RatelimitMock = jest.fn().mockImplementation(({ limiter, prefix }) => ({
    limit: jest.fn(async (key) => {
      const fullKey = `${prefix}:${key}`;
      const max = limiter.limit;
      const used = (mockBuckets.get(fullKey) || 0) + 1;
      mockBuckets.set(fullKey, used);
      const success = used <= max;
      const remaining = Math.max(0, max - used);
      return {
        success,
        limit: max,
        remaining,
        reset: Date.now() + 60_000,
      };
    }),
  }));
  RatelimitMock.slidingWindow = jest.fn((limit, window) => ({ limit, window }));
  return { Ratelimit: RatelimitMock };
});

const bcrypt = require('bcryptjs');
let passwordHash;

const mockUsers = [];
const mockPrisma = {
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  academicYear: { findFirst: jest.fn().mockResolvedValue(null) },
  user: {
    findFirst: jest.fn(async ({ where }) => mockUsers.find((u) => u.email === where?.email) || null),
  },
  student: { findFirst: jest.fn().mockResolvedValue(null) },
  teacher: { findFirst: jest.fn().mockResolvedValue(null) },
  parent: { findFirst: jest.fn().mockResolvedValue(null) },
  userScope: { findFirst: jest.fn().mockResolvedValue(null) },
  systemSetting: {
    findMany: jest.fn().mockResolvedValue([]),
  },
};

jest.mock('../prisma', () => mockPrisma);

const request = require('supertest');
const app = require('../server');
const { getClientIp, _inMemoryAccountFailures } = require('../middleware/rateLimiter');

describe('F-05 Rate Limiter X-Forwarded-For Spoofing & Brute-Force Protection', () => {
  beforeAll(async () => {
    passwordHash = await bcrypt.hash('CorrectPass123!', 6);
    mockUsers.push({
      id: 'user-1',
      name: 'Victim User',
      email: 'victim@school.test',
      password: passwordHash,
      role: 'Admin',
      isActive: true,
    });
  });

  beforeEach(() => {
    mockBuckets.clear();
    mockKvStore.clear();
    _inMemoryAccountFailures.clear();
  });

  it('keeps counting POST /api/auth/login from the same connection despite varying X-Forwarded-For and identifiers, returning 429 after 10 requests', async () => {
    // Simulate a reverse proxy appending the real client/edge IP (198.51.100.50) to the right
    // of a client-spoofed X-Forwarded-For value.
    for (let i = 1; i <= 10; i += 1) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', `203.0.113.${i}, 198.51.100.50`)
        .send({ identifier: `target${i}@school.test`, password: 'wrong' });

      expect(res.statusCode).toBe(400);
      expect(res.headers['x-ratelimit-limit']).toBe('10');
      expect(res.headers['x-ratelimit-remaining']).toBe(String(10 - i));
    }

    const blockedRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.99, 198.51.100.50')
      .send({ identifier: 'fresh.account@school.test', password: 'wrong' });

    expect(blockedRes.statusCode).toBe(429);
    expect(blockedRes.headers['x-ratelimit-remaining']).toBe('0');
  });

  it('keeps decrementing the global API limiter on GET /api/settings/public even when X-Forwarded-For and CF-Connecting-IP rotate from a non-Cloudflare source', async () => {
    const r1 = await request(app)
      .get('/api/settings/public')
      .set('X-Forwarded-For', '198.51.100.1, 198.51.100.50')
      .set('CF-Connecting-IP', '203.0.113.10');
    const r2 = await request(app)
      .get('/api/settings/public')
      .set('X-Forwarded-For', '198.51.100.2, 198.51.100.50')
      .set('CF-Connecting-IP', '203.0.113.11');
    const r3 = await request(app)
      .get('/api/settings/public')
      .set('X-Forwarded-For', '198.51.100.3, 198.51.100.50')
      .set('CF-Connecting-IP', '203.0.113.12');

    expect(r1.statusCode).toBe(200);
    expect(r1.headers['x-ratelimit-remaining']).toBe('99');
    expect(r2.headers['x-ratelimit-remaining']).toBe('98');
    expect(r3.headers['x-ratelimit-remaining']).toBe('97');
  });

  it('ignores spoofed CF-Connecting-IP from non-Cloudflare IPs and honors CF-Connecting-IP only from Cloudflare CIDRs', () => {
    const nonCfReq = {
      ip: '198.51.100.42',
      headers: {
        'x-forwarded-for': '203.0.113.1',
        'cf-connecting-ip': '203.0.113.99',
      },
      socket: { remoteAddress: '198.51.100.42' },
    };
    expect(getClientIp(nonCfReq)).toBe('198.51.100.42');

    const cfReq = {
      ip: '::ffff:104.16.10.20', // Cloudflare IPv4 CIDR 104.16.0.0/13
      headers: {
        'x-forwarded-for': '203.0.113.1',
        'cf-connecting-ip': '192.0.2.55',
      },
      socket: { remoteAddress: '::ffff:104.16.10.20' },
    };
    expect(getClientIp(cfReq)).toBe('192.0.2.55');
  });

  it('enforces per-account 429 lockout across distributed source IPs and resets on valid login', async () => {
    // Send 10 failed logins from 10 distinct Cloudflare client IPs (never tripping the per-IP authLimiter)
    for (let i = 1; i <= 10; i += 1) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', '104.16.10.20')
        .set('CF-Connecting-IP', `192.0.2.${i}`)
        .send({ identifier: 'victim@school.test', password: 'WrongPassword!' });

      expect(res.statusCode).toBe(400);
    }

    // 11th attempt from a brand-new IP must be blocked with 429 due to per-account lockout
    const lockedRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '104.16.10.21')
      .set('CF-Connecting-IP', '192.0.2.200')
      .send({ identifier: 'victim@school.test', password: 'CorrectPass123!' });

    expect(lockedRes.statusCode).toBe(429);

    // Clear account failures (simulating expiry) and verify valid login succeeds and resets counters
    mockKvStore.clear();
    const okRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '104.16.10.22')
      .set('CF-Connecting-IP', '192.0.2.201')
      .send({ identifier: 'victim@school.test', password: 'CorrectPass123!' });

    expect(okRes.statusCode).toBe(200);
    expect(okRes.body).toHaveProperty('token');
  });
});
