const request = require('supertest');

jest.mock('../prisma', () => ({
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  systemSetting: {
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
    findFirst: jest.fn(),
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
    updateMany: jest.fn(),
  },
  reportCard: {
    findMany: jest.fn(),
    updateMany: jest.fn(),
  },
  auditLog: {
    create: jest.fn(),
  },
}));

const app = require('../server');
const prisma = require('../prisma');
const { createAuthCookie } = require('./helpers');

const VALID_CLASS_ID = '11111111-1111-4111-8111-111111111111';
const VALID_STUDENT_ID = '22222222-2222-4222-8222-222222222222';
const VALID_YEAR_ID = '33333333-3333-4333-8333-333333333333';
const VALID_SEM_ID = '44444444-4444-4444-8444-444444444444';

describe('Grade Submission Control & Recall API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.class.findUnique.mockResolvedValue({
      id: VALID_CLASS_ID,
      name: 'Grade 10',
      branchId: 'branch-1',
      teacherId: 'teacher-1',
      academicYearId: VALID_YEAR_ID,
    });
    prisma.teacher.findUnique.mockResolvedValue({
      id: 'teacher-1',
      userId: 'user-teacher-1',
      branchId: 'branch-1',
    });
    prisma.academicYear.findFirst.mockResolvedValue({
      id: VALID_YEAR_ID,
      year: '2026/2027',
      isActive: true,
      isLocked: false,
      branchId: 'branch-1',
    });
    prisma.academicYear.findUnique.mockResolvedValue({
      id: VALID_YEAR_ID,
      year: '2026/2027',
      isActive: true,
      isLocked: false,
      branchId: 'branch-1',
    });
    prisma.semester.findFirst.mockResolvedValue({
      id: VALID_SEM_ID,
      name: 'Semester 1',
      order: 1,
      isActive: true,
    });
    prisma.enrollment.findMany.mockResolvedValue([{ studentId: VALID_STUDENT_ID }]);
    prisma.student.findMany.mockResolvedValue([{
      id: VALID_STUDENT_ID,
      branchId: 'branch-1',
      classes: [{ id: VALID_CLASS_ID }],
      enrollments: [{
        id: 'enr-1',
        academicYearId: VALID_YEAR_ID,
        status: 'Enrolled',
        section: { id: 'sec-1', classId: VALID_CLASS_ID },
      }],
    }]);
    prisma.gradingStructure.findFirst.mockResolvedValue({
      components: [
        { name: 'Quiz', weight: 10 },
        { name: 'Assignment', weight: 20 },
        { name: 'Midterm', weight: 30 },
        { name: 'Final', weight: 40 },
      ],
      passMark: 50,
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('blocks teacher from publishing grades when gradeSubmissionOpen is false (closed)', async () => {
    const cookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      branchId: 'branch-1',
    });
    prisma.systemSetting.findUnique.mockResolvedValue({
      key: 'grading',
      value: { passMark: 50, gradeSubmissionOpen: false },
    });

    const res = await request(app)
      .post('/api/classroom/grades')
      .set('Cookie', [cookie])
      .send({
        classId: VALID_CLASS_ID,
        subject: 'Math',
        submitToHomeroom: true,
        gradesData: [{ student: VALID_STUDENT_ID, marks: { Quiz: 8, Assignment: 15, Midterm: 25, Final: 35 } }],
      });

    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('GRADE_SUBMISSION_CLOSED');
    expect(prisma.grade.create).not.toHaveBeenCalled();
  });

  it('allows teacher to save drafts even when gradeSubmissionOpen is false', async () => {
    const cookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      branchId: 'branch-1',
    });
    prisma.systemSetting.findUnique.mockResolvedValue({
      key: 'grading',
      value: { passMark: 50, gradeSubmissionOpen: false },
    });
    prisma.grade.findMany.mockResolvedValue([]);
    prisma.grade.create.mockResolvedValue({
      id: 'grade-1',
      studentId: VALID_STUDENT_ID,
      classId: VALID_CLASS_ID,
      subject: 'Math',
      teacherId: 'user-teacher-1',
      componentScores: { Quiz: 8, Assignment: 15, Midterm: 25, Final: 35 },
      total: 83,
      percentage: 83,
      submissionStatus: 'Draft',
    });

    const res = await request(app)
      .post('/api/classroom/grades')
      .set('Cookie', [cookie])
      .send({
        classId: VALID_CLASS_ID,
        subject: 'Math',
        gradesData: [{ student: VALID_STUDENT_ID, marks: { Quiz: 8, Assignment: 15, Midterm: 25, Final: 35 } }],
      });

    expect(res.statusCode).toBe(200);
    expect(prisma.grade.create).toHaveBeenCalledTimes(1);
  });

  it('allows teacher to recall SubmittedToHomeroom grades to Draft when submission is open, but blocks recalling ApprovedByHomeroom', async () => {
    const cookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      branchId: 'branch-1',
    });
    prisma.systemSetting.findUnique.mockResolvedValue({
      key: 'grading',
      value: { passMark: 50, gradeSubmissionOpen: true },
    });

    prisma.grade.findMany.mockResolvedValueOnce([
      { id: 'grade-1', submissionStatus: 'SubmittedToHomeroom' },
    ]);
    prisma.grade.updateMany.mockResolvedValueOnce({ count: 1 });

    const resOk = await request(app)
      .post('/api/classroom/grades/recall')
      .set('Cookie', [cookie])
      .send({ classId: VALID_CLASS_ID, subject: 'Math' });

    expect(resOk.statusCode).toBe(200);
    expect(resOk.body.recalledCount).toBe(1);
    expect(prisma.grade.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['grade-1'] } },
      data: {
        submissionStatus: 'Draft',
        submittedAt: null,
        submittedToId: null,
      },
    });

    // Already approved by Homeroom -> Teacher cannot recall (Option A)
    prisma.grade.findMany.mockResolvedValueOnce([
      { id: 'grade-2', submissionStatus: 'ApprovedByHomeroom' },
    ]);

    const resApproved = await request(app)
      .post('/api/classroom/grades/recall')
      .set('Cookie', [cookie])
      .send({ classId: VALID_CLASS_ID, subject: 'Math' });

    expect(resApproved.statusCode).toBe(409);
  });

  it('allows SuperAdmin to recall ApprovedByHomeroom grades back to Draft', async () => {
    const cookie = createAuthCookie({
      _id: 'user-superadmin',
      role: 'SuperAdmin',
    });
    prisma.grade.findMany.mockResolvedValueOnce([
      { id: 'grade-2', submissionStatus: 'ApprovedByHomeroom' },
    ]);
    prisma.grade.updateMany.mockResolvedValueOnce({ count: 1 });

    const res = await request(app)
      .post('/api/classroom/grades/recall')
      .set('Cookie', [cookie])
      .send({ classId: VALID_CLASS_ID, subject: 'Math' });

    expect(res.statusCode).toBe(200);
    expect(res.body.recalledCount).toBe(1);
    expect(prisma.grade.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['grade-2'] } },
      data: {
        submissionStatus: 'Draft',
        submittedAt: null,
        submittedToId: null,
        approvedAt: null,
        approvedById: null,
      },
    });
  });

  it('allows SuperAdmin to mass recall all subjects in a class when subject is omitted', async () => {
    const cookie = createAuthCookie({
      _id: 'user-superadmin',
      role: 'SuperAdmin',
    });
    prisma.grade.findMany.mockResolvedValueOnce([
      { id: 'grade-1', submissionStatus: 'SubmittedToHomeroom' },
      { id: 'grade-2', submissionStatus: 'ApprovedByHomeroom' },
    ]);
    prisma.grade.updateMany.mockResolvedValueOnce({ count: 2 });

    const res = await request(app)
      .post('/api/classroom/grades/recall')
      .set('Cookie', [cookie])
      .send({ classId: VALID_CLASS_ID });

    expect(res.statusCode).toBe(200);
    expect(res.body.recalledCount).toBe(2);
    expect(prisma.grade.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['grade-1', 'grade-2'] } },
      data: {
        submissionStatus: 'Draft',
        submittedAt: null,
        submittedToId: null,
        approvedAt: null,
        approvedById: null,
      },
    });
  });

  it('blocks homeroom teacher from submitting report cards when homeroomSubmissionOpen is false', async () => {
    const cookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      branchId: 'branch-1',
    });
    prisma.systemSetting.findUnique.mockResolvedValue({
      key: 'grading',
      value: { passMark: 50, gradeSubmissionOpen: true, homeroomSubmissionOpen: false },
    });

    const res = await request(app)
      .post('/api/report-cards/submit-to-admin')
      .set('Cookie', [cookie])
      .send({ reportCardIds: ['rc-1'] });

    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('HOMEROOM_SUBMISSION_CLOSED');
    expect(prisma.reportCard.updateMany).not.toHaveBeenCalled();
  });

  it('allows homeroom teacher to submit report cards when homeroomSubmissionOpen is true', async () => {
    const cookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      branchId: 'branch-1',
    });
    prisma.systemSetting.findUnique.mockResolvedValue({
      key: 'grading',
      value: { passMark: 50, gradeSubmissionOpen: true, homeroomSubmissionOpen: true },
    });
    prisma.reportCard.findMany
      .mockResolvedValueOnce([
        {
          id: 'rc-1',
          studentId: VALID_STUDENT_ID,
          academicYearId: VALID_YEAR_ID,
          semesterId: VALID_SEM_ID,
          student: { id: VALID_STUDENT_ID, branchId: 'branch-1' },
        },
      ])
      .mockResolvedValue([]);
    prisma.enrollment.findFirst.mockResolvedValue({
      studentId: VALID_STUDENT_ID,
      academicYearId: VALID_YEAR_ID,
      section: { id: 'sec-1', classId: VALID_CLASS_ID, homeroomTeacherId: 'teacher-1' },
    });
    prisma.grade.updateMany.mockResolvedValue({ count: 1 });
    prisma.reportCard.updateMany.mockResolvedValue({ count: 1 });

    const res = await request(app)
      .post('/api/report-cards/submit-to-admin')
      .set('Cookie', [cookie])
      .send({ reportCardIds: ['rc-1'] });

    expect(res.statusCode).toBe(200);
    expect(prisma.reportCard.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['rc-1'] } },
      data: { workflowStatus: 'BranchAdminReview' },
    });
  });

  it('denies non-SuperAdmin from recalling report cards from Branch Admin (403)', async () => {
    const adminCookie = createAuthCookie({
      _id: 'user-branch-admin',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: 'branch-1',
    });

    const res = await request(app)
      .post('/api/report-cards/recall-from-admin')
      .set('Cookie', [adminCookie])
      .send({ reportCardIds: ['rc-1'] });

    expect(res.statusCode).toBe(403);
    expect(prisma.reportCard.updateMany).not.toHaveBeenCalled();
  });

  it('allows SuperAdmin to recall BranchAdminReview report cards back to HomeroomReview', async () => {
    const superCookie = createAuthCookie({
      _id: 'user-superadmin',
      role: 'SuperAdmin',
    });
    prisma.reportCard.findMany.mockResolvedValueOnce([
      { id: 'rc-1', workflowStatus: 'BranchAdminReview', published: false },
      { id: 'rc-2', workflowStatus: 'AdminReview', published: false },
    ]);
    prisma.reportCard.updateMany.mockResolvedValueOnce({ count: 2 });

    const res = await request(app)
      .post('/api/report-cards/recall-from-admin')
      .set('Cookie', [superCookie])
      .send({ reportCardIds: ['rc-1', 'rc-2'], reason: 'Needs remark correction' });

    expect(res.statusCode).toBe(200);
    expect(res.body.recalledCount).toBe(2);
    expect(prisma.reportCard.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['rc-1', 'rc-2'] } },
      data: { workflowStatus: 'HomeroomReview', published: false },
    });
  });

  it('requires unpublishing first when SuperAdmin tries to recall Published report cards (409)', async () => {
    const superCookie = createAuthCookie({
      _id: 'user-superadmin',
      role: 'SuperAdmin',
    });
    prisma.reportCard.findMany.mockResolvedValueOnce([
      { id: 'rc-1', workflowStatus: 'Published', published: true },
    ]);

    const res = await request(app)
      .post('/api/report-cards/recall-from-admin')
      .set('Cookie', [superCookie])
      .send({ reportCardIds: ['rc-1'] });

    expect(res.statusCode).toBe(409);
    expect(prisma.reportCard.updateMany).not.toHaveBeenCalled();
  });
});
