const { randomUUID } = require('crypto');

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

const mockSentEmails = [];
jest.mock('../utils/sendEmail', () => ({
  sendEmail: jest.fn(async (to, subject, html) => {
    mockSentEmails.push({ to, subject, html });
    return { success: true };
  }),
}));

const IDS = {
  school: '10000000-0000-4000-8000-000000000001',
  branch1: '10000000-0000-4000-8000-000000000011',
  branch3: '10000000-0000-4000-8000-000000000033',
  activeYear: '20000000-0000-4000-8000-000000000001',
  b1Class: '30000000-0000-4000-8000-000000000011',
  b3Class: '30000000-0000-4000-8000-000000000031',
};

const store = {
  academicYears: [
    {
      id: IDS.activeYear,
      year: '2025/2026',
      branchId: null,
      isActive: true,
      registrationStart: new Date(Date.now() - 86_400_000),
      registrationEnd: new Date(Date.now() + 30 * 86_400_000),
      createdAt: new Date('2025-09-01'),
    },
  ],
  rolePermissions: [],
  classes: [
    { id: IDS.b1Class, name: 'Grade 1', grade: 'Grade 1', branchId: IDS.branch1, academicYearId: IDS.activeYear, studentIds: [] },
    { id: IDS.b3Class, name: 'Grade 1', grade: 'Grade 1', branchId: IDS.branch3, academicYearId: IDS.activeYear, studentIds: [] },
  ],
  feeStructures: [
    { id: 'fs-1', grade: 'Grade 1', amount: 1500, tuitionFee: 1500 },
  ],
  users: [],
  students: [],
  parents: [],
  enrollments: [],
  systemSettings: [],
  counters: { studentId: 0 },
  auditLogs: [],
};

function resetStore() {
  store.rolePermissions = [
    { role: 'Admin', permission: 'student_registration' },
    { role: 'Teacher', permission: 'student_registration' },
  ];
  store.classes.forEach((c) => { c.studentIds = []; });
  store.users = [];
  store.students = [];
  store.parents = [];
  store.enrollments = [];
  store.systemSettings = [];
  store.counters = { studentId: 0 };
  store.auditLogs = [];
  mockSentEmails.length = 0;
}

