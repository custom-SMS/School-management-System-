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
    findMany: jest.fn(),
  },
  systemSetting: {
    findUnique: jest.fn(),
  },
  gradingStructure: {
    findFirst: jest.fn(),
  },
  section: {
    findUnique: jest.fn(),
  },
  class: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  teacher: {
    findUnique: jest.fn(),
  },
  teacherAssignment: {
    findFirst: jest.fn(),
  },
  student: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  enrollment: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
  },
  classSubject: {
    findMany: jest.fn(),
  },
  subject: {
    findMany: jest.fn(),
  },
  grade: {
    findMany: jest.fn(),
  },
  attendanceRecord: {
    findMany: jest.fn(),
  },
  reportCard: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
  },
}));

const app = require('../server');
const prisma = require('../prisma');
const { createAuthCookie } = require('./helpers');

const BRANCH_ID = '11111111-1111-4111-8111-111111111111';
const YEAR_ID = '22222222-2222-4222-8222-222222222222';
const SEM_ID = '33333333-3333-4333-8333-333333333333';
const CLASS_ID = '44444444-4444-4444-8444-444444444444';
const SECTION_ID = '55555555-5555-4555-8555-555555555555';
const STUDENT_ID = '66666666-6666-4666-8666-666666666666';

describe('Report Card Completeness (Prevents Premature Pass/Fail)', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    prisma.academicYear.findFirst.mockResolvedValue({
      id: YEAR_ID,
      year: '2026/2027',
      isActive: true,
      branchId: BRANCH_ID,
    });
    prisma.academicYear.findUnique.mockResolvedValue({
      id: YEAR_ID,
      year: '2026/2027',
      isActive: true,
      branchId: BRANCH_ID,
    });
    prisma.semester.findFirst.mockResolvedValue({ id: SEM_ID, order: 1, name: 'Semester 1', isActive: true });
    prisma.semester.findMany.mockResolvedValue([{ id: SEM_ID, order: 1, name: 'Semester 1' }]);

    prisma.gradingStructure.findFirst.mockResolvedValue({
      id: 'gs-1',
      academicYearId: YEAR_ID,
      branchId: BRANCH_ID,
      components: [
        { name: 'Test1', weight: 20 },
        { name: 'Midterm1', weight: 30 },
        { name: 'Final', weight: 50 },
      ],
      passMark: 50,
    });
    prisma.systemSetting.findUnique.mockResolvedValue({ key: 'grading', value: { passMark: 50 } });

    prisma.teacher.findUnique.mockResolvedValue({ id: 'teacher-hr-1', userId: 'user-hr-1', branchId: BRANCH_ID });
    prisma.section.findUnique.mockResolvedValue({
      id: SECTION_ID,
      classId: CLASS_ID,
      class: { id: CLASS_ID, branchId: BRANCH_ID, students: [{ id: STUDENT_ID }] },
      enrollments: [{ studentId: STUDENT_ID }],
    });
    prisma.class.findFirst.mockResolvedValue({ id: CLASS_ID });
    prisma.class.findUnique.mockResolvedValue({
      id: CLASS_ID,
      name: 'Grade 3',
      branchId: BRANCH_ID,
      teacherId: 'teacher-hr-1',
      students: [{ id: STUDENT_ID }],
    });

    prisma.student.findMany.mockResolvedValue([{ id: STUDENT_ID, branchId: BRANCH_ID }]);
    prisma.enrollment.findMany.mockResolvedValue([
      { studentId: STUDENT_ID, grade: 'Grade 3', sectionId: SECTION_ID, section: { id: SECTION_ID, classId: CLASS_ID } },
    ]);
    prisma.enrollment.findFirst.mockResolvedValue({ studentId: STUDENT_ID, grade: 'Grade 3', sectionId: SECTION_ID });

    prisma.classSubject.findMany.mockResolvedValue([
      { classId: CLASS_ID, subjectId: 'sub-1', subject: { id: 'sub-1', name: 'Herrega', department: '' } },
      { classId: CLASS_ID, subjectId: 'sub-2', subject: { id: 'sub-2', name: 'English', department: '' } },
    ]);
    prisma.subject.findMany.mockResolvedValue([]);
  });

  it('returns Incomplete on /report-cards/class when assessments like Final are still missing across subjects', async () => {
    const hrCookie = createAuthCookie({ _id: 'user-hr-1', role: 'Teacher', branchId: BRANCH_ID });

    // Stored report card previously had a stale Fail status
    prisma.reportCard.findMany.mockResolvedValue([
      {
        id: 'rc-1',
        studentId: STUDENT_ID,
        academicYearId: YEAR_ID,
        semesterId: SEM_ID,
        averageScore: 30,
        rank: 1,
        status: 'Fail',
        workflowStatus: 'HomeroomReview',
        student: { id: STUDENT_ID, user: { name: 'Salmaan', email: 's@test.com' } },
      },
    ]);

    // Both subjects exist, but Final is still unfilled (null)
    prisma.grade.findMany.mockResolvedValue([
      {
        studentId: STUDENT_ID,
        subject: 'Herrega',
        percentage: 30,
        submissionStatus: 'SubmittedToHomeroom',
        componentScores: { Test1: 12, Midterm1: 18, Final: null },
      },
      {
        studentId: STUDENT_ID,
        subject: 'English',
        percentage: 30,
        submissionStatus: 'SubmittedToHomeroom',
        componentScores: { Test1: 15, Midterm1: 15, Final: null },
      },
    ]);

    const resIncomplete = await request(app)
      .get(`/api/report-cards/class/${SECTION_ID}/${YEAR_ID}?semesterId=${SEM_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [hrCookie]);

    expect(resIncomplete.statusCode).toBe(200);
    expect(resIncomplete.body).toHaveLength(1);
    expect(resIncomplete.body[0].status).toBe('Incomplete');
    expect(resIncomplete.body[0].averageScore).toBeNull();
    expect(resIncomplete.body[0].rank).toBeNull();

    // Once all components for all subjects are filled, Pass/Fail & average appear
    prisma.reportCard.findMany.mockResolvedValue([
      {
        id: 'rc-1',
        studentId: STUDENT_ID,
        academicYearId: YEAR_ID,
        semesterId: SEM_ID,
        averageScore: 76,
        rank: 1,
        status: 'Pass',
        workflowStatus: 'HomeroomReview',
        student: { id: STUDENT_ID, user: { name: 'Salmaan', email: 's@test.com' } },
      },
    ]);
    prisma.grade.findMany.mockResolvedValue([
      {
        studentId: STUDENT_ID,
        subject: 'Herrega',
        percentage: 72,
        submissionStatus: 'ApprovedByHomeroom',
        componentScores: { Test1: 15, Midterm1: 22, Final: 35 },
      },
      {
        studentId: STUDENT_ID,
        subject: 'English',
        percentage: 80,
        submissionStatus: 'ApprovedByHomeroom',
        componentScores: { Test1: 16, Midterm1: 24, Final: 40 },
      },
    ]);

    const resComplete = await request(app)
      .get(`/api/report-cards/class/${SECTION_ID}/${YEAR_ID}?semesterId=${SEM_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [hrCookie]);

    expect(resComplete.statusCode).toBe(200);
    expect(resComplete.body[0].status).toBe('Pass');
    expect(resComplete.body[0].averageScore).toBe(76);

    // Explicit 0 on Final also counts as graded (e.g., missed/0 final exam)
    prisma.reportCard.findMany.mockResolvedValue([
      {
        id: 'rc-1',
        studentId: STUDENT_ID,
        academicYearId: YEAR_ID,
        semesterId: SEM_ID,
        averageScore: 30,
        rank: 1,
        status: 'Fail',
        workflowStatus: 'HomeroomReview',
        student: { id: STUDENT_ID, user: { name: 'Salmaan', email: 's@test.com' } },
      },
    ]);
    prisma.grade.findMany.mockResolvedValue([
      {
        studentId: STUDENT_ID,
        subject: 'Herrega',
        percentage: 30,
        submissionStatus: 'ApprovedByHomeroom',
        componentScores: { Test1: 12, Midterm1: 18, Final: 0 },
      },
      {
        studentId: STUDENT_ID,
        subject: 'English',
        percentage: 30,
        submissionStatus: 'ApprovedByHomeroom',
        componentScores: { Test1: 15, Midterm1: 15, Final: 0 },
      },
    ]);

    const resZeroComplete = await request(app)
      .get(`/api/report-cards/class/${SECTION_ID}/${YEAR_ID}?semesterId=${SEM_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [hrCookie]);

    expect(resZeroComplete.statusCode).toBe(200);
    expect(resZeroComplete.body[0].status).toBe('Fail');
    expect(resZeroComplete.body[0].averageScore).toBe(30);
  });

  it('does not override Incomplete report card status with live Fail in /report-cards/:studentId/:academicYearId', async () => {
    const adminCookie = createAuthCookie({ _id: 'user-super', role: 'SuperAdmin' });
    prisma.reportCard.findUnique.mockResolvedValue({
      id: 'rc-1',
      studentId: STUDENT_ID,
      academicYearId: YEAR_ID,
      semesterId: SEM_ID,
      averageScore: null,
      status: 'Incomplete',
      student: { id: STUDENT_ID, user: { name: 'Salmaan', email: 's@test.com' } },
    });
    prisma.reportCard.findFirst.mockResolvedValue({
      id: 'rc-1',
      studentId: STUDENT_ID,
      academicYearId: YEAR_ID,
      semesterId: SEM_ID,
      averageScore: null,
      status: 'Incomplete',
      student: { id: STUDENT_ID, user: { name: 'Salmaan', email: 's@test.com' } },
    });
    prisma.grade.findMany.mockResolvedValue([
      { id: 'g-1', subject: 'Herrega', percentage: 25, submissionStatus: 'SubmittedToHomeroom' },
    ]);
    prisma.reportCard.count.mockResolvedValue(1);

    const res = await request(app)
      .get(`/api/report-cards/${STUDENT_ID}/${YEAR_ID}?semesterId=${SEM_ID}`)
      .set('x-no-cache', '1')
      .set('Cookie', [adminCookie]);

    expect(res.statusCode).toBe(200);
    expect(res.body.reportCard.averageScore).toBeNull();
    expect(res.body.reportCard.status).toBe('Incomplete');
  });

  it('keeps sem1Status Incomplete in /report-cards/full when any subject assessment is missing', async () => {
    const hrCookie = createAuthCookie({ _id: 'user-hr-1', role: 'Teacher', branchId: BRANCH_ID });
    prisma.student.findUnique.mockResolvedValue({
      id: STUDENT_ID,
      branchId: BRANCH_ID,
      grade: 'Grade 3',
      user: { id: 'stu-user', name: 'Salmaan', email: 's@test.com' },
      enrollments: [
        { grade: 'Grade 3', section: { id: SECTION_ID, name: 'A', classId: CLASS_ID } },
      ],
      classes: [{ id: CLASS_ID }],
    });
    prisma.grade.findMany.mockResolvedValue([
      {
        id: 'g-1',
        subject: 'Herrega',
        subjectId: 'sub-1',
        semesterId: SEM_ID,
        percentage: 30,
        componentScores: { Test1: 12, Midterm1: 18, Final: null },
        submissionStatus: 'SubmittedToHomeroom',
      },
      {
        id: 'g-2',
        subject: 'English',
        subjectId: 'sub-2',
        semesterId: SEM_ID,
        percentage: 30,
        componentScores: { Test1: 15, Midterm1: 15, Final: null },
        submissionStatus: 'SubmittedToHomeroom',
      },
    ]);
    prisma.attendanceRecord.findMany.mockResolvedValue([]);
    prisma.reportCard.findFirst.mockResolvedValue(null);
    prisma.enrollment.count.mockResolvedValue(1);

    const res = await request(app)
      .get(`/api/report-cards/full/${STUDENT_ID}/${YEAR_ID}`)
      .set('Cookie', [hrCookie]);

    expect(res.statusCode).toBe(200);
    expect(res.body.summary.sem1Status).toBe('Incomplete');
    expect(res.body.summary.sem1OverallAvg).toBeNull();
    expect(res.body.summary.status).toBe('Incomplete');
  });
});
