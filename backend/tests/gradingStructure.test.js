const request = require('supertest');
const { Prisma } = require('@prisma/client');

const mockBumpResourceVersion = jest.fn().mockResolvedValue(2);

jest.mock('../utils/cacheVersions', () => ({
  getResourceVersion: jest.fn().mockResolvedValue(1),
  bumpResourceVersion: mockBumpResourceVersion,
}));

jest.mock('../prisma', () => {
  const mockPrisma = {
    $connect: jest.fn().mockResolvedValue(undefined),
    $disconnect: jest.fn().mockResolvedValue(undefined),
    $transaction: jest.fn(async (cb) => cb(mockPrisma)),
    academicYear: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
    branch: {
      findUnique: jest.fn(),
    },
    gradingStructure: {
      updateMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      findFirst: jest.fn(),
    },
    parent: {
      findUnique: jest.fn(),
    },
    auditLog: {
      create: jest.fn().mockResolvedValue({}),
    },
  };
  return mockPrisma;
});

const app = require('../server');
const prisma = require('../prisma');
const { createAuthCookie } = require('./helpers');

describe('Grading Structure API', () => {
  const activeYear = {
    id: 'year-2026-2027',
    year: '2026/2027',
    isActive: true,
    branchId: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.academicYear.findFirst.mockResolvedValue(activeYear);
    prisma.academicYear.findUnique.mockResolvedValue(activeYear);
    prisma.branch.findUnique.mockResolvedValue({
      id: 'branch-1',
      name: 'Main Campus',
      schoolId: 'school-1',
    });
    prisma.gradingStructure.updateMany.mockResolvedValue({ count: 1 });
    prisma.gradingStructure.findFirst.mockResolvedValue(null);
    prisma.gradingStructure.create.mockImplementation(async ({ data }) => ({
      id: 'gs-new-1',
      ...data,
    }));
    prisma.gradingStructure.update.mockImplementation(async ({ where, data }) => ({
      id: where.id,
      branchId: 'branch-1',
      ...data,
    }));
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('saves valid dynamic grading components using only fields defined in Prisma GradingStructure schema', async () => {
    const adminCookie = createAuthCookie({ _id: 'superadmin-1', role: 'SuperAdmin' });
    const payload = {
      components: [
        { name: 'Quiz', weight: 10 },
        { name: 'Assignment2', weight: 20 },
        { name: 'Midterm', weight: 30 },
        { name: 'Final', weight: 40 },
      ],
      passMark: 55,
    };

    const res = await request(app)
      .post('/api/classroom/grading-structure')
      .set('Cookie', [adminCookie])
      .send(payload);

    expect(res.statusCode).toBe(200);
    expect(res.body.components).toEqual(payload.components);
    expect(res.body.passMark).toBe(55);
    expect(res.body.branchId).toBeNull();
    expect(prisma.gradingStructure.updateMany).toHaveBeenCalledWith({
      where: { academicYearId: activeYear.id, branchId: null },
      data: { isActive: false },
    });
    expect(prisma.gradingStructure.create).toHaveBeenCalledTimes(1);

    const createdData = prisma.gradingStructure.create.mock.calls[0][0].data;
    const schemaFields = new Set(
      Prisma.dmmf.datamodel.models
        .find((m) => m.name === 'GradingStructure')
        .fields.map((f) => f.name)
    );
    for (const key of Object.keys(createdData)) {
      expect(schemaFields.has(key)).toBe(true);
    }
    expect(mockBumpResourceVersion).toHaveBeenCalledWith('classrooms');
  });

  it('allows SchoolAdmin to configure a branch-specific grading structure', async () => {
    const schoolAdminCookie = createAuthCookie({
      _id: 'school-admin-1',
      role: 'Admin',
      scopeType: 'SchoolAdmin',
      schoolId: 'school-1',
      branchId: null,
    });
    const payload = {
      branchId: 'branch-1',
      components: [
        { name: 'Coursework', weight: 40 },
        { name: 'Final Exam', weight: 60 },
      ],
      passMark: 60,
    };

    const res = await request(app)
      .post('/api/classroom/grading-structure')
      .set('Cookie', [schoolAdminCookie])
      .send(payload);

    expect(res.statusCode).toBe(200);
    expect(res.body.branchId).toBe('branch-1');
    expect(res.body.isCustom).toBe(true);
    expect(res.body.passMark).toBe(60);
    expect(prisma.gradingStructure.updateMany).toHaveBeenCalledWith({
      where: { academicYearId: activeYear.id, branchId: 'branch-1' },
      data: { isActive: false },
    });
    expect(prisma.gradingStructure.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        branchId: 'branch-1',
        academicYearId: activeYear.id,
        passMark: 60,
      }),
    });
  });

  it('blocks SchoolAdmin from modifying a branch outside their school', async () => {
    prisma.branch.findUnique.mockResolvedValue({
      id: 'branch-other',
      name: 'Other School Branch',
      schoolId: 'school-2',
    });

    const schoolAdminCookie = createAuthCookie({
      _id: 'school-admin-1',
      role: 'Admin',
      scopeType: 'SchoolAdmin',
      schoolId: 'school-1',
      branchId: null,
    });

    const res = await request(app)
      .post('/api/classroom/grading-structure')
      .set('Cookie', [schoolAdminCookie])
      .send({
        branchId: 'branch-other',
        components: [{ name: 'Final', weight: 100 }],
        passMark: 50,
      });

    expect(res.statusCode).toBe(403);
    expect(prisma.gradingStructure.create).not.toHaveBeenCalled();
  });

  it('allows BranchAdmin to customize only their own assigned branch and ignores spoofed branchId', async () => {
    const branchAdminCookie = createAuthCookie({
      _id: 'branch-admin-1',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      schoolId: 'school-1',
      branchId: 'branch-1',
    });

    const res = await request(app)
      .post('/api/classroom/grading-structure')
      .set('Cookie', [branchAdminCookie])
      .send({
        branchId: 'branch-other',
        components: [
          { name: 'Quiz', weight: 30 },
          { name: 'Final', weight: 70 },
        ],
        passMark: 55,
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.branchId).toBe('branch-1');
    expect(prisma.gradingStructure.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        branchId: 'branch-1',
        passMark: 55,
      }),
    });
  });

  it('rejects BranchAdmin without an assigned branch and rejects Teacher/LevelAdmin', async () => {
    const unassignedBranchAdmin = createAuthCookie({
      _id: 'branch-admin-no-branch',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: null,
    });
    const levelAdminCookie = createAuthCookie({
      _id: 'level-admin-1',
      role: 'Admin',
      scopeType: 'LevelAdmin',
      branchId: 'branch-1',
    });
    const teacherCookie = createAuthCookie({ _id: 'teacher-1', role: 'Teacher' });

    const resUnassigned = await request(app)
      .post('/api/classroom/grading-structure')
      .set('Cookie', [unassignedBranchAdmin])
      .send({ components: [{ name: 'Final', weight: 100 }], passMark: 50 });

    const resLevel = await request(app)
      .post('/api/classroom/grading-structure')
      .set('Cookie', [levelAdminCookie])
      .send({ components: [{ name: 'Final', weight: 100 }], passMark: 50 });

    const resTeacher = await request(app)
      .post('/api/classroom/grading-structure')
      .set('Cookie', [teacherCookie])
      .send({ components: [{ name: 'Final', weight: 100 }], passMark: 50 });

    expect(resUnassigned.statusCode).toBe(403);
    expect(resLevel.statusCode).toBe(403);
    expect(resTeacher.statusCode).toBe(403);
    expect(prisma.gradingStructure.create).not.toHaveBeenCalled();
  });

  it('GET /grading-structure resolves branch-specific override first and falls back to school default', async () => {
    const schoolAdminCookie = createAuthCookie({
      _id: 'school-admin-1',
      role: 'Admin',
      scopeType: 'SchoolAdmin',
      schoolId: 'school-1',
      branchId: null,
    });

    const defaultStructure = {
      id: 'gs-default',
      branchId: null,
      academicYearId: activeYear.id,
      components: [{ name: 'Final', weight: 100 }],
      passMark: 50,
    };

    prisma.gradingStructure.findFirst
      .mockResolvedValueOnce(null) // branch-1 specific lookup
      .mockResolvedValueOnce(defaultStructure); // global fallback

    const resInherited = await request(app)
      .get('/api/classroom/grading-structure?branchId=branch-1')
      .set('x-no-cache', '1')
      .set('Cookie', [schoolAdminCookie]);

    expect(resInherited.statusCode).toBe(200);
    expect(resInherited.body.isInherited).toBe(true);
    expect(resInherited.body.isCustom).toBe(false);
    expect(resInherited.body.components).toEqual(defaultStructure.components);

    const customStructure = {
      id: 'gs-branch-1',
      branchId: 'branch-1',
      academicYearId: activeYear.id,
      components: [{ name: 'Lab', weight: 30 }, { name: 'Exam', weight: 70 }],
      passMark: 65,
    };
    prisma.gradingStructure.findFirst.mockResolvedValueOnce(customStructure);

    const resCustom = await request(app)
      .get('/api/classroom/grading-structure?branchId=branch-1')
      .set('x-no-cache', '1')
      .set('Cookie', [schoolAdminCookie]);

    expect(resCustom.statusCode).toBe(200);
    expect(resCustom.body.isInherited).toBe(false);
    expect(resCustom.body.isCustom).toBe(true);
    expect(resCustom.body.passMark).toBe(65);
    expect(resCustom.body.components).toEqual(customStructure.components);
  });

  it('DELETE /grading-structure resets a branch back to the school-wide default', async () => {
    const schoolAdminCookie = createAuthCookie({
      _id: 'school-admin-1',
      role: 'Admin',
      scopeType: 'SchoolAdmin',
      schoolId: 'school-1',
      branchId: null,
    });

    prisma.gradingStructure.findFirst.mockResolvedValueOnce({
      id: 'gs-default',
      branchId: null,
      components: [{ name: 'Quiz', weight: 20 }, { name: 'Final', weight: 80 }],
      passMark: 50,
    });

    const res = await request(app)
      .delete('/api/classroom/grading-structure?branchId=branch-1')
      .set('Cookie', [schoolAdminCookie]);

    expect(res.statusCode).toBe(200);
    expect(res.body.isCustom).toBe(false);
    expect(res.body.isInherited).toBe(true);
    expect(prisma.gradingStructure.updateMany).toHaveBeenCalledWith({
      where: {
        academicYearId: activeYear.id,
        branchId: 'branch-1',
        isActive: true,
      },
      data: { isActive: false },
    });
  });

  it('rejects weights that do not sum to 100%', async () => {
    const adminCookie = createAuthCookie({ _id: 'superadmin-1', role: 'SuperAdmin' });
    const res = await request(app)
      .post('/api/classroom/grading-structure')
      .set('Cookie', [adminCookie])
      .send({
        components: [
          { name: 'Quiz', weight: 10 },
          { name: 'Final', weight: 40 },
        ],
        passMark: 50,
      });

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toMatch(/100%/i);
    expect(prisma.gradingStructure.create).not.toHaveBeenCalled();
  });
});