const mockPrisma = {
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  $transaction: jest.fn(async (arg) => (typeof arg === 'function' ? arg(mockPrisma) : Promise.all(arg))),
  academicYear: {
    findFirst: jest.fn(async () => store.academicYears[0] || null),
    findUnique: jest.fn(async ({ where }) => store.academicYears.find((y) => y.id === where.id) || null),
  },
  rolePermission: {
    findUnique: jest.fn(async ({ where }) => {
      const rp = where?.role_permission;
      if (!rp) return null;
      const found = store.rolePermissions.find((p) => p.role === rp.role && p.permission === rp.permission);
      return found ? { id: `${found.role}-${found.permission}`, ...found } : null;
    }),
  },
  user: {
    findFirst: jest.fn(async ({ where }) => {
      if (where?.email) return store.users.find((u) => u.email === where.email) || null;
      return null;
    }),
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), isActive: true, ...data };
      store.users.push(created);
      return { ...created };
    }),
    update: jest.fn(async ({ where, data }) => {
      const u = store.users.find((item) => item.id === where.id);
      if (!u) throw new Error('User not found');
      Object.assign(u, data);
      return { ...u };
    }),
    delete: jest.fn(async ({ where }) => {
      const idx = store.users.findIndex((u) => u.id === where.id);
      if (idx !== -1) store.users.splice(idx, 1);
      return { id: where.id };
    }),
  },
  userScope: {
    findFirst: jest.fn(async () => null),
  },
  class: {
    findUnique: jest.fn(async ({ where }) => store.classes.find((c) => c.id === where.id) || null),
    findFirst: jest.fn(async () => null),
    update: jest.fn(async ({ where, data }) => {
      const c = store.classes.find((item) => item.id === where.id);
      if (!c) throw new Error('Class not found');
      if (data.students?.connect?.id) c.studentIds.push(data.students.connect.id);
      return { ...c };
    }),
  },
  feeStructure: {
    findFirst: jest.fn(async ({ where }) => store.feeStructures.find((f) => f.grade === where?.grade) || null),
    findMany: jest.fn(async () => store.feeStructures),
  },
  counter: {
    upsert: jest.fn(async ({ where, update, create }) => {
      if (!store.counters[where.id]) {
        store.counters[where.id] = create.seq || 1;
      } else if (update?.seq?.increment) {
        store.counters[where.id] += update.seq.increment;
      }
      return { id: where.id, seq: store.counters[where.id] };
    }),
  },
  student: {
    findFirst: jest.fn(async ({ where }) => {
      if (where?.studentId) {
        const s = store.students.find((item) => item.studentId === where.studentId);
        return s ? { ...s, user: store.users.find((u) => u.id === s.userId) || null } : null;
      }
      if (where?.userId) return store.students.find((item) => item.userId === where.userId) || null;
      return null;
    }),
    findUnique: jest.fn(async ({ where }) => store.students.find((s) => s.id === where.id || s.userId === where.userId) || null),
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), ...data, guardianIds: [] };
      store.students.push(created);
      return { ...created };
    }),
    update: jest.fn(async ({ where, data }) => {
      const s = store.students.find((item) => item.id === where.id);
      if (!s) throw new Error('Student not found');
      if (data.guardians?.connect?.id) s.guardianIds.push(data.guardians.connect.id);
      if (data.guardianContacts) s.guardianContacts = data.guardianContacts;
      return { ...s };
    }),
  },
  parent: {
    findFirst: jest.fn(async ({ where }) => {
      if (where?.userId) return store.parents.find((p) => p.userId === where.userId) || null;
      if (where?.email) return store.parents.find((p) => p.email === where.email) || null;
      return null;
    }),
    count: jest.fn(async () => store.parents.length),
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), ...data, createdAt: new Date() };
      store.parents.push(created);
      return { ...created };
    }),
    update: jest.fn(async ({ where, data }) => {
      const p = store.parents.find((item) => item.id === where.id);
      if (!p) throw new Error('Parent not found');
      Object.assign(p, data);
      return { ...p };
    }),
  },
  teacher: {
    findFirst: jest.fn(async () => null),
  },
  enrollment: {
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), ...data };
      store.enrollments.push(created);
      return { ...created };
    }),
  },
  systemSetting: {
    findUnique: jest.fn(async ({ where }) => store.systemSettings.find((s) => s.key === where.key) || null),
    upsert: jest.fn(async ({ where, update, create }) => {
      const idx = store.systemSettings.findIndex((s) => s.key === where.key);
      if (idx !== -1) {
        store.systemSettings[idx] = { key: where.key, value: update.value, updatedAt: new Date() };
        return store.systemSettings[idx];
      }
      const created = { key: create.key, value: create.value, updatedAt: new Date() };
      store.systemSettings.push(created);
      return created;
    }),
    deleteMany: jest.fn(async ({ where }) => {
      const before = store.systemSettings.length;
      store.systemSettings = store.systemSettings.filter((s) => s.key !== where.key);
      return { count: before - store.systemSettings.length };
    }),
  },
  auditLog: {
    create: jest.fn(async ({ data }) => {
      const entry = { id: randomUUID(), ...data };
      store.auditLogs.push(entry);
      return entry;
    }),
  },
};

jest.mock('../prisma', () => mockPrisma);

const request = require('supertest');
const app = require('../server');
const { createAuthCookie } = require('./helpers');

