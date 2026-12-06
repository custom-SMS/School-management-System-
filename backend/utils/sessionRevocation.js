const crypto = require('crypto');
const prisma = require('../prisma');
const { getRedis } = require('./upstashRedis');

const REVOKED_JTI_PREFIX = 'revoked_jti:';
const REVOKED_TOK_PREFIX = 'revoked_tok:';
const SESSION_VERSION_PREFIX = 'user_session_version:';
const DEFAULT_REVOCATION_TTL_MS = 24 * 60 * 60 * 1000;

// Process-local fallback used when tests mock Prisma without SystemSetting
// or run in NODE_ENV=test without a live database.
const memoryRevoked = new Map();
const memoryVersions = new Map();

function hasSystemSettingModel() {
  return (
    typeof prisma?.systemSetting?.findUnique === 'function' &&
    typeof prisma?.systemSetting?.upsert === 'function'
  );
}

function hasRedisConfigured() {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

function isDbConnectionError(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.code === 'P1001' || err.code === 'P1002' || err.code === 'ECONNREFUSED') {
    return true;
  }
  if (err.name === 'PrismaClientInitializationError') return true;
  const msg = typeof err.message === 'string' ? err.message : '';
  return msg.includes("Can't reach database");
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function getRevocationKey(decoded, rawToken) {
  if (decoded?.jti && typeof decoded.jti === 'string') {
    return `${REVOKED_JTI_PREFIX}${decoded.jti}`;
  }
  if (rawToken && typeof rawToken === 'string') {
    return `${REVOKED_TOK_PREFIX}${hashToken(rawToken)}`;
  }
  return null;
}

function getExpiryMs(decoded) {
  if (typeof decoded?.exp === 'number' && Number.isFinite(decoded.exp)) {
    return decoded.exp * 1000;
  }
  return Date.now() + DEFAULT_REVOCATION_TTL_MS;
}

function pruneExpiredMemory() {
  const now = Date.now();
  for (const [k, exp] of memoryRevoked.entries()) {
    if (exp <= now) memoryRevoked.delete(k);
  }
}

/**
 * Revoke a specific JWT (by jti claim or raw token hash fallback) until it expires.
 */
async function revokeToken({ token, decoded }) {
  const key = getRevocationKey(decoded, token);
  if (!key) return false;

  const expiresAt = getExpiryMs(decoded);
  if (expiresAt <= Date.now()) {
    // Already expired; no need to store.
    return true;
  }

  const ttlSeconds = Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000));
  pruneExpiredMemory();
  memoryRevoked.set(key, expiresAt);

  if (hasRedisConfigured()) {
    try {
      await getRedis().set(key, '1', { ex: ttlSeconds });
    } catch (err) {
      console.error('[sessionRevocation] Redis revoke failed:', err?.message || err);
    }
  }

  if (hasSystemSettingModel()) {
    try {
      await prisma.systemSetting.upsert({
        where: { key },
        update: {
          value: {
            userId: decoded?._id || null,
            expiresAt,
            revokedAt: Date.now(),
          },
        },
        create: {
          key,
          value: {
            userId: decoded?._id || null,
            expiresAt,
            revokedAt: Date.now(),
          },
        },
      });
    } catch (err) {
      if (!(process.env.NODE_ENV === 'test' && isDbConnectionError(err))) {
        throw err;
      }
    }
  }

  return true;
}

async function isKeyRevoked(key) {
  if (!key) return false;

  const memExp = memoryRevoked.get(key);
  if (typeof memExp === 'number') {
    if (memExp > Date.now()) return true;
    memoryRevoked.delete(key);
  }

  if (hasRedisConfigured()) {
    try {
      const hit = await getRedis().get(key);
      if (hit !== null && hit !== undefined) {
        return true;
      }
    } catch (err) {
      console.error('[sessionRevocation] Redis lookup failed:', err?.message || err);
    }
  }

  if (hasSystemSettingModel()) {
    try {
      const row = await prisma.systemSetting.findUnique({ where: { key } });
      if (row?.value) {
        const exp = Number(row.value.expiresAt || 0);
        if (!exp || exp > Date.now()) {
          return true;
        }
        // Opportunistic cleanup of expired revocation entries
        if (typeof prisma.systemSetting.deleteMany === 'function') {
          prisma.systemSetting.deleteMany({ where: { key } }).catch(() => {});
        }
      }
    } catch (err) {
      if (!(process.env.NODE_ENV === 'test' && isDbConnectionError(err))) {
        throw err;
      }
    }
  }

  return false;
}

