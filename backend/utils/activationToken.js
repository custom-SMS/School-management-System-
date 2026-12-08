const crypto = require('crypto');

const ACTIVATION_PREFIX = 'activation:';
const DEFAULT_EXPIRY_HOURS = 48;

const hashActivationToken = (rawToken) => {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
};

const getActivationKey = (rawToken) => `${ACTIVATION_PREFIX}${hashActivationToken(rawToken)}`;

const getFrontendBaseUrl = (req = null) => {
  const configured = (process.env.FRONTEND_URL || '')
    .split(',')
    .map((u) => u.trim())
    .find(Boolean);
  if (configured) return configured.replace(/\/+$/, '');
  const origin = req?.headers?.origin;
  if (origin) return String(origin).trim().replace(/\/+$/, '');
  return 'https://school-management-system-iota-woad.vercel.app';
};

const buildActivationUrl = (rawToken, req = null) => {
  const baseUrl = getFrontendBaseUrl(req);
  return `${baseUrl}/activate-account?token=${encodeURIComponent(rawToken)}`;
};

/**
 * Create a single-use account activation token stored as a SHA-256 hash in SystemSetting
 * so no schema migration is required across environments.
 */
const createActivationToken = async (
  prismaClient,
  { userId, role, email = null, identifier = null, expiresInHours = DEFAULT_EXPIRY_HOURS }
) => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const key = getActivationKey(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiresInHours * 60 * 60 * 1000);

  await prismaClient.systemSetting.upsert({
    where: { key },
    update: {
      value: {
        userId,
        role,
        email,
        identifier,
        createdAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
      },
    },
    create: {
      key,
      value: {
        userId,
        role,
        email,
        identifier,
        createdAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
      },
    },
  });

  return rawToken;
};

/**
 * Atomically verify and consume a single-use activation token.
 */
const consumeActivationToken = async (prismaClient, rawToken) => {
  const cleanToken = String(rawToken || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(cleanToken)) {
    return { ok: false, status: 400, message: 'Invalid or already used activation link.' };
  }

  const key = getActivationKey(cleanToken);

  const result = await prismaClient.$transaction(async (tx) => {
    const existing = await tx.systemSetting.findUnique({ where: { key } });
    if (!existing || !existing.value) {
      return { ok: false, status: 400, message: 'Invalid or already used activation link.' };
    }

    const deleted = await tx.systemSetting.deleteMany({ where: { key } });
    if (!deleted || deleted.count !== 1) {
      return { ok: false, status: 400, message: 'Invalid or already used activation link.' };
    }

    const payload = existing.value;
    if (!payload.userId || !payload.expiresAt || new Date(payload.expiresAt) <= new Date()) {
      return { ok: false, status: 400, message: 'Activation link has expired. Please contact the school administration.' };
    }

    return { ok: true, payload };
  });

  return result;
};

module.exports = {
  createActivationToken,
  consumeActivationToken,
  buildActivationUrl,
  hashActivationToken,
};