describe('F-06 Authenticated Student Registration & Single-Use Activation Flow', () => {
  let superAdminCookie;
  let b1AdminCookie;
  let missingBranchAdminCookie;
  let studentCookie;
  let parentCookie;
  let cashierCookie;

  beforeAll(() => {
    superAdminCookie = createAuthCookie({ _id: 'sa-1', role: 'SuperAdmin', scopeType: null, schoolId: null, branchId: null });
    b1AdminCookie = createAuthCookie({ _id: 'adm-b1', role: 'Admin', scopeType: 'BranchAdmin', schoolId: IDS.school, branchId: IDS.branch1 });
    missingBranchAdminCookie = createAuthCookie({ _id: 'adm-none', role: 'Admin', scopeType: 'BranchAdmin', schoolId: IDS.school, branchId: null });
    studentCookie = createAuthCookie({ _id: 'stu-1', role: 'Student', scopeType: null, branchId: IDS.branch1 });
    parentCookie = createAuthCookie({ _id: 'par-1', role: 'Parent', scopeType: null, branchId: IDS.branch1 });
    cashierCookie = createAuthCookie({ _id: 'csh-1', role: 'Cashier', scopeType: 'Cashier', branchId: IDS.branch1 });
  });

  beforeEach(() => {
    resetStore();
  });

  it('rejects unauthenticated POST /api/students (401) and unauthorized roles (403) without creating accounts', async () => {
    const payload = {
      name: 'Random Student',
      classId: IDS.b1Class,
      parentEmail: 'randomparent@school.com',
      parentName: 'Random Parent',
    };

    const unauthRes = await request(app).post('/api/students').send(payload);
    expect(unauthRes.statusCode).toBe(401);

    for (const cookie of [studentCookie, parentCookie, cashierCookie]) {
      const roleRes = await request(app).post('/api/students').set('Cookie', [cookie]).send(payload);
      expect(roleRes.statusCode).toBe(403);
    }

    // Revoke student_registration from Admin and ensure BranchAdmin gets 403
    store.rolePermissions = store.rolePermissions.filter((p) => !(p.role === 'Admin' && p.permission === 'student_registration'));
    const noPermRes = await request(app).post('/api/students').set('Cookie', [b1AdminCookie]).send(payload);
    expect(noPermRes.statusCode).toBe(403);

    expect(store.users).toHaveLength(0);
    expect(store.students).toHaveLength(0);
    expect(store.parents).toHaveLength(0);
  });

  it('blocks cross-branch registration and missing-branch BranchAdmin with 403', async () => {
    const crossRes = await request(app)
      .post('/api/students')
      .set('Cookie', [b1AdminCookie])
      .send({
        name: 'Cross Branch Student',
        classId: IDS.b3Class,
        parentEmail: 'parent3@school.com',
        parentName: 'Parent 3',
      });
    expect(crossRes.statusCode).toBe(403);

    const missingBranchRes = await request(app)
      .post('/api/students')
      .set('Cookie', [missingBranchAdminCookie])
      .send({
        name: 'Bypass Attempt',
        classId: IDS.b1Class,
        branchId: IDS.branch1,
        parentEmail: 'parent@school.com',
        parentName: 'Parent',
      });
    expect(missingBranchRes.statusCode).toBe(403);
    expect(store.users).toHaveLength(0);
  });

  it('allows authorized BranchAdmin/SuperAdmin to register, omits all plaintext passwords from response, creates inactive accounts, and activates via single-use email link', async () => {
    const regRes = await request(app)
      .post('/api/students')
      .set('Cookie', [b1AdminCookie])
      .send({
        name: 'Verified Student',
        classId: IDS.b1Class,
        parentEmail: 'family1@school.com',
        parentName: 'Family Guardian',
      });

    expect(regRes.statusCode).toBe(201);

    // Zero plaintext passwords returned anywhere in response
    expect(regRes.body.credentials).toEqual({
      studentId: expect.any(String),
      activationRequired: true,
    });
    expect(regRes.body.credentials.password).toBeUndefined();
    expect(regRes.body.parentCredentials.password).toBeUndefined();
    expect(regRes.body.parentCredentials.activationRequired).toBe(true);
    expect(regRes.body.guardianCredentials[0].password).toBeUndefined();
    expect(JSON.stringify(regRes.body)).not.toMatch(/password"\s*:\s*"/i);

    // Created users start inactive and cannot log in before activation
    expect(store.users).toHaveLength(2);
    store.users.forEach((u) => expect(u.isActive).toBe(false));

    const preActivationLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: regRes.body.credentials.studentId, password: 'any-password' });
    expect(preActivationLogin.statusCode).toBe(403);

    // Flush fire-and-forget email microtasks and extract activation links sent to guardian email
    await new Promise((r) => setImmediate(r));
    expect(mockSentEmails.length).toBe(1);
    const emailHtml = mockSentEmails[0].html;
    const tokenMatches = [...emailHtml.matchAll(/activate-account\?token=([a-f0-9]{64})/g)].map((m) => m[1]);
    expect(tokenMatches).toHaveLength(2); // 1 for Parent, 1 for Student (since student has no separate email)

    const [parentToken, studentToken] = tokenMatches;

    // Activate student account with a user-chosen password
    const actStuRes = await request(app)
      .post('/api/auth/activate')
      .send({ token: studentToken, password: 'StudentChosenPass!1' });
    expect(actStuRes.statusCode).toBe(200);

    // Single-use token cannot be reused
    const reuseRes = await request(app)
      .post('/api/auth/activate')
      .send({ token: studentToken, password: 'AnotherPass!2' });
    expect(reuseRes.statusCode).toBe(400);

    // Student can now log in with their chosen password
    const stuLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: regRes.body.credentials.studentId, password: 'StudentChosenPass!1' });
    expect(stuLogin.statusCode).toBe(200);
    expect(stuLogin.body).toHaveProperty('token');

    // Activate parent account and log in
    const actParRes = await request(app)
      .post('/api/auth/activate')
      .send({ token: parentToken, password: 'ParentChosenPass!1' });
    expect(actParRes.statusCode).toBe(200);

    const parLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'family1@school.com', password: 'ParentChosenPass!1' });
    expect(parLogin.statusCode).toBe(200);
    expect(parLogin.body).toHaveProperty('token');

    // SuperAdmin can register across branches (e.g., Branch 3) without needing RolePermission rows
    const saRegRes = await request(app)
      .post('/api/students')
      .set('Cookie', [superAdminCookie])
      .send({
        name: 'Branch 3 Student',
        classId: IDS.b3Class,
        parentEmail: 'family3@school.com',
        parentName: 'Parent 3',
      });
    expect(saRegRes.statusCode).toBe(201);
    expect(saRegRes.body.credentials.password).toBeUndefined();
  });
});
