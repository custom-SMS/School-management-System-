const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

jest.mock('../utils/cache', () => {
  const actual = jest.requireActual('../utils/cache');
  return {
    cacheKey: actual.cacheKey,
    getCachedJson: jest.fn().mockResolvedValue(null),
    setCachedJson: jest.fn().mockResolvedValue(undefined),
    delKey: jest.fn().mockResolvedValue(undefined),
    shouldBypassCache: jest.fn().mockReturnValue(true),
  };
});

jest.mock('../utils/cacheVersions', () => ({
  bumpResourceVersion: jest.fn().mockResolvedValue(1),
  getResourceVersion: jest.fn().mockResolvedValue(1),
}));

const IDS = {
  cashier: '10000000-0000-4000-8000-000000000001',
  superAdmin: '10000000-0000-4000-8000-000000000002',
  branchAdmin: '10000000-0000-4000-8000-000000000003',
  branch1: '20000000-0000-4000-8000-000000000011',
  year1: '30000000-0000-4000-8000-000000000011',
};

const store = {
  users: [],
  userScopes: [],
  systemSettings: new Map(),
  auditLogs: [],
};

const mockPrisma = {
  $connect: jest.fn().mockResolvedValue(undefined),
  $queryRaw: jest.fn().mockResolvedValue([]),
  user: {
    findFirst: jest.fn(({ where }) => {
      const user = store.users.find((u) => {
        if (where?.email && u.email !== where.email) return false;
        if (where?.id && u.id !== where.id) return false;
        return true;
      });
      return Promise.resolve(user ? { ...user } : null);
    }),
    findUnique: jest.fn(({ where, select }) => {
      const user = store.users.find((u) => u.id === where?.id);
      if (!user) return Promise.resolve(null);
      if (!select) return Promise.resolve({ ...user });
      const result = {};
      for (const key of Object.keys(select)) {
        if (select[key]) result[key] = user[key];
      }
      return Promise.resolve(result);
    }),
    update: jest.fn(({ where, data, select }) => {
      const idx = store.users.findIndex((u) => u.id === where?.id);
      if (idx === -1) return Promise.reject(new Error('Not found'));
      store.users[idx] = { ...store.users[idx], ...data };
      const updated = store.users[idx];
      if (!select) return Promise.resolve({ ...updated });
      const result = {};
      for (const key of Object.keys(select)) {
        if (select[key]) result[key] = updated[key];
      }
      return Promise.resolve(result);
    }),
  },
  userScope: {
    findFirst: jest.fn(({ where }) => {
      const scope = store.userScopes.find((s) => s.userId === where?.userId);
      return Promise.resolve(scope ? { ...scope } : null);
    }),
    findUnique: jest.fn(({ where }) => {
      const scope = store.userScopes.find((s) => s.id === where?.id);
      return Promise.resolve(scope ? { ...scope } : null);
    }),
    create: jest.fn(({ data }) => {
      const scope = { id: `scope-${store.userScopes.length + 1}`, ...data };
      store.userScopes.push(scope);
      return Promise.resolve({ ...scope });
    }),
    delete: jest.fn(({ where }) => {
      store.userScopes = store.userScopes.filter((s) => s.id !== where?.id);
      return Promise.resolve({ id: where?.id });
    }),
  },
  student: {
    findFirst: jest.fn().mockResolvedValue(null),
    findMany: jest.fn().mockResolvedValue([]),
  },
  teacher: {
    findFirst: jest.fn().mockResolvedValue(null),
    findUnique: jest.fn().mockResolvedValue(null),
  },
  parent: {
    findFirst: jest.fn().mockResolvedValue(null),
  },
  fee: {
    findMany: jest.fn().mockResolvedValue([]),
  },
  rolePermission: {
    findMany: jest.fn(({ where }) => {
      if (where?.role === 'Cashier') {
        return Promise.resolve([
          { role: 'Cashier', permission: 'manage_fees' },
          { role: 'Cashier', permission: 'verify_payments' },
        ]);
      }
      return Promise.resolve([]);
    }),
    findUnique: jest.fn().mockResolvedValue(null),
  },
  academicYear: {
    findFirst: jest.fn().mockResolvedValue({
      id: IDS.year1,
      year: '2025/2026',
      isActive: true,
      branchId: null,
    }),
    findUnique: jest.fn().mockResolvedValue({
      id: IDS.year1,
      year: '2025/2026',
      isActive: true,
      branchId: null,
    }),
  },
  systemSetting: {
    findUnique: jest.fn(({ where }) => {
      const row = store.systemSettings.get(where?.key);
      return Promise.resolve(row ? { ...row } : null);
    }),
    upsert: jest.fn(({ where, update, create }) => {
      const existing = store.systemSettings.get(where?.key);
      const next = existing
        ? { key: where.key, value: update.value }
        : { key: create.key, value: create.value };
      store.systemSettings.set(where.key, next);
      return Promise.resolve({ ...next });
    }),
    deleteMany: jest.fn(({ where }) => {
      if (where?.key) store.systemSettings.delete(where.key);
      return Promise.resolve({ count: 1 });
    }),
  },
  auditLog: {
    create: jest.fn(({ data }) => {
      store.auditLogs.push(data);
      return Promise.resolve(data);
    }),
  },
};

