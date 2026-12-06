const { randomUUID } = require('crypto');

// Mock Redis/cache & PDF generator so tests never hit external services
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

jest.mock('../utils/receiptGenerator', () => ({
  generateReceiptPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.3\n%MockReceipt\n')),
}));

const IDS = {
  school: '10000000-0000-4000-8000-000000000001',
  branch1: '10000000-0000-4000-8000-000000000011',
  branch3: '10000000-0000-4000-8000-000000000033',
  activeYear: '20000000-0000-4000-8000-000000000001',
  b1Student: '60000000-0000-4000-8000-000000000011',
  b1StudentUser: '61000000-0000-4000-8000-000000000011',
  b3Student: '60000000-0000-4000-8000-000000000031',
  b3StudentUser: '61000000-0000-4000-8000-000000000031',
  b1ParentUser: '62000000-0000-4000-8000-000000000011',
  b3ParentUser: '62000000-0000-4000-8000-000000000031',
  b1Payment: '70000000-0000-4000-8000-000000000011',
  b3Payment: '70000000-0000-4000-8000-000000000031',
  nonExistentPayment: '99999999-9999-4999-8999-999999999999',
};

const store = {
  academicYears: [
    { id: IDS.activeYear, year: '2025/2026', branchId: null, isActive: true, createdAt: new Date('2025-09-01') },
  ],
  students: [
    { id: IDS.b1Student, userId: IDS.b1StudentUser, studentId: 'STU/0001/18', grade: 'Grade 10', branchId: IDS.branch1, user: { name: 'Branch 1 Student' } },
    { id: IDS.b3Student, userId: IDS.b3StudentUser, studentId: 'STU/0002/18', grade: 'Grade 10', branchId: IDS.branch3, user: { name: 'Branch 3 Student' } },
  ],
  parents: [
    { id: 'par-b1', userId: IDS.b1ParentUser, children: [{ id: IDS.b1Student }] },
    { id: 'par-b3', userId: IDS.b3ParentUser, children: [{ id: IDS.b3Student }] },
  ],
  receipts: [
    {
      id: 'rec-b1',
      receiptNumber: 'REC-1001',
      paymentId: IDS.b1Payment,
      issuedById: 'cashier-b1',
      createdAt: new Date('2026-12-01T10:00:00Z'),
      issuedBy: { name: 'Branch 1 Cashier' },
      payment: {
        id: IDS.b1Payment,
        feeId: 'fee-b1',
        amount: 1000,
        transactionReference: 'CASH-1001',
        bankName: 'Cash',
        receiptImageUrl: null,
        status: 'Verified',
        fee: {
          id: 'fee-b1',
          studentId: IDS.b1Student,
          academicYearId: IDS.activeYear,
          amount: 1000,
          description: 'Monthly Tuition - Megabit',
          month: 'Megabit',
        },
      },
    },
    {
      id: 'rec-b3',
      receiptNumber: 'REC-3001',
      paymentId: IDS.b3Payment,
      issuedById: 'cashier-b3',
      createdAt: new Date('2026-12-01T13:20:34Z'),
      issuedBy: { name: 'Branch 3 Cashier' },
      payment: {
        id: IDS.b3Payment,
        feeId: 'fee-b3',
        amount: 1000,
        transactionReference: 'CASH-3001',
        bankName: 'Cash',
        receiptImageUrl: null,
        status: 'Verified',
        fee: {
          id: 'fee-b3',
          studentId: IDS.b3Student,
          academicYearId: IDS.activeYear,
          amount: 1000,
          description: 'Monthly Tuition - Megabit',
          month: 'Megabit',
        },
      },
    },
  ],
  systemSettings: [{ key: 'branding', value: { schoolName: 'Biyyaf School' } }],
};

