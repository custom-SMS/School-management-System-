const request = require('supertest');

jest.mock('../utils/cacheVersions', () => ({
  getResourceVersion: jest.fn().mockResolvedValue(1),
  bumpResourceVersion: jest.fn().mockResolvedValue(2),
}));

jest.mock('../prisma', () => ({
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  $queryRawUnsafe: jest.fn().mockResolvedValue([]),
  $executeRawUnsafe: jest.fn().mockResolvedValue(1),
  systemSetting: {
    findUnique: jest.fn(),
  },
  branch: {
    findUnique: jest.fn(),
  },
  class: {
    findUnique: jest.fn(),
  },
  teacher: {
    findUnique: jest.fn(),
  },
  teacherAssignment: {
    findFirst: jest.fn(),
  },
  academicYear: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  semester: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  enrollment: {
    findMany: jest.fn(),
  },
  student: {
    findMany: jest.fn(),
  },
  gradingStructure: {
    findFirst: jest.fn(),
  },
  grade: {
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
}));

const app = require('../server');
const prisma = require('../prisma');
const { createAuthCookie } = require('./helpers');

const VALID_CLASS_ID = '11111111-1111-4111-8111-111111111111';
const VALID_STUDENT_ID = '22222222-2222-4222-8222-222222222222';
const GLOBAL_YEAR_ID = '33333333-3333-4333-8333-333333333331';
const BRANCH_YEAR_ID = '33333333-3333-4333-8333-333333333332';
const VALID_SEM_ID = '44444444-4444-4444-8444-444444444444';
const BRANCH_1_ID = '55555555-5555-4555-8555-555555555551';

describe('Teacher Grade Draft Persistence & Structure Alignment', () => {
  const customComponents = [
    { name: 'Test1', weight: 15 },
    { name: 'Midterm_1', weight: 30 },
    { name: 'Class participation, exercisebook', weight: 15 },
    { name: 'Final', weight: 40 },
  ];

  beforeEach(() => {
    jest.clearAllMocks();

    prisma.branch.findUnique.mockResolvedValue({
      id: BRANCH_1_ID,
      name: 'Biyyaf Main',
      schoolId: 'school-1',
    });

    prisma.class.findUnique.mockResolvedValue({
      id: VALID_CLASS_ID,
      name: 'Grade 12 (Natural)',
      branchId: BRANCH_1_ID,
      teacherId: 'teacher-1',
      academicYearId: BRANCH_YEAR_ID,
    });

    prisma.teacher.findUnique.mockResolvedValue({
      id: 'teacher-1',
      userId: 'user-teacher-1',
      branchId: null,
    });

    // Global middleware calls academicYear.findFirst with { isActive: true, branchId: null }.
    // Branch-scoped queries pass { isActive: true, branchId: BRANCH_1_ID }.
    prisma.academicYear.findFirst.mockImplementation(async ({ where } = {}) => {
      if (where?.branchId === BRANCH_1_ID) {
        return {
          id: BRANCH_YEAR_ID,
          year: '2026/2027',
          isActive: true,
          branchId: BRANCH_1_ID,
        };
      }
      return {
        id: GLOBAL_YEAR_ID,
        year: '2026/2027',
        isActive: true,
        branchId: null,
      };
    });

    prisma.academicYear.findUnique.mockImplementation(async ({ where } = {}) => ({
      id: where?.id || BRANCH_YEAR_ID,
      year: '2026/2027',
      isActive: true,
      branchId: where?.id === BRANCH_YEAR_ID ? BRANCH_1_ID : null,
    }));

    prisma.semester.findUnique.mockResolvedValue({
      id: VALID_SEM_ID,
      name: 'Semester 1',
      order: 1,
      isActive: true,
      academicYearId: BRANCH_YEAR_ID,
    });

    prisma.student.findMany.mockResolvedValue([
      {
        id: VALID_STUDENT_ID,
        branchId: BRANCH_1_ID,
        classes: [{ id: VALID_CLASS_ID }],
        enrollments: [
          {
            id: 'enr-1',
            academicYearId: BRANCH_YEAR_ID,
            status: 'Enrolled',
            section: { id: 'sec-1', classId: VALID_CLASS_ID },
          },
        ],
      },
    ]);

    prisma.gradingStructure.findFirst.mockImplementation(async ({ where } = {}) => {
      if (where?.branchId === BRANCH_1_ID && where?.academicYearId === BRANCH_YEAR_ID) {
        return {
          id: 'gs-branch-1',
          branchId: BRANCH_1_ID,
          academicYearId: BRANCH_YEAR_ID,
          components: customComponents,
          passMark: 50,
        };
      }
      return null;
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('persists custom component draft marks and returns them on immediate GET even when branch year differs from global year', async () => {
    const cookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      schoolId: 'school-1',
      branchId: null,
    });

    const storedGrades = [];
    prisma.grade.findMany.mockImplementation(async ({ where } = {}) =>
      storedGrades.filter((g) => {
        if (where?.classId && g.classId !== where.classId) return false;
        if (where?.subject && g.subject !== where.subject) return false;
        if (where?.academicYearId && g.academicYearId !== where.academicYearId) return false;
        if (where?.semesterId && g.semesterId !== where.semesterId) return false;
        if (where?.studentId?.in && !where.studentId.in.includes(g.studentId)) return false;
        return true;
      }),
    );
    prisma.grade.create.mockImplementation(async ({ data }) => {
      const record = {
        id: 'grade-created-1',
        submissionStatus: 'Draft',
        ...data,
        student: {
          id: data.studentId,
          studentId: 'STU/0038/19',
          user: { id: 'u-stu-1', name: 'Abdela Hussein Alo', email: 'stu@school.test' },
        },
        semester: { id: VALID_SEM_ID, name: 'Semester 1', order: 1 },
      };
      storedGrades.push(record);
      return record;
    });
    prisma.$queryRawUnsafe.mockResolvedValue([{ id: 'grade-created-1', submissionStatus: 'Draft' }]);

    const saveRes = await request(app)
      .post('/api/classroom/grades')
      .set('Cookie', [cookie])
      .send({
        classId: VALID_CLASS_ID,
        subject: 'Chemistry ',
        semesterId: VALID_SEM_ID,
        gradesData: [
          {
            student: VALID_STUDENT_ID,
            marks: {
              Test1: 10,
              Midterm_1: null,
              'Class participation, exercisebook': null,
              Final: null,
            },
          },
        ],
      });

    expect(saveRes.statusCode).toBe(200);
    expect(storedGrades).toHaveLength(1);
    expect(storedGrades[0].academicYearId).toBe(BRANCH_YEAR_ID);
    expect(storedGrades[0].componentScores).toEqual({
      Test1: 10,
      Midterm_1: null,
      'Class participation, exercisebook': null,
      Final: null,
    });

    const getRes = await request(app)
      .get(`/api/classroom/grades/${VALID_CLASS_ID}/${encodeURIComponent('Chemistry ')}?semesterId=${VALID_SEM_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [cookie]);

    expect(getRes.statusCode).toBe(200);
    expect(getRes.body).toHaveLength(1);
    expect(getRes.body[0].marks).toEqual({
      Test1: 10,
      Midterm_1: null,
      'Class participation, exercisebook': null,
      Final: null,
    });
  });

  it('resolves the class branch grading structure for a Teacher even when user.branchId is null', async () => {
    const cookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      schoolId: 'school-1',
      branchId: null,
    });

    const res = await request(app)
      .get(`/api/classroom/grading-structure?branchId=${BRANCH_1_ID}&classId=${VALID_CLASS_ID}&academicYearId=${BRANCH_YEAR_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [cookie]);

    expect(res.statusCode).toBe(200);
    expect(res.body.components).toEqual(customComponents);
    expect(res.body.branchId).toBe(BRANCH_1_ID);
  });

  it('rejects non-zero marks for unknown component keys instead of silently saving zeros', async () => {
    const cookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      schoolId: 'school-1',
      branchId: null,
    });

    // Simulate backend falling back to default components while UI sent custom keys
    prisma.gradingStructure.findFirst.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/classroom/grades')
      .set('Cookie', [cookie])
      .send({
        classId: VALID_CLASS_ID,
        subject: 'Chemistry',
        semesterId: VALID_SEM_ID,
        gradesData: [
          {
            student: VALID_STUDENT_ID,
            marks: {
              Test1: 10,
              Midterm_1: 0,
              'Class participation, exercisebook': 0,
              Final: 0,
            },
          },
        ],
      });

    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe('GRADING_STRUCTURE_MISMATCH');
    expect(prisma.grade.create).not.toHaveBeenCalled();
  });
});