jest.mock('../prisma', () => mockPrisma);

const request = require('supertest');
const app = require('../server');
const { clearInMemorySessionRevocation } = require('../utils/sessionRevocation');
const { _inMemoryAccountFailures } = require('../middleware/rateLimiter');

describe('F-08: Session token revocation on logout and sensitive events', () => {
  let passwordHash;

  beforeAll(async () => {
    passwordHash = await bcrypt.hash('Password123!', 4);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    clearInMemorySessionRevocation();
    _inMemoryAccountFailures.clear();
    store.systemSettings.clear();
    store.auditLogs = [];
    store.users = [
      {
        id: IDS.cashier,
        name: 'Branch Cashier',
        email: 'cashier@school.com',
        password: passwordHash,
        role: 'Cashier',
        isActive: true,
      },
      {
        id: IDS.superAdmin,
        name: 'Super Admin',
        email: 'super@school.com',
        password: passwordHash,
        role: 'SuperAdmin',
        isActive: true,
      },
      {
        id: IDS.branchAdmin,
        name: 'Branch Admin',
        email: 'admin1@school.com',
        password: passwordHash,
        role: 'Admin',
        isActive: true,
      },
    ];
    store.userScopes = [
      { id: 'scope-cashier', userId: IDS.cashier, scopeType: 'Cashier', schoolId: null, branchId: IDS.branch1, levelId: null },
      { id: 'scope-admin', userId: IDS.branchAdmin, scopeType: 'BranchAdmin', schoolId: null, branchId: IDS.branch1, levelId: null },
    ];
  });

  it('rejects a Bearer token with 401 on protected endpoints immediately after POST /api/auth/logout', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'cashier@school.com', password: 'Password123!' });
    expect(loginRes.statusCode).toBe(200);
    const token = loginRes.body.token;
    expect(token).toBeTruthy();

    const decoded = jwt.decode(token);
    expect(decoded.jti).toBeTruthy();
    expect(decoded.sv).toBe(1);

    // Step 1: Confirm token works before logout
    const beforeLogout = await request(app)
      .get('/api/auth/permissions/me')
      .set('Authorization', `Bearer ${token}`);
    expect(beforeLogout.statusCode).toBe(200);
    expect(beforeLogout.body.permissions).toEqual(['manage_fees', 'verify_payments']);

    // Step 2: Log out using Bearer token
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(logoutRes.statusCode).toBe(200);
    expect(logoutRes.body.message).toBe('Logged out successfully');

    // Step 3: Reuse the exact same Bearer token -> must be 401 everywhere
    const afterLogoutPerm = await request(app)
      .get('/api/auth/permissions/me')
      .set('Authorization', `Bearer ${token}`);
    expect(afterLogoutPerm.statusCode).toBe(401);

    const afterLogoutFees = await request(app)
      .get('/api/fees/structures')
      .set('Authorization', `Bearer ${token}`);
    expect(afterLogoutFees.statusCode).toBe(401);

    const afterLogoutStudents = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${token}`);
    expect(afterLogoutStudents.statusCode).toBe(401);

    // Step 4: Fresh login still issues a valid new session with a new jti
    const reloginRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'cashier@school.com', password: 'Password123!' });
    expect(reloginRes.statusCode).toBe(200);
    expect(reloginRes.body.token).not.toBe(token);

    const freshRes = await request(app)
      .get('/api/auth/permissions/me')
      .set('Authorization', `Bearer ${reloginRes.body.token}`);
    expect(freshRes.statusCode).toBe(200);
  });

  it('revokes cookie-based sessions and legacy tokens without a jti claim on logout', async () => {
    const secret = process.env.JWT_SECRET || 'fallback_secret_key';
    const legacyToken = jwt.sign(
      { _id: IDS.cashier, role: 'Cashier', scopeType: 'Cashier', branchId: IDS.branch1 },
      secret,
      { expiresIn: '1h' }
    );

    const beforeRes = await request(app)
      .get('/api/auth/permissions/me')
      .set('Cookie', [`token=${legacyToken}`]);
    expect(beforeRes.statusCode).toBe(200);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', [`token=${legacyToken}`]);
    expect(logoutRes.statusCode).toBe(200);
    expect(logoutRes.headers['set-cookie']?.[0]).toMatch(/token=;/);

    const afterRes = await request(app)
      .get('/api/auth/permissions/me')
      .set('Cookie', [`token=${legacyToken}`]);
    expect(afterRes.statusCode).toBe(401);

    // Sending both a cookie token and a separate Bearer token on logout revokes both
    const cookieLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'cashier@school.com', password: 'Password123!' });
    const bearerLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'cashier@school.com', password: 'Password123!' });

    const dualLogoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', [`token=${cookieLogin.body.token}`])
      .set('Authorization', `Bearer ${bearerLogin.body.token}`);
    expect(dualLogoutRes.statusCode).toBe(200);

    expect(
      (await request(app).get('/api/auth/permissions/me').set('Cookie', [`token=${cookieLogin.body.token}`])).statusCode
    ).toBe(401);
    expect(
      (await request(app).get('/api/auth/permissions/me').set('Authorization', `Bearer ${bearerLogin.body.token}`)).statusCode
    ).toBe(401);
  });

  it('invalidates all existing user tokens on password reset, role change, and user deactivation', async () => {
    const superLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'super@school.com', password: 'Password123!' });
    const superToken = superLogin.body.token;

    // 1. Password reset invalidates BranchAdmin session
    const adminLogin1 = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'admin1@school.com', password: 'Password123!' });
    const adminToken1 = adminLogin1.body.token;
    expect(
      (await request(app).get('/api/auth/permissions/me').set('Authorization', `Bearer ${adminToken1}`)).statusCode
    ).toBe(200);

    const resetRes = await request(app)
      .post(`/api/users/${IDS.branchAdmin}/reset-password`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ newPassword: 'NewPassword456!' });
    expect(resetRes.statusCode).toBe(200);

    expect(
      (await request(app).get('/api/auth/permissions/me').set('Authorization', `Bearer ${adminToken1}`)).statusCode
    ).toBe(401);

    // 2. Re-login succeeds with incremented sv, then role change invalidates it
    const adminLogin2 = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'admin1@school.com', password: 'NewPassword456!' });
    expect(adminLogin2.statusCode).toBe(200);
    const adminToken2 = adminLogin2.body.token;
    expect(jwt.decode(adminToken2).sv).toBe(2);

    const roleRes = await request(app)
      .patch(`/api/users/${IDS.branchAdmin}/role`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ role: 'SuperAdmin' });
    expect(roleRes.statusCode).toBe(200);

    expect(
      (await request(app).get('/api/auth/permissions/me').set('Authorization', `Bearer ${adminToken2}`)).statusCode
    ).toBe(401);

    // 3. Deactivation invalidates active Cashier session
    const cashierLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'cashier@school.com', password: 'Password123!' });
    const cashierToken = cashierLogin.body.token;

    const disableRes = await request(app)
      .patch(`/api/users/${IDS.cashier}/status`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ isActive: false });
    expect(disableRes.statusCode).toBe(200);

    expect(
      (await request(app).get('/api/auth/permissions/me').set('Authorization', `Bearer ${cashierToken}`)).statusCode
    ).toBe(401);
  });
});
