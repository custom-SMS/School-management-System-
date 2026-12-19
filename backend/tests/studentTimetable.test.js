const request = require('supertest');

jest.mock('../utils/cacheVersions', () => ({
  getResourceVersion: jest.fn().mockResolvedValue(1),
  bumpResourceVersion: jest.fn().mockResolvedValue(2),
}));

jest.mock('../prisma', () => ({
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  academicYear: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  semester: {
    findFirst: jest.fn(),
  },
  student: {
    findUnique: jest.fn(),
  },
  parent: {
    findUnique: jest.fn(),
  },
  enrollment: {
    findUnique: jest.fn(),
  },
  class: {
    findMany: jest.fn(),
  },
  timetable: {
    findMany: jest.fn(),
  },
}));

const app = require('../server');
const prisma = require('../prisma');
const { createAuthCookie } = require('./helpers');

const BRANCH_1_ID = '55555555-5555-4555-8555-555555555551';
const GLOBAL_YEAR_ID = '33333333-3333-4333-8333-333333333331';
const BRANCH_YEAR_ID = '33333333-3333-4333-8333-333333333332';
const SEMESTER_ID = '44444444-4444-4444-8444-444444444444';
const STUDENT_ID = '22222222-2222-4222-8222-222222222222';
const CLASS_ID = '11111111-1111-4111-8111-111111111111';
const SECTION_ID = '66666666-6666-4666-8666-666666666666';

describe('Student Timetable (Branch-Aware Academic Year & All Assigned Slots)', () => {
  const sampleSlots = [
    {
      id: 'slot-1',
      dayOfWeek: 'Monday',
      startTime: '02:00',
      endTime: '02:40',
      room: '101',
      class: { id: CLASS_ID, name: 'Grade 3' },
      section: { id: SECTION_ID, name: 'Section A' },
      subject: { id: 'sub-1', name: 'Og-Aartii' },
      semester: { id: SEMESTER_ID, name: 'Semester 1', order: 1 },
    },
    {
      id: 'slot-2',
      dayOfWeek: 'Friday',
      startTime: '02:00',
      endTime: '02:40',
      room: '102',
      class: { id: CLASS_ID, name: 'Grade 3' },
      section: null,
      subject: { id: 'sub-2', name: 'Herrega' },
      semester: { id: SEMESTER_ID, name: 'Semester 1', order: 1 },
    },
    {
      id: 'slot-3',
      dayOfWeek: 'Friday',
      startTime: '02:40',
      endTime: '03:20',
      room: '102',
      class: { id: CLASS_ID, name: 'Grade 3' },
      section: null,
      subject: { id: 'sub-3', name: 'Amharic' },
      semester: { id: SEMESTER_ID, name: 'Semester 1', order: 1 },
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();

    prisma.academicYear.findFirst.mockImplementation(async ({ where } = {}) => {
      if (where?.branchId === BRANCH_1_ID) {
        return { id: BRANCH_YEAR_ID, year: '2026/2027', isActive: true, branchId: BRANCH_1_ID };
      }
      return { id: GLOBAL_YEAR_ID, year: '2026/2027', isActive: true, branchId: null };
    });

    prisma.semester.findFirst.mockResolvedValue({
      id: SEMESTER_ID,
      name: 'Semester 1',
      isActive: true,
      academicYearId: BRANCH_YEAR_ID,
    });

    prisma.student.findUnique.mockResolvedValue({
      id: STUDENT_ID,
      branchId: BRANCH_1_ID,
    });

    prisma.parent.findUnique.mockResolvedValue({
      id: 'parent-1',
      children: [{ id: STUDENT_ID }],
    });

    prisma.enrollment.findUnique.mockImplementation(async ({ where } = {}) => {
      if (where?.studentId_academicYearId?.academicYearId === BRANCH_YEAR_ID) {
        return {
          id: 'enr-1',
          studentId: STUDENT_ID,
          academicYearId: BRANCH_YEAR_ID,
          grade: 'Grade 3',
          sectionId: SECTION_ID,
          section: { id: SECTION_ID, classId: CLASS_ID },
          student: { classes: [{ id: CLASS_ID }] },
        };
      }
      return null;
    });

    prisma.class.findMany.mockResolvedValue([{ id: CLASS_ID }]);
    prisma.timetable.findMany.mockResolvedValue(sampleSlots);
  });

  test('Student resolves branch-specific active academic year and receives all weekly slots', async () => {
    const cookie = createAuthCookie({
      _id: 'student-user-1',
      role: 'Student',
      name: 'Aadil Student',
      branchId: BRANCH_1_ID,
    });

    const res = await request(app)
      .get('/api/timetables/student/me')
      .set('Cookie', cookie);

    expect(res.statusCode).toBe(200);
    expect(res.body.academicYear.id).toBe(BRANCH_YEAR_ID);
    expect(res.body.timetable).toHaveLength(3);
    expect(res.body.timetable.map((s) => s.subject.name)).toEqual([
      'Og-Aartii',
      'Herrega',
      'Amharic',
    ]);

    expect(prisma.class.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          academicYearId: BRANCH_YEAR_ID,
          branchId: BRANCH_1_ID,
        }),
      })
    );
    expect(prisma.timetable.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          academicYearId: BRANCH_YEAR_ID,
          classId: { in: [CLASS_ID] },
        }),
      })
    );
  });

  test('Parent resolves child student branchId and receives all assigned timetable slots', async () => {
    const cookie = createAuthCookie({
      _id: 'parent-user-1',
      role: 'Parent',
      name: 'Parent User',
      branchId: null,
    });

    const res = await request(app)
      .get(`/api/timetables/student/me?childStudentId=${STUDENT_ID}`)
      .set('Cookie', cookie);

    expect(res.statusCode).toBe(200);
    expect(prisma.parent.findUnique).toHaveBeenCalledWith({
      where: { userId: 'parent-user-1' },
      include: { children: { select: { id: true } } },
    });
    expect(prisma.student.findUnique).toHaveBeenCalledWith({
      where: { id: STUDENT_ID },
      select: { id: true, branchId: true },
    });
    expect(res.body.academicYear.id).toBe(BRANCH_YEAR_ID);
    expect(res.body.timetable).toHaveLength(3);
  });

  test('Parent cannot view timetable for an unlinked student (403)', async () => {
    const OTHER_STUDENT_ID = '99999999-9999-4999-8999-999999999999';
    const cookie = createAuthCookie({
      _id: 'parent-user-1',
      role: 'Parent',
      name: 'Parent User',
      branchId: null,
    });

    const res = await request(app)
      .get(`/api/timetables/student/me?childStudentId=${OTHER_STUDENT_ID}`)
      .set('Cookie', cookie);

    expect(res.statusCode).toBe(403);
    expect(prisma.timetable.findMany).not.toHaveBeenCalled();
  });
});
