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
    gradingStructure: {
      updateMany: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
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
    prisma.gradingStructure.updateMany.mockResolvedValue({ count: 1 });
    prisma.gradingStructure.create.mockImplementation(async ({ data }) => ({
      id: 'gs-new-1',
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
    expect(prisma.gradingStructure.updateMany).toHaveBeenCalledWith({
      where: { academicYearId: activeYear.id },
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

  it('rejects non-SuperAdmin users', async () => {
    const teacherCookie = createAuthCookie({ _id: 'teacher-1', role: 'Teacher' });
    const res = await request(app)
      .post('/api/classroom/grading-structure')
      .set('Cookie', [teacherCookie])
      .send({
        components: [{ name: 'Final', weight: 100 }],
        passMark: 50,
      });

    expect(res.statusCode).toBe(403);
    expect(prisma.gradingStructure.create).not.toHaveBeenCalled();
  });
});
