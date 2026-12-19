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
  student: {
    findUnique: jest.fn(),
  },
  parent: {
    findUnique: jest.fn(),
  },
  teacher: {
    findUnique: jest.fn(),
  },
  class: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  teacherAssignment: {
    findFirst: jest.fn(),
  },
  enrollment: {
    findFirst: jest.fn(),
    count: jest.fn(),
  },
  classSubject: {
    findMany: jest.fn(),
  },
  subject: {
    findMany: jest.fn(),
  },
  semester: {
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
    count: jest.fn(),
    update: jest.fn(),
    create: jest.fn(),
  },
  auditLog: {
    create: jest.fn().mockResolvedValue({}),
  },
}));

const app = require('../server');
const prisma = require('../prisma');
const { createAuthCookie } = require('./helpers');

const YEAR_ID = '33333333-3333-4333-8333-333333333333';
const STUDENT_ID = '22222222-2222-4222-8222-222222222222';
const CLASS_ID = '11111111-1111-4111-8111-111111111111';
const BRANCH_ID = '55555555-5555-4555-8555-555555555551';

describe('Report Card Endpoint Authorization & Ownership', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    const activeYear = { id: YEAR_ID, year: '2026/2027', isActive: true, branchId: null };
    prisma.academicYear.findFirst.mockResolvedValue(activeYear);
    prisma.academicYear.findUnique.mockResolvedValue(activeYear);

    prisma.student.findUnique.mockResolvedValue({
      id: STUDENT_ID,
      userId: 'user-student-owner',
      studentId: 'STU/0001/19',
      grade: 'Grade 12',
      branchId: BRANCH_ID,
      user: { id: 'user-student-owner', name: 'Student One', email: 's1@school.test' },
      classes: [{ id: CLASS_ID, name: 'Grade 12', stream: 'Natural', grade: 'Grade 12' }],
      enrollments: [
        {
          id: 'enr-1',
          grade: 'Grade 12',
          sectionId: 'sec-1',
          section: {
            id: 'sec-1',
            name: 'A',
            classId: CLASS_ID,
            homeroomTeacherId: 'teacher-homeroom-1',
            class: { id: CLASS_ID, name: 'Grade 12', stream: 'Natural', grade: 'Grade 12' },
          },
        },
      ],
    });

    prisma.classSubject.findMany.mockResolvedValue([]);
    prisma.subject.findMany.mockResolvedValue([]);
    prisma.semester.findMany.mockResolvedValue([
      { id: 'sem-1', name: 'Semester 1', order: 1 },
      { id: 'sem-2', name: 'Semester 2', order: 2 },
    ]);
    prisma.grade.findMany.mockResolvedValue([]);
    prisma.attendanceRecord.findMany.mockResolvedValue([]);
    prisma.enrollment.findFirst.mockResolvedValue({
      studentId: STUDENT_ID,
      academicYearId: YEAR_ID,
      grade: 'Grade 12',
      sectionId: 'sec-1',
      section: { id: 'sec-1', classId: CLASS_ID, homeroomTeacherId: 'teacher-homeroom-1' },
    });
    prisma.enrollment.count.mockResolvedValue(30);
    prisma.reportCard.count.mockResolvedValue(1);
    prisma.reportCard.findFirst.mockResolvedValue({
      id: 'rc-1',
      studentId: STUDENT_ID,
      academicYearId: YEAR_ID,
      published: true,
      workflowStatus: 'Published',
      academicYear: activeYear,
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('GET /api/report-cards/full/:studentId/:academicYearId', () => {
    it('blocks Cashier role with 403', async () => {
      const cashierCookie = createAuthCookie({ _id: 'cashier-1', role: 'Cashier', branchId: BRANCH_ID });
      const res = await request(app)
        .get(`/api/report-cards/full/${STUDENT_ID}/${YEAR_ID}`)
        .set('Cookie', [cashierCookie]);

      expect(res.statusCode).toBe(403);
    });

    it('blocks a Student from viewing another student published report card', async () => {
      const otherStudentCookie = createAuthCookie({ _id: 'user-student-other', role: 'Student' });
      const res = await request(app)
        .get(`/api/report-cards/full/${STUDENT_ID}/${YEAR_ID}`)
        .set('Cookie', [otherStudentCookie]);

      expect(res.statusCode).toBe(403);
    });

    it('allows a Student to view their own published report card, but blocks if unpublished', async () => {
      const ownerCookie = createAuthCookie({ _id: 'user-student-owner', role: 'Student' });

      const resOk = await request(app)
        .get(`/api/report-cards/full/${STUDENT_ID}/${YEAR_ID}`)
        .set('Cookie', [ownerCookie]);
      expect(resOk.statusCode).toBe(200);

      prisma.reportCard.findFirst.mockResolvedValueOnce({
        id: 'rc-1',
        studentId: STUDENT_ID,
        academicYearId: YEAR_ID,
        published: false,
        workflowStatus: 'BranchAdminReview',
      });
      const resUnpub = await request(app)
        .get(`/api/report-cards/full/${STUDENT_ID}/${YEAR_ID}`)
        .set('Cookie', [ownerCookie]);
      expect(resUnpub.statusCode).toBe(403);
    });

    it('blocks a Parent from viewing an unrelated student published report card, and allows for their linked child', async () => {
      const parentCookie = createAuthCookie({ _id: 'user-parent-1', role: 'Parent' });

      prisma.parent.findUnique.mockResolvedValueOnce({ id: 'parent-1', children: [] });
      const resUnrelated = await request(app)
        .get(`/api/report-cards/full/${STUDENT_ID}/${YEAR_ID}`)
        .set('Cookie', [parentCookie]);
      expect(resUnrelated.statusCode).toBe(403);

      prisma.parent.findUnique.mockResolvedValueOnce({ id: 'parent-1', children: [{ id: STUDENT_ID }] });
      const resChild = await request(app)
        .get(`/api/report-cards/full/${STUDENT_ID}/${YEAR_ID}`)
        .set('Cookie', [parentCookie]);
      expect(resChild.statusCode).toBe(200);
    });

    it('blocks an unassigned Teacher from viewing the student dynamic report card', async () => {
      const teacherCookie = createAuthCookie({ _id: 'user-teacher-other', role: 'Teacher' });
      prisma.teacher.findUnique.mockResolvedValue({ id: 'teacher-other', userId: 'user-teacher-other' });
      prisma.class.findFirst.mockResolvedValue(null);
      prisma.teacherAssignment.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .get(`/api/report-cards/full/${STUDENT_ID}/${YEAR_ID}`)
        .set('Cookie', [teacherCookie]);
      expect(res.statusCode).toBe(403);
    });
  });

  describe('PUT /api/report-cards/full/:studentId/:academicYearId', () => {
    it('blocks a homeroom Teacher from setting published or workflowStatus, while allowing comments', async () => {
      const homeroomCookie = createAuthCookie({ _id: 'user-teacher-hr', role: 'Teacher', branchId: BRANCH_ID });
      prisma.teacher.findUnique.mockResolvedValue({ id: 'teacher-homeroom-1', userId: 'user-teacher-hr' });
      prisma.reportCard.update.mockResolvedValue({ id: 'rc-1', overallComment: 'Well done' });

      const resPublishAttempt = await request(app)
        .put(`/api/report-cards/full/${STUDENT_ID}/${YEAR_ID}`)
        .set('Cookie', [homeroomCookie])
        .send({ overallComment: 'Well done', published: true, workflowStatus: 'Published' });

      expect(resPublishAttempt.statusCode).toBe(403);
      expect(prisma.reportCard.update).not.toHaveBeenCalled();

      const resComment = await request(app)
        .put(`/api/report-cards/full/${STUDENT_ID}/${YEAR_ID}`)
        .set('Cookie', [homeroomCookie])
        .send({ overallComment: 'Well done', conductGrade: 'Excellent' });

      expect(resComment.statusCode).toBe(200);
      expect(prisma.reportCard.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('PATCH /api/report-cards/:id/homeroom-review', () => {
    it('blocks a non-homeroom Teacher from updating homeroom review, and allows the homeroom Teacher', async () => {
      prisma.reportCard.findUnique.mockResolvedValue({
        id: 'rc-1',
        studentId: STUDENT_ID,
        academicYearId: YEAR_ID,
        student: { id: STUDENT_ID, branchId: BRANCH_ID },
      });
      prisma.class.findUnique.mockResolvedValue({ id: CLASS_ID, teacherId: 'teacher-homeroom-1' });
      prisma.teacherAssignment.findFirst.mockResolvedValue(null);
      prisma.reportCard.update.mockResolvedValue({ id: 'rc-1', conductGrade: 'Good' });

      const otherTeacherCookie = createAuthCookie({ _id: 'user-teacher-other', role: 'Teacher', branchId: BRANCH_ID });
      prisma.teacher.findUnique.mockResolvedValueOnce({ id: 'teacher-other', userId: 'user-teacher-other' });

      const resForbidden = await request(app)
        .patch('/api/report-cards/rc-1/homeroom-review')
        .set('Cookie', [otherTeacherCookie])
        .send({ conductGrade: 'Good' });
      expect(resForbidden.statusCode).toBe(403);
      expect(prisma.reportCard.update).not.toHaveBeenCalled();

      const hrCookie = createAuthCookie({ _id: 'user-teacher-hr', role: 'Teacher', branchId: BRANCH_ID });
      prisma.teacher.findUnique.mockResolvedValueOnce({ id: 'teacher-homeroom-1', userId: 'user-teacher-hr' });

      const resOk = await request(app)
        .patch('/api/report-cards/rc-1/homeroom-review')
        .set('Cookie', [hrCookie])
        .send({ conductGrade: 'Good' });
      expect(resOk.statusCode).toBe(200);
      expect(prisma.reportCard.update).toHaveBeenCalledTimes(1);
    });
  });
});