const mockPrisma = {
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  academicYear: {
    findFirst: jest.fn(async () => store.academicYears[0] || null),
    findUnique: jest.fn(async ({ where }) => store.academicYears.find((y) => y.id === where.id) || null),
  },
  receipt: {
    findUnique: jest.fn(async ({ where }) => {
      const rec = store.receipts.find((r) => r.paymentId === where.paymentId || r.id === where.id);
      if (!rec) return null;
      const student = store.students.find((s) => s.id === rec.payment.fee.studentId) || null;
      return {
        ...rec,
        payment: {
          ...rec.payment,
          fee: {
            ...rec.payment.fee,
            student: student ? { ...student } : null,
          },
        },
      };
    }),
  },
  student: {
    findUnique: jest.fn(async ({ where }) => {
      if (where.id) return store.students.find((s) => s.id === where.id) || null;
      if (where.userId) return store.students.find((s) => s.userId === where.userId) || null;
      return null;
    }),
  },
  parent: {
    findFirst: jest.fn(async ({ where }) => {
      if (where?.userId) return store.parents.find((p) => p.userId === where.userId) || null;
      return null;
    }),
  },
  systemSetting: {
    findMany: jest.fn(async ({ where }) => store.systemSettings.filter((s) => !where?.key || s.key === where.key)),
  },
};

jest.mock('../prisma', () => mockPrisma);

const request = require('supertest');
const app = require('../server');
const { createAuthCookie } = require('./helpers');

