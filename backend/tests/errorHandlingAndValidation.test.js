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

const PRISMA_LEAK_SAMPLE =
  '\nInvalid `prisma.auditLog.findMany()` invocation in\n/opt/render/project/src/backend/controllers/auditLogController.js:16:23\n\n  13 if (action) where.action = { contains: action }\n  16 prisma.auditLog.findMany({ where: { branchId, levelId, personalDetails, guardianContacts, familyBackground }, skip: NaN })';

const mockPrisma = {
  $connect: jest.fn().mockResolvedValue(undefined),
  $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
  user: {
    findUnique: jest.fn(),
  },
  rolePermission: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
  },
  auditLog: {
    findMany: jest.fn(),
    count: jest.fn(),
  },
  student: {
    findUnique: jest.fn(),
  },
  attendance: {
    findMany: jest.fn(),
    count: jest.fn(),
  },
  coursework: {
    findMany: jest.fn(),
    count: jest.fn(),
  },
  academicYear: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  teacher: {
    findUnique: jest.fn(),
  },
};

jest.mock('../prisma', () => mockPrisma);

const request = require('supertest');
const jwt = require('jsonwebtoken');
const express = require('express');
const app = require('../server');
const { responseSanitizerMiddleware } = require('../utils/errorHandler');

const IDS = {
  branchAdminUser: '10000000-0000-4000-8000-000000000001',
  cashierUser: '10000000-0000-4000-8000-000000000002',
  superAdminUser: '10000000-0000-4000-8000-000000000003',
  teacherUser: '10000000-0000-4000-8000-000000000004',
  branch1: '20000000-0000-4000-8000-000000000011',
  student1: '30000000-0000-4000-8000-000000000011',
  year1: '40000000-0000-4000-8000-000000000011',
};

const users = {
  [IDS.branchAdminUser]: {
    id: IDS.branchAdminUser,
    email: 'branch1admin@school.com',
    name: 'Branch Admin',
    role: 'Admin',
    branchId: IDS.branch1,
    isActive: true,
    tokenVersion: 1,
    userScope: [],
  },
  [IDS.cashierUser]: {
    id: IDS.cashierUser,
    email: 'branch1cashier@school.com',
    name: 'Branch Cashier',
    role: 'Cashier',
    branchId: IDS.branch1,
    isActive: true,
    tokenVersion: 1,
    userScope: [],
  },
  [IDS.superAdminUser]: {
    id: IDS.superAdminUser,
    email: 'super@school.com',
    name: 'Super Admin',
    role: 'SuperAdmin',
    branchId: null,
    isActive: true,
    tokenVersion: 1,
    userScope: [],
  },
  [IDS.teacherUser]: {
    id: IDS.teacherUser,
    email: 'teacher@school.com',
    name: 'Teacher',
    role: 'Teacher',
    branchId: IDS.branch1,
    isActive: true,
    tokenVersion: 1,
    userScope: [],
  },
};

function authCookie(userId) {
  const user = users[userId];
  const secret = process.env.JWT_SECRET || 'fallback_secret_key';
  const token = jwt.sign(
    {
      _id: user.id,
      id: user.id,
      role: user.role,
      scopeType: user.role === 'Admin' && user.branchId ? 'BranchAdmin' : undefined,
      branchId: user.branchId,
      email: user.email,
      name: user.name,
    },
    secret,
    { expiresIn: '1h' }
  );
  return `token=${token}`;
}