/**
 * Read a user's current session version (defaults to 1).
 */
async function getUserSessionVersion(userId) {
  if (!userId) return 1;
  const key = `${SESSION_VERSION_PREFIX}${userId}`;
  let version = memoryVersions.get(userId) || 1;

  if (hasRedisConfigured()) {
    try {
      const redisVal = await getRedis().get(key);
      if (redisVal !== null && redisVal !== undefined) {
        const parsed = Number(redisVal);
        if (Number.isFinite(parsed) && parsed >= 1) {
          version = Math.max(version, parsed);
        }
      }
    } catch (err) {
      console.error('[sessionRevocation] Redis version read failed:', err?.message || err);
    }
  }

  if (hasSystemSettingModel()) {
    try {
      const row = await prisma.systemSetting.findUnique({ where: { key } });
      const dbVersion = Number(row?.value?.version);
      if (Number.isFinite(dbVersion) && dbVersion >= 1) {
        version = Math.max(version, dbVersion);
      }
    } catch (err) {
      if (!(process.env.NODE_ENV === 'test' && isDbConnectionError(err))) {
        throw err;
      }
    }
  }

  return version;
}

/**
 * Increment a user's session version so all previously issued JWTs become invalid.
 */
async function bumpUserSessionVersion(userId) {
  if (!userId) return 1;
  const key = `${SESSION_VERSION_PREFIX}${userId}`;
  const current = await getUserSessionVersion(userId);
  const nextVersion = current + 1;
  memoryVersions.set(userId, nextVersion);

  if (hasRedisConfigured()) {
    try {
      await getRedis().set(key, String(nextVersion));
    } catch (err) {
      console.error('[sessionRevocation] Redis version bump failed:', err?.message || err);
    }
  }

  if (hasSystemSettingModel()) {
    try {
      await prisma.systemSetting.upsert({
        where: { key },
        update: { value: { version: nextVersion, updatedAt: Date.now() } },
        create: { key, value: { version: nextVersion, updatedAt: Date.now() } },
      });
    } catch (err) {
      if (!(process.env.NODE_ENV === 'test' && isDbConnectionError(err))) {
        throw err;
      }
    }
  }

  return nextVersion;
}

/**
 * Validate that a verified JWT has not been revoked on logout, superseded by a
 * session version bump (password/role/status change), or tied to a disabled account.
 */
async function validateActiveSession({ token, decoded }) {
  if (!decoded || typeof decoded !== 'object') {
    return { valid: false, reason: 'invalid_token' };
  }

  const jtiKey = decoded.jti ? `${REVOKED_JTI_PREFIX}${decoded.jti}` : null;
  const tokKey = token ? `${REVOKED_TOK_PREFIX}${hashToken(token)}` : null;

  if (jtiKey && (await isKeyRevoked(jtiKey))) {
    return { valid: false, reason: 'revoked' };
  }
  if (tokKey && (await isKeyRevoked(tokKey))) {
    return { valid: false, reason: 'revoked' };
  }

  if (decoded._id && decoded.sv !== undefined) {
    const currentVersion = await getUserSessionVersion(decoded._id);
    if (Number(decoded.sv) < currentVersion) {
      return { valid: false, reason: 'session_invalidated' };
    }
  }

  if (decoded._id && typeof prisma?.user?.findUnique === 'function') {
    try {
      const userRecord = await prisma.user.findUnique({
        where: { id: decoded._id },
        select: { isActive: true },
      });
      if (userRecord && userRecord.isActive === false) {
        return { valid: false, reason: 'account_disabled' };
      }
    } catch (err) {
      if (!(process.env.NODE_ENV === 'test' && isDbConnectionError(err))) {
        throw err;
      }
    }
  }

  return { valid: true };
}

function clearInMemorySessionRevocation() {
  memoryRevoked.clear();
  memoryVersions.clear();
}

module.exports = {
  revokeToken,
  getUserSessionVersion,
  bumpUserSessionVersion,
  validateActiveSession,
  clearInMemorySessionRevocation,
  isDbConnectionError,
};
