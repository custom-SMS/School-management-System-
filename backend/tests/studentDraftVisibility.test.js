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
    findUnique: jest.fn(),
  },
  student: {
    findUnique: jest.fn(),
  },
  parent: {
    findUnique: jest.fn(),
  },
  gradingStructure: {
    findFirst: jest.fn(),
  },
  grade: {
    findMany: jest.fn(),
  },
  subject: {
    findMany: jest.fn(),
  },
  classSubject: {
    findMany: jest.fn(),
  },
  timetable: {
    findMany: jest.fn(),
  },
  fee: {
    findMany: jest.fn(),
    aggregate: jest.fn(),
  },
  attendanceRecord: {
    groupBy: jest.fn(),
  },
  attendance: {
    findMany: jest.fn(),
  },
}));

const app = require('../server');
const prisma = require('../prisma');
const { createAuthCookie } = require('./helpers');

const GLOBAL_YEAR_ID = '33333333-3333-4333-8333-333333333331';
const BRANCH_YEAR_ID = '33333333-3333-4333-8333-333333333332';
const VALID_SEM_ID = '44444444-4444-4444-8444-444444444444';
const BRANCH_1_ID = '55555555-5555-4555-8555-555555555551';
const STUDENT_ID = '22222222-2222-4222-8222-222222222222';
const CLASS_ID = '11111111-1111-4111-8111-111111111111';