function assertNoInternalLeak(body) {
  const serialized = JSON.stringify(body);
  expect(serialized).not.toMatch(/\/opt\/render/i);
  expect(serialized).not.toMatch(/controllers\//i);
  expect(serialized).not.toMatch(/prisma\./i);
  expect(serialized).not.toMatch(/PrismaClient/i);
  expect(serialized).not.toMatch(/invocation in/i);
  expect(serialized).not.toMatch(/personalDetails|guardianContacts|familyBackground|levelId|branchId/);
  expect(serialized).not.toMatch(/\.js:\d+/);
  expect(body.stack).toBeUndefined();
  expect(body.details).toBeUndefined();
}

describe('F-07: Input validation and error sanitization (no ORM/path/schema leakage)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.user.findUnique.mockImplementation(({ where }) => Promise.resolve(users[where?.id] || null));
    mockPrisma.rolePermission.findMany.mockImplementation(({ where }) => {
      if (where?.role === 'Cashier') {
        return Promise.resolve([{ permission: 'manage_fees' }, { permission: 'verify_payments' }]);
      }
      if (where?.role === 'Admin') {
        return Promise.resolve([{ permission: 'manage_academic_year' }, { permission: 'manage_users' }, { permission: 'manage_students' }]);
      }
      return Promise.resolve([]);
    });
    mockPrisma.rolePermission.findUnique.mockImplementation(({ where }) => {
      const rp = where?.role_permission;
      if (!rp) return Promise.resolve(null);
      if (rp.role === 'Cashier' && ['manage_fees', 'verify_payments'].includes(rp.permission)) {
        return Promise.resolve({ role: rp.role, permission: rp.permission });
      }
      if (rp.role === 'Admin' && ['manage_academic_year', 'manage_users', 'manage_students', 'student_registration'].includes(rp.permission)) {
        return Promise.resolve({ role: rp.role, permission: rp.permission });
      }
      return Promise.resolve(null);
    });
    mockPrisma.auditLog.findMany.mockResolvedValue([]);
    mockPrisma.auditLog.count.mockResolvedValue(0);
    mockPrisma.attendance.findMany.mockResolvedValue([]);
    mockPrisma.attendance.count.mockResolvedValue(0);
    mockPrisma.coursework.findMany.mockResolvedValue([]);
    mockPrisma.coursework.count.mockResolvedValue(0);
    mockPrisma.academicYear.findFirst.mockResolvedValue({
      id: IDS.year1,
      year: '2025/2026',
      isActive: true,
      branchId: null,
    });
    mockPrisma.academicYear.findUnique.mockResolvedValue({
      id: IDS.year1,
      year: '2025/2026',
      isActive: true,
      branchId: null,
    });
  });

  it('rejects non-numeric and negative pagination on GET /api/audit-logs with 400 before hitting Prisma', async () => {
    const cookie = authCookie(IDS.branchAdminUser);

    for (const query of ['?page=abc', '?page=-1', '?page=0', '?limit=-5', '?limit=abc', '?page=1.5']) {
      const res = await request(app).get(`/api/audit-logs${query}`).set('Cookie', [cookie]);
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toMatch(/positive integer/i);
      assertNoInternalLeak(res.body);
    }

    expect(mockPrisma.auditLog.findMany).not.toHaveBeenCalled();

    const validRes = await request(app).get('/api/audit-logs?page=1&limit=8').set('Cookie', [cookie]);
    expect(validRes.statusCode).toBe(200);
    expect(mockPrisma.auditLog.findMany).toHaveBeenCalledTimes(1);
  });

  it('rejects empty/malformed request bodies on POST /api/fees with 400 before hitting Prisma', async () => {
    const cookie = authCookie(IDS.cashierUser);

    const emptyRes = await request(app).post('/api/fees').set('Cookie', [cookie]).send({});
    expect(emptyRes.statusCode).toBe(400);
    assertNoInternalLeak(emptyRes.body);

    const badAmountRes = await request(app)
      .post('/api/fees')
      .set('Cookie', [cookie])
      .send({
        studentId: IDS.student1,
        amount: -50,
        description: 'Tuition',
        month: 'Hidar',
        dueDate: '2026-12-30',
      });
    expect(badAmountRes.statusCode).toBe(400);
    assertNoInternalLeak(badAmountRes.body);

    expect(mockPrisma.student.findUnique).not.toHaveBeenCalled();
  });

  it('rejects empty/malformed request bodies on POST /api/students/promote and /repeat with 400 before hitting Prisma', async () => {
    const cookie = authCookie(IDS.branchAdminUser);

    const promoteRes = await request(app).post('/api/students/promote').set('Cookie', [cookie]).send({});
    expect(promoteRes.statusCode).toBe(400);
    assertNoInternalLeak(promoteRes.body);

    const repeatRes = await request(app).post('/api/students/repeat').set('Cookie', [cookie]).send({});
    expect(repeatRes.statusCode).toBe(400);
    assertNoInternalLeak(repeatRes.body);

    expect(mockPrisma.student.findUnique).not.toHaveBeenCalled();
  });

  it('rejects malformed pagination on sibling paginated endpoints (classroom attendance & coursework)', async () => {
    const adminCookie = authCookie(IDS.branchAdminUser);
    const superCookie = authCookie(IDS.superAdminUser);

    const attBad = await request(app).get('/api/classroom/attendance?page=abc').set('Cookie', [adminCookie]);
    expect(attBad.statusCode).toBe(400);
    assertNoInternalLeak(attBad.body);

    const attNeg = await request(app).get('/api/classroom/attendance?page=-1').set('Cookie', [adminCookie]);
    expect(attNeg.statusCode).toBe(400);
    assertNoInternalLeak(attNeg.body);

    const cwBad = await request(app).get('/api/coursework/admin/all-assignments?page=abc').set('Cookie', [superCookie]);
    expect(cwBad.statusCode).toBe(400);
    assertNoInternalLeak(cwBad.body);

    expect(mockPrisma.attendance.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.coursework.findMany).not.toHaveBeenCalled();
  });

  it('handles malformed JSON bodies with controlled 400 error', async () => {
    const cookie = authCookie(IDS.cashierUser);
    const res = await request(app)
      .post('/api/fees')
      .set('Cookie', [cookie])
      .set('Content-Type', 'application/json')
      .send('{"studentId": ');

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ message: 'Invalid JSON request body.' });
  });

  it('sanitizes unexpected Prisma errors with generic 500 + referenceId and zero leakage across endpoints', async () => {
    const adminCookie = authCookie(IDS.branchAdminUser);
    const teacherCookie = authCookie(IDS.teacherUser);

    const prismaErr = new Error(PRISMA_LEAK_SAMPLE);
    prismaErr.name = 'PrismaClientValidationError';
    prismaErr.clientVersion = '5.0.0';

    mockPrisma.auditLog.findMany.mockRejectedValueOnce(prismaErr);
    const auditErrRes = await request(app).get('/api/audit-logs?page=1').set('Cookie', [adminCookie]);
    expect(auditErrRes.statusCode).toBe(500);
    expect(auditErrRes.body.message).toBe('An unexpected error occurred.');
    expect(auditErrRes.body.referenceId).toMatch(/^ERR-[A-F0-9]{8}$/);
    assertNoInternalLeak(auditErrRes.body);

    mockPrisma.student.findUnique.mockRejectedValueOnce(prismaErr);
    const promoteErrRes = await request(app)
      .post('/api/students/promote')
      .set('Cookie', [adminCookie])
      .send({ studentId: IDS.student1, nextGrade: 'Grade 8', nextAcademicYearId: IDS.year1 });
    expect(promoteErrRes.statusCode).toBe(500);
    expect(promoteErrRes.body.message).toBe('An unexpected error occurred.');
    expect(promoteErrRes.body.referenceId).toMatch(/^ERR-[A-F0-9]{8}$/);
    assertNoInternalLeak(promoteErrRes.body);

    mockPrisma.teacher.findUnique.mockRejectedValueOnce(prismaErr);
    const statsErrRes = await request(app).get('/api/stats/teacher/me').set('Cookie', [teacherCookie]);
    expect(statsErrRes.statusCode).toBe(500);
    expect(statsErrRes.body.message).toBe('An unexpected error occurred.');
    expect(statsErrRes.body.referenceId).toMatch(/^ERR-[A-F0-9]{8}$/);
    assertNoInternalLeak(statsErrRes.body);

    mockPrisma.$queryRaw.mockRejectedValueOnce(prismaErr);
    const warmErrRes = await request(app).get('/api/warm');
    expect(warmErrRes.statusCode).toBe(500);
    expect(warmErrRes.body.message).toBe('An unexpected error occurred.');
    assertNoInternalLeak(warmErrRes.body);
  });

  it('scrubs accidental ORM/stack payloads at the middleware layer (defense in depth)', async () => {
    const miniApp = express();
    miniApp.use(responseSanitizerMiddleware);
    miniApp.get('/leaky', (req, res) => {
      res.status(500).json({ message: PRISMA_LEAK_SAMPLE, stack: 'Error: boom\n    at foo (/opt/render/a.js:1:1)' });
    });

    const res = await request(miniApp).get('/leaky');
    expect(res.statusCode).toBe(500);
    expect(res.body.message).toBe('An unexpected error occurred.');
    expect(res.body.referenceId).toMatch(/^ERR-[A-F0-9]{8}$/);
    assertNoInternalLeak(res.body);
  });
});
