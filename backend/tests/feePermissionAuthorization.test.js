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

const IDS = {
  school: '10000000-0000-4000-8000-000000000001',
  branch1: '10000000-0000-4000-8000-000000000011',
  branch3: '10000000-0000-4000-8000-000000000033',
  activeYear: '20000000-0000-4000-8000-000000000001',
  b1Student: '60000000-0000-4000-8000-000000000011',
  b3Student: '60000000-0000-4000-8000-000000000031',
  b1UnpaidFee: '70000000-0000-4000-8000-000000000011',
  b3UnpaidFee: '70000000-0000-4000-8000-000000000031',
  b1PaidFee: '70000000-0000-4000-8000-000000000012',
  b3PaidFee: '70000000-0000-4000-8000-000000000032',
  b1VerifiedPayment: '80000000-0000-4000-8000-000000000011',
  b3PendingPayment: '80000000-0000-4000-8000-000000000031',
};

const store = {
  academicYears: [
    { id: IDS.activeYear, year: '2025/2026', branchId: null, isActive: true, createdAt: new Date('2025-09-01') },
  ],
  rolePermissions: [
    { role: 'Admin', permission: 'manage_academic_year' },
    { role: 'Admin', permission: 'generate_reports' },
    { role: 'Admin', permission: 'manage_users' },
    { role: 'Cashier', permission: 'manage_fees' },
    { role: 'Cashier', permission: 'verify_payments' },
  ],
  students: [],
  feeStructures: [],
  fees: [],
  payments: [],
  receipts: [],
  notifications: [],
  auditLogs: [],
};

function resetStore() {
  store.rolePermissions = [
    { role: 'Admin', permission: 'manage_academic_year' },
    { role: 'Admin', permission: 'generate_reports' },
    { role: 'Admin', permission: 'manage_users' },
    { role: 'Cashier', permission: 'manage_fees' },
    { role: 'Cashier', permission: 'verify_payments' },
  ];
  store.students = [
    { id: IDS.b1Student, userId: 'u-stu-1', studentId: 'STU-01', grade: 'Grade 10', branchId: IDS.branch1, user: { id: 'u-stu-1', name: 'B1 Student' }, guardians: [] },
    { id: IDS.b3Student, userId: 'u-stu-3', studentId: 'STU-03', grade: 'Grade 10', branchId: IDS.branch3, user: { id: 'u-stu-3', name: 'B3 Student' }, guardians: [] },
  ];
  store.feeStructures = [
    { id: 'fs-b1', grade: 'Grade 10', branchId: IDS.branch1, academicYearId: IDS.activeYear, tuitionFee: 1000 },
    { id: 'fs-b3', grade: 'Grade 10', branchId: IDS.branch3, academicYearId: IDS.activeYear, tuitionFee: 1200 },
  ];
  store.fees = [
    { id: IDS.b1UnpaidFee, studentId: IDS.b1Student, academicYearId: IDS.activeYear, amount: 1000, description: 'Tuition', month: 'Meskerem', dueDate: new Date(), paid: false, paymentDate: null },
    { id: IDS.b3UnpaidFee, studentId: IDS.b3Student, academicYearId: IDS.activeYear, amount: 1200, description: 'Tuition', month: 'Meskerem', dueDate: new Date(), paid: false, paymentDate: null },
    { id: IDS.b1PaidFee, studentId: IDS.b1Student, academicYearId: IDS.activeYear, amount: 1000, description: 'Tuition', month: 'Tikimt', dueDate: new Date(), paid: true, paymentDate: new Date() },
    { id: IDS.b3PaidFee, studentId: IDS.b3Student, academicYearId: IDS.activeYear, amount: 1200, description: 'Tuition', month: 'Tikimt', dueDate: new Date(), paid: true, paymentDate: new Date() },
  ];
  store.payments = [
    { id: IDS.b1VerifiedPayment, feeId: IDS.b1PaidFee, amount: 1000, transactionReference: 'REF-B1', bankName: 'Cash', status: 'Verified' },
    { id: IDS.b3PendingPayment, feeId: IDS.b3UnpaidFee, amount: 1200, transactionReference: 'REF-B3', bankName: 'CBE', status: 'Pending' },
  ];
  store.receipts = [
    { id: 'rec-b1', receiptNumber: 'REC-1', paymentId: IDS.b1VerifiedPayment, issuedById: 'csh-b1' },
  ];
  store.notifications = [];
  store.auditLogs = [];
}

function snapshot() {
  return JSON.stringify({
    students: store.students,
    fees: store.fees,
    payments: store.payments,
    receipts: store.receipts,
    notifications: store.notifications,
  });
}

const hydrateFee = (fee) => {
  if (!fee) return null;
  const student = store.students.find((s) => s.id === fee.studentId) || null;
  return { ...fee, student };
};