describe('Student & Parent Draft Mark Visibility (Dynamic Components & Branch Year)', () => {
  const customComponents = [
    { name: 'Test1', weight: 15 },
    { name: 'Midterm_1', weight: 30 },
    { name: 'Class participation, exercisebook', weight: 15 },
    { name: 'Final', weight: 40 },
  ];

  const draftGradeRecord = {
    id: 'grade-1',
    studentId: STUDENT_ID,
    classId: CLASS_ID,
    teacherId: 'teacher-user-1',
    subject: 'Chemistry',
    subjectId: null,
    academicYearId: BRANCH_YEAR_ID,
    semesterId: VALID_SEM_ID,
    quiz: 0,
    assignment: 0,
    test: 0,
    midterm: 0,
    final: 0,
    componentScores: {
      Test1: 10,
      Midterm_1: null,
      'Class participation, exercisebook': null,
      Final: null,
    },
    total: 10,
    percentage: 10,
    submissionStatus: 'Draft',
    updatedAt: new Date('2026-12-19T12:00:00Z'),
    createdAt: new Date('2026-12-19T12:00:00Z'),
    class: { id: CLASS_ID, name: 'Grade 12 (Natural)', subject: 'Chemistry', stream: 'Natural' },
    subjectRef: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();

    prisma.academicYear.findFirst.mockImplementation(async ({ where } = {}) => {
      if (where?.branchId === BRANCH_1_ID) {
        return { id: BRANCH_YEAR_ID, year: '2026/2027', isActive: true, branchId: BRANCH_1_ID };
      }
      return { id: GLOBAL_YEAR_ID, year: '2026/2027', isActive: true, branchId: null };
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
      academicYearId: BRANCH_YEAR_ID,
    });
    prisma.semester.findFirst.mockResolvedValue({
      id: VALID_SEM_ID,
      name: 'Semester 1',
      order: 1,
      academicYearId: BRANCH_YEAR_ID,
    });

    prisma.student.findUnique.mockResolvedValue({
      id: STUDENT_ID,
      userId: 'user-student-1',
      studentId: 'STU/0038/19',
      grade: 'Grade 12',
      branchId: BRANCH_1_ID,
      user: { id: 'user-student-1', name: 'Abdela Hussein Alo', email: 'stu@school.test' },
      enrollments: [],
    });

    prisma.gradingStructure.findFirst.mockImplementation(async ({ where } = {}) => {
      if (where?.branchId === BRANCH_1_ID && where?.academicYearId === BRANCH_YEAR_ID) {
        return {
          id: 'gs-1',
          branchId: BRANCH_1_ID,
          academicYearId: BRANCH_YEAR_ID,
          components: customComponents,
          passMark: 50,
        };
      }
      return null;
    });

    prisma.grade.findMany.mockImplementation(async ({ where } = {}) => {
      if (where?.academicYearId && where.academicYearId !== draftGradeRecord.academicYearId) {
        return [];
      }
      if (where?.semesterId && where.semesterId !== draftGradeRecord.semesterId) {
        return [];
      }
      return [draftGradeRecord];
    });
    prisma.subject.findMany.mockResolvedValue([]);
    prisma.classSubject.findMany.mockResolvedValue([]);
    prisma.timetable.findMany.mockResolvedValue([]);

    prisma.fee.findMany.mockResolvedValue([]);
    prisma.fee.aggregate.mockResolvedValue({ _sum: { amount: 0 }, _count: 0 });
    prisma.attendanceRecord.groupBy.mockResolvedValue([]);
    prisma.attendance.findMany.mockResolvedValue([]);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('shows teacher draft marks with custom componentScores to Student on /students/me/subjects and /results', async () => {
    const studentCookie = createAuthCookie({
      _id: 'user-student-1',
      role: 'Student',
      branchId: BRANCH_1_ID,
    });

    const summaryRes = await request(app)
      .get(`/api/students/me/subjects?semesterId=${VALID_SEM_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [studentCookie]);

    expect(summaryRes.statusCode).toBe(200);
    expect(summaryRes.body.subjects).toHaveLength(1);
    expect(summaryRes.body.subjects[0].subjectName).toBe('Chemistry');
    expect(summaryRes.body.subjects[0].latestTotalMarks).toBe(10);
    expect(summaryRes.body.subjects[0].latestPercentage).toBe(66.67);

    const detailRes = await request(app)
      .get(`/api/students/me/subjects/Chemistry/results?semesterId=${VALID_SEM_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [studentCookie]);

    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.body.summary.totalMarks).toBe(10);
    expect(detailRes.body.summary.percentage).toBe(66.67);
    const test1Row = detailRes.body.assessments.find((a) => a.name === 'Test1');
    expect(test1Row).toBeDefined();
    expect(test1Row.score).toBe(10);
    expect(test1Row.max).toBe(15);
    const finalRow = detailRes.body.assessments.find((a) => a.name === 'Final');
    expect(finalRow.score).toBeNull();
    expect(finalRow.percentage).toBeNull();
  });

  it('includes componentScores (with 0 normalized to null) and branch-year draft grades on /stats/student/me and /stats/parent/me', async () => {
    const expectedPortalMarks = {
      Test1: 10,
      Midterm_1: null,
      'Class participation, exercisebook': null,
      Final: null,
    };
    const studentCookie = createAuthCookie({
      _id: 'user-student-1',
      role: 'Student',
      branchId: BRANCH_1_ID,
    });

    const studentStatsRes = await request(app)
      .get(`/api/stats/student/me?semesterId=${VALID_SEM_ID}`)
      .set('Cookie', [studentCookie]);

    expect(studentStatsRes.statusCode).toBe(200);
    expect(studentStatsRes.body.grades).toHaveLength(1);
    expect(studentStatsRes.body.grades[0].marks).toEqual(expectedPortalMarks);
    expect(studentStatsRes.body.grades[0].percentage).toBe(10);

    prisma.parent.findUnique.mockResolvedValue({
      id: 'parent-1',
      parentId: 'PAR/001',
      fullName: 'Parent One',
      children: [{ id: STUDENT_ID }],
    });

    const parentCookie = createAuthCookie({
      _id: 'user-parent-1',
      role: 'Parent',
    });

    const parentStatsRes = await request(app)
      .get('/api/stats/parent/me')
      .set('Cookie', [parentCookie]);

    expect(parentStatsRes.statusCode).toBe(200);
    expect(parentStatsRes.body.children).toHaveLength(1);
    expect(parentStatsRes.body.children[0].grades[0].marks).toEqual(expectedPortalMarks);
    expect(parentStatsRes.body.children[0].grades[0].percentage).toBe(10);
    expect(parentStatsRes.body.children[0].grades[0].isComplete).toBe(false);
    expect(parentStatsRes.body.children[0].allAssessmentsComplete).toBe(false);

    // When every assessment component across all assigned subjects has been graded,
    // isComplete and allAssessmentsComplete become true.
    prisma.grade.findMany.mockResolvedValue([
      {
        ...draftGradeRecord,
        componentScores: {
          Test1: 12,
          Midterm_1: 24,
          'Class participation, exercisebook': 13,
          Final: 35,
        },
        total: 84,
        percentage: 84,
      },
    ]);

    const completedParentRes = await request(app)
      .get('/api/stats/parent/me')
      .set('Cookie', [parentCookie]);

    expect(completedParentRes.statusCode).toBe(200);
    expect(completedParentRes.body.children[0].grades[0].isComplete).toBe(true);
    expect(completedParentRes.body.children[0].allAssessmentsComplete).toBe(true);
  });

  it('treats explicit 0 score as graded (0) while keeping null unfilled components as null (-)', async () => {
    prisma.grade.findMany.mockResolvedValue([
      {
        ...draftGradeRecord,
        componentScores: {
          Test1: 5,
          Midterm_1: 0,
          'Class participation, exercisebook': null,
          Final: null,
        },
        total: 5,
        percentage: 5,
      },
    ]);

    const studentCookie = createAuthCookie({
      _id: 'user-student-1',
      role: 'Student',
      branchId: BRANCH_1_ID,
    });

    const detailRes = await request(app)
      .get(`/api/students/me/subjects/Chemistry/results?semesterId=${VALID_SEM_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [studentCookie]);

    expect(detailRes.statusCode).toBe(200);
    const midtermRow = detailRes.body.assessments.find((a) => a.name === 'Midterm_1');
    expect(midtermRow.score).toBe(0);
    expect(midtermRow.percentage).toBe(0);
    const finalRow = detailRes.body.assessments.find((a) => a.name === 'Final');
    expect(finalRow.score).toBeNull();
    expect(finalRow.percentage).toBeNull();
    expect(detailRes.body.summary.totalMarks).toBe(5);
    expect(detailRes.body.summary.maxTotal).toBe(45);
  });

  it('returns null score and percentage for unfilled components instead of 0', async () => {
    prisma.grade.findMany.mockResolvedValue([
      {
        ...draftGradeRecord,
        componentScores: {
          Test1: 5,
          Midterm_1: 21,
          'Class participation, exercisebook': null,
          Final: null,
        },
        total: 26,
        percentage: 26,
      },
    ]);

    const studentCookie = createAuthCookie({
      _id: 'user-student-1',
      role: 'Student',
      branchId: BRANCH_1_ID,
    });

    const detailRes = await request(app)
      .get(`/api/students/me/subjects/Chemistry/results?semesterId=${VALID_SEM_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [studentCookie]);

    expect(detailRes.statusCode).toBe(200);
    const unfilledRow = detailRes.body.assessments.find((a) => a.name === 'Final');
    expect(unfilledRow).toBeDefined();
    expect(unfilledRow.score).toBeNull();
    expect(unfilledRow.percentage).toBeNull();
    expect(detailRes.body.summary.totalMarks).toBe(26);
    expect(detailRes.body.summary.maxTotal).toBe(45);
  });

  it('includes all subjects offered in the student grade even before any marks are entered', async () => {
    prisma.student.findUnique.mockResolvedValue({
      id: STUDENT_ID,
      userId: 'user-student-1',
      studentId: 'STU/0311/19',
      grade: 'Grade 3',
      branchId: BRANCH_1_ID,
      user: { id: 'user-student-1', name: 'Aadil', email: 'stu@school.test' },
      enrollments: [
        {
          academicYearId: BRANCH_YEAR_ID,
          grade: 'Grade 3',
          section: { id: 'sec-1', name: 'A', classId: CLASS_ID, class: { id: CLASS_ID, name: 'Grade 3' } },
        },
      ],
    });

    prisma.subject.findMany.mockResolvedValue([
      { id: 'sub-1', name: 'Herrega', gradesOffered: ['Grade 3'] },
      { id: 'sub-2', name: 'Amharic', gradesOffered: ['Grade 3'] },
      { id: 'sub-3', name: 'Gadaa', gradesOffered: ['Grade 3'] },
      { id: 'sub-4', name: 'S/Naannoo', gradesOffered: ['Grade 3'] },
      { id: 'sub-5', name: 'English', gradesOffered: ['Grade 3'] },
      { id: 'sub-6', name: 'Og-Aartii', gradesOffered: ['Grade 3'] },
      { id: 'sub-other', name: 'Biology', gradesOffered: ['Grade 9'] },
    ]);

    prisma.grade.findMany.mockResolvedValue([
      {
        ...draftGradeRecord,
        subject: 'Herrega',
        componentScores: { Test1: 6, Midterm_1: 14, 'Class participation, exercisebook': null, Final: null },
      },
    ]);

    const studentCookie = createAuthCookie({
      _id: 'user-student-1',
      role: 'Student',
      branchId: BRANCH_1_ID,
    });

    const summaryRes = await request(app)
      .get(`/api/students/me/subjects?semesterId=${VALID_SEM_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [studentCookie]);

    expect(summaryRes.statusCode).toBe(200);
    const names = summaryRes.body.subjects.map((s) => s.subjectName);
    expect(names).toEqual(['Amharic', 'English', 'Gadaa', 'Herrega', 'Og-Aartii', 'S/Naannoo']);
    const amharic = summaryRes.body.subjects.find((s) => s.subjectName === 'Amharic');
    expect(amharic.latestTotalMarks).toBeNull();
    expect(amharic.latestPercentage).toBeNull();

    const detailRes = await request(app)
      .get(`/api/students/me/subjects/${amharic.subjectKey}/results?semesterId=${VALID_SEM_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [studentCookie]);

    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.body.subject.name).toBe('Amharic');
    expect(detailRes.body.assessments.every((a) => a.score === null && a.percentage === null)).toBe(true);
    expect(detailRes.body.summary.totalMarks).toBeNull();

    prisma.parent.findUnique.mockResolvedValue({
      id: 'parent-1',
      parentId: 'PAR/001',
      fullName: 'Parent One',
      children: [{ id: STUDENT_ID }],
    });
    const parentCookie = createAuthCookie({
      _id: 'user-parent-1',
      role: 'Parent',
    });
    const parentStatsRes = await request(app)
      .get('/api/stats/parent/me')
      .set('Cookie', [parentCookie]);

    expect(parentStatsRes.statusCode).toBe(200);
    const child = parentStatsRes.body.children[0];
    expect(child.assignedSubjectsCount).toBe(6);
    expect(child.subjects.map((s) => s.subjectName)).toEqual([
      'Herrega',
      'Amharic',
      'Gadaa',
      'S/Naannoo',
      'English',
      'Og-Aartii',
    ]);
    const ungradedSubject = child.subjects.find((s) => s.subjectName === 'Og-Aartii');
    expect(ungradedSubject.percentage).toBeNull();
    expect(ungradedSubject.isComplete).toBe(false);
  });
});