describe('F-03 Fee Receipt Object-Level & Cross-Branch Authorization', () => {
  let b1AdminCookie;
  let b1CashierCookie;
  let b3AdminCookie;
  let b3CashierCookie;
  let missingBranchCashierCookie;
  let missingBranchAdminCookie;
  let superAdminCookie;
  let schoolAdminCookie;
  let b1StudentCookie;
  let b3StudentCookie;
  let b1ParentCookie;
  let b3ParentCookie;
  let teacherCookie;

  beforeAll(() => {
    b1AdminCookie = createAuthCookie({ _id: 'adm-b1', role: 'Admin', scopeType: 'BranchAdmin', schoolId: IDS.school, branchId: IDS.branch1 });
    b1CashierCookie = createAuthCookie({ _id: 'csh-b1', role: 'Cashier', scopeType: 'Cashier', schoolId: IDS.school, branchId: IDS.branch1 });
    b3AdminCookie = createAuthCookie({ _id: 'adm-b3', role: 'Admin', scopeType: 'BranchAdmin', schoolId: IDS.school, branchId: IDS.branch3 });
    b3CashierCookie = createAuthCookie({ _id: 'csh-b3', role: 'Cashier', scopeType: 'Cashier', schoolId: IDS.school, branchId: IDS.branch3 });
    missingBranchCashierCookie = createAuthCookie({ _id: 'csh-none', role: 'Cashier', scopeType: 'Cashier', schoolId: IDS.school, branchId: null });
    missingBranchAdminCookie = createAuthCookie({ _id: 'adm-none', role: 'Admin', scopeType: 'BranchAdmin', schoolId: IDS.school, branchId: null });
    superAdminCookie = createAuthCookie({ _id: 'sa-1', role: 'SuperAdmin', scopeType: null, schoolId: null, branchId: null });
    schoolAdminCookie = createAuthCookie({ _id: 'scha-1', role: 'Admin', scopeType: 'SchoolAdmin', schoolId: IDS.school, branchId: null });
    b1StudentCookie = createAuthCookie({ _id: IDS.b1StudentUser, role: 'Student', scopeType: null, branchId: IDS.branch1 });
    b3StudentCookie = createAuthCookie({ _id: IDS.b3StudentUser, role: 'Student', scopeType: null, branchId: IDS.branch3 });
    b1ParentCookie = createAuthCookie({ _id: IDS.b1ParentUser, role: 'Parent', scopeType: null, branchId: IDS.branch1 });
    b3ParentCookie = createAuthCookie({ _id: IDS.b3ParentUser, role: 'Parent', scopeType: null, branchId: IDS.branch3 });
    teacherCookie = createAuthCookie({ _id: 'tch-1', role: 'Teacher', scopeType: null, branchId: IDS.branch3 });
  });

  describe('Cross-branch & unrelated access blocked with 403 on both JSON and PDF endpoints', () => {
    it('rejects Branch 1 BranchAdmin and Branch 1 Cashier requesting Branch 3 receipt (even with forged X-Branch-Id)', async () => {
      for (const cookie of [b1AdminCookie, b1CashierCookie]) {
        const jsonRes = await request(app)
          .get(`/api/fees/receipts/${IDS.b3Payment}`)
          .set('Cookie', [cookie])
          .set('X-Branch-Id', IDS.branch3);
        expect(jsonRes.statusCode).toBe(403);

        const pdfRes = await request(app)
          .get(`/api/fees/receipts/${IDS.b3Payment}/pdf`)
          .set('Cookie', [cookie])
          .set('X-Branch-Id', IDS.branch3);
        expect(pdfRes.statusCode).toBe(403);
      }
    });

    it('rejects unrelated Student and unrelated Parent on both JSON and PDF endpoints', async () => {
      for (const cookie of [b1StudentCookie, b1ParentCookie]) {
        const jsonRes = await request(app)
          .get(`/api/fees/receipts/${IDS.b3Payment}`)
          .set('Cookie', [cookie]);
        expect(jsonRes.statusCode).toBe(403);

        const pdfRes = await request(app)
          .get(`/api/fees/receipts/${IDS.b3Payment}/pdf`)
          .set('Cookie', [cookie]);
        expect(pdfRes.statusCode).toBe(403);
      }
    });

    it('fails closed (403) for Cashier or BranchAdmin without branchId, and blocks Teacher role', async () => {
      for (const cookie of [missingBranchCashierCookie, missingBranchAdminCookie, teacherCookie]) {
        const jsonRes = await request(app)
          .get(`/api/fees/receipts/${IDS.b1Payment}`)
          .set('Cookie', [cookie]);
        expect(jsonRes.statusCode).toBe(403);

        const pdfRes = await request(app)
          .get(`/api/fees/receipts/${IDS.b1Payment}/pdf`)
          .set('Cookie', [cookie]);
        expect(pdfRes.statusCode).toBe(403);
      }
    });

    it('rejects unauthenticated requests with 401', async () => {
      const jsonRes = await request(app).get(`/api/fees/receipts/${IDS.b3Payment}`);
      expect(jsonRes.statusCode).toBe(401);

      const pdfRes = await request(app).get(`/api/fees/receipts/${IDS.b3Payment}/pdf`);
      expect(pdfRes.statusCode).toBe(401);
    });
  });

  describe('Authorized same-branch, family, SchoolAdmin, and SuperAdmin access returns 200', () => {
    it('allows same-branch BranchAdmin & Cashier, own Student, and linked Parent on both JSON and PDF', async () => {
      for (const cookie of [b3AdminCookie, b3CashierCookie, b3StudentCookie, b3ParentCookie]) {
        const jsonRes = await request(app)
          .get(`/api/fees/receipts/${IDS.b3Payment}`)
          .set('Cookie', [cookie]);
        expect(jsonRes.statusCode).toBe(200);
        expect(jsonRes.body.receiptNumber).toBe('REC-3001');

        const pdfRes = await request(app)
          .get(`/api/fees/receipts/${IDS.b3Payment}/pdf`)
          .set('Cookie', [cookie]);
        expect(pdfRes.statusCode).toBe(200);
        expect(pdfRes.headers['content-type']).toContain('application/pdf');
      }
    });

    it('preserves SuperAdmin across all branches and respects SchoolAdmin X-Branch-Id filter when set', async () => {
      const saJson = await request(app)
        .get(`/api/fees/receipts/${IDS.b3Payment}`)
        .set('Cookie', [superAdminCookie])
        .set('X-Branch-Id', IDS.branch1);
      expect(saJson.statusCode).toBe(200);

      const schUnscoped = await request(app)
        .get(`/api/fees/receipts/${IDS.b3Payment}`)
        .set('Cookie', [schoolAdminCookie]);
      expect(schUnscoped.statusCode).toBe(200);

      const schScopedDenied = await request(app)
        .get(`/api/fees/receipts/${IDS.b3Payment}`)
        .set('Cookie', [schoolAdminCookie])
        .set('X-Branch-Id', IDS.branch1);
      expect(schScopedDenied.statusCode).toBe(403);
    });

    it('returns 404 when receipt does not exist', async () => {
      const res = await request(app)
        .get(`/api/fees/receipts/${IDS.nonExistentPayment}`)
        .set('Cookie', [b1AdminCookie]);
      expect(res.statusCode).toBe(404);
    });
  });
});