const mockPrisma = {
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  $transaction: jest.fn(async (arg) => {
    if (typeof arg === 'function') return arg(mockPrisma);
    return Promise.all(arg);
  }),
  academicYear: {
    findFirst: jest.fn(async () => store.academicYears[0] || null),
    findUnique: jest.fn(async ({ where }) => store.academicYears.find((y) => y.id === where.id) || null),
  },
  rolePermission: {
    findUnique: jest.fn(async ({ where }) => {
      const rp = where?.role_permission;
      if (!rp) return null;
      const found = store.rolePermissions.find((item) => item.role === rp.role && item.permission === rp.permission);
      return found ? { id: `${found.role}-${found.permission}`, ...found } : null;
    }),
  },
  student: {
    findUnique: jest.fn(async ({ where }) => store.students.find((s) => s.id === where.id || s.userId === where.userId) || null),
    findMany: jest.fn(async ({ where } = {}) => {
      return store.students.filter((s) => !where?.branchId || s.branchId === where.branchId);
    }),
  },
  feeStructure: {
    findMany: jest.fn(async () => store.feeStructures),
  },
  fee: {
    findUnique: jest.fn(async ({ where }) => hydrateFee(store.fees.find((f) => f.id === where.id))),
    findMany: jest.fn(async ({ where } = {}) => {
      return store.fees
        .filter((f) => {
          if (where?.month && f.month !== where.month) return false;
          if (where?.paid !== undefined && f.paid !== where.paid) return false;
          if (where?.studentId?.in && !where.studentId.in.includes(f.studentId)) return false;
          if (where?.student?.branchId) {
            const stu = store.students.find((s) => s.id === f.studentId);
            if (!stu || stu.branchId !== where.student.branchId) return false;
          }
          return true;
        })
        .map(hydrateFee);
    }),
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), ...data };
      store.fees.push(created);
      return { ...created };
    }),
    update: jest.fn(async ({ where, data }) => {
      const f = store.fees.find((item) => item.id === where.id);
      if (!f) throw new Error('Fee not found');
      Object.assign(f, data);
      return { ...f };
    }),
  },
  payment: {
    findUnique: jest.fn(async ({ where }) => {
      const p = store.payments.find((item) => item.id === where.id || item.transactionReference === where.transactionReference);
      if (!p) return null;
      const fee = hydrateFee(store.fees.find((f) => f.id === p.feeId));
      const receipt = store.receipts.find((r) => r.paymentId === p.id) || null;
      return { ...p, fee, receipt };
    }),
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), ...data };
      store.payments.push(created);
      return { ...created };
    }),
    update: jest.fn(async ({ where, data }) => {
      const p = store.payments.find((item) => item.id === where.id);
      if (!p) throw new Error('Payment not found');
      Object.assign(p, data);
      return { ...p };
    }),
    delete: jest.fn(async ({ where }) => {
      const idx = store.payments.findIndex((item) => item.id === where.id);
      if (idx === -1) throw new Error('Payment not found');
      const [removed] = store.payments.splice(idx, 1);
      return removed;
    }),
  },
  receipt: {
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), ...data };
      store.receipts.push(created);
      return { ...created };
    }),
    deleteMany: jest.fn(async ({ where }) => {
      const before = store.receipts.length;
      store.receipts = store.receipts.filter((r) => r.paymentId !== where.paymentId);
      return { count: before - store.receipts.length };
    }),
  },
  notification: {
    createMany: jest.fn(async ({ data = [] }) => {
      store.notifications.push(...data);
      return { count: data.length };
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

describe('F-04 Fee Function-Level Permission & Branch Authorization', () => {
  let b1BranchAdminCookie;
  let b1CashierCookie;
  let b3CashierCookie;
  let missingBranchCashierCookie;
  let superAdminCookie;
  let schoolAdminCookie;
  let teacherCookie;
  let studentCookie;

  beforeAll(() => {
    b1BranchAdminCookie = createAuthCookie({ _id: 'adm-b1', role: 'Admin', scopeType: 'BranchAdmin', schoolId: IDS.school, branchId: IDS.branch1 });
    b1CashierCookie = createAuthCookie({ _id: 'csh-b1', role: 'Cashier', scopeType: 'Cashier', schoolId: IDS.school, branchId: IDS.branch1 });
    b3CashierCookie = createAuthCookie({ _id: 'csh-b3', role: 'Cashier', scopeType: 'Cashier', schoolId: IDS.school, branchId: IDS.branch3 });
    missingBranchCashierCookie = createAuthCookie({ _id: 'csh-none', role: 'Cashier', scopeType: 'Cashier', schoolId: IDS.school, branchId: null });
    superAdminCookie = createAuthCookie({ _id: 'sa-1', role: 'SuperAdmin', scopeType: null, schoolId: null, branchId: null });
    schoolAdminCookie = createAuthCookie({ _id: 'scha-1', role: 'Admin', scopeType: 'SchoolAdmin', schoolId: IDS.school, branchId: null });
    teacherCookie = createAuthCookie({ _id: 'tch-1', role: 'Teacher', scopeType: null, branchId: IDS.branch1 });
    studentCookie = createAuthCookie({ _id: 'u-stu-1', role: 'Student', scopeType: null, branchId: IDS.branch1 });
  });

  beforeEach(() => {
    resetStore();
  });

  it('blocks BranchAdmin without manage_fees/verify_payments (403) on same-branch and cross-branch cash pay and sibling fee mutations', async () => {
    const before = snapshot();

    const denied = await Promise.all([
      request(app).patch(`/api/fees/${IDS.b1UnpaidFee}/pay`).set('Cookie', [b1BranchAdminCookie]),
      request(app).patch(`/api/fees/${IDS.b3UnpaidFee}/pay`).set('Cookie', [b1BranchAdminCookie]),
      request(app).post('/api/fees').set('Cookie', [b1BranchAdminCookie]).send({
        studentId: IDS.b1Student,
        amount: 500,
        description: 'Fee',
        month: 'Hidar',
        dueDate: '2026-12-30',
      }),
      request(app).post('/api/fees/generate').set('Cookie', [b1BranchAdminCookie]).send({ month: 'Hidar' }),
      request(app).post('/api/fees/reminders').set('Cookie', [b1BranchAdminCookie]).send({ month: 'Meskerem' }),
      request(app).post(`/api/fees/payments/${IDS.b1VerifiedPayment}/void`).set('Cookie', [b1BranchAdminCookie]).send({ reason: 'test' }),
      request(app).patch(`/api/fees/verify/${IDS.b3PendingPayment}`).set('Cookie', [b1BranchAdminCookie]).send({ status: 'Verified' }),
    ]);

    denied.forEach((res) => expect(res.statusCode).toBe(403));
    expect(snapshot()).toBe(before);
  });

  it('allows same-branch Cashier with permissions to mark cash paid (200) and manage fees, while blocking cross-branch (403)', async () => {
    const payOwnRes = await request(app)
      .patch(`/api/fees/${IDS.b1UnpaidFee}/pay`)
      .set('Cookie', [b1CashierCookie]);
    expect(payOwnRes.statusCode).toBe(200);
    expect(payOwnRes.body.payment.status).toBe('Verified');

    const beforeCross = snapshot();
    const payCrossRes = await request(app)
      .patch(`/api/fees/${IDS.b3UnpaidFee}/pay`)
      .set('Cookie', [b1CashierCookie])
      .set('X-Branch-Id', IDS.branch3);
    expect(payCrossRes.statusCode).toBe(403);

    const genCrossRes = await request(app)
      .post('/api/fees/generate')
      .set('Cookie', [b1CashierCookie])
      .send({ month: 'Hidar', branchId: IDS.branch3 });
    expect(genCrossRes.statusCode).toBe(403);

    const verifyCrossRes = await request(app)
      .patch(`/api/fees/verify/${IDS.b3PendingPayment}`)
      .set('Cookie', [b1CashierCookie])
      .send({ status: 'Verified' });
    expect(verifyCrossRes.statusCode).toBe(403);

    expect(snapshot()).toBe(beforeCross);

    const verifyOwnBranchRes = await request(app)
      .patch(`/api/fees/verify/${IDS.b3PendingPayment}`)
      .set('Cookie', [b3CashierCookie])
      .send({ status: 'Verified' });
    expect(verifyOwnBranchRes.statusCode).toBe(200);
  });

  it('fails closed (403) when Cashier lacks branchId or permission, and blocks Teacher/Student roles', async () => {
    const before = snapshot();

    const noBranchRes = await request(app)
      .patch(`/api/fees/${IDS.b1UnpaidFee}/pay`)
      .set('Cookie', [missingBranchCashierCookie]);
    expect(noBranchRes.statusCode).toBe(403);

    const teacherRes = await request(app)
      .patch(`/api/fees/${IDS.b1UnpaidFee}/pay`)
      .set('Cookie', [teacherCookie]);
    expect(teacherRes.statusCode).toBe(403);

    const studentRes = await request(app)
      .patch(`/api/fees/${IDS.b1UnpaidFee}/pay`)
      .set('Cookie', [studentCookie]);
    expect(studentRes.statusCode).toBe(403);

    // Revoke verify_payments from Cashier and verify PATCH /:feeId/pay returns 403
    store.rolePermissions = store.rolePermissions.filter(
      (rp) => !(rp.role === 'Cashier' && rp.permission === 'verify_payments')
    );
    const revokedCashierRes = await request(app)
      .patch(`/api/fees/${IDS.b1UnpaidFee}/pay`)
      .set('Cookie', [b1CashierCookie]);
    expect(revokedCashierRes.statusCode).toBe(403);

    expect(snapshot()).toBe(before);
  });

  it('preserves SuperAdmin and SchoolAdmin access', async () => {
    const schRes = await request(app)
      .patch(`/api/fees/${IDS.b1UnpaidFee}/pay`)
      .set('Cookie', [schoolAdminCookie]);
    expect(schRes.statusCode).toBe(200);

    const saRes = await request(app)
      .patch(`/api/fees/${IDS.b3UnpaidFee}/pay`)
      .set('Cookie', [superAdminCookie]);
    expect(saRes.statusCode).toBe(200);
  });
});
