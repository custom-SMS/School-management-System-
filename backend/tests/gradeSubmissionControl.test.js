const request = require('supertest');

jest.mock('../prisma', () => ({
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  $queryRawUnsafe: jest.fn(),
  $executeRawUnsafe: jest.fn(),
  systemSetting: {
    findUnique: jest.fn(),
  },
  class: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  classSubject: {
    findMany: jest.fn(),
  },
  subject: {
    findMany: jest.fn(),
  },
  timetable: {
    findMany: jest.fn(),
  },
  section: {
    findMany: jest.fn(),
  },
  attendance: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
  },
  attendanceRecord: {
    groupBy: jest.fn(),
  },
  teacher: {
    findUnique: jest.fn(),
  },
  teacherAssignment: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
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
    count: jest.fn(),
  },
  student: {
    findMany: jest.fn(),
  },
  gradingStructure: {
    findFirst: jest.fn(),
  },
  grade: {
    findMany: jest.fn(),
    aggregate: jest.fn(),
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

  it('returns both SubmittedToHomeroom and ApprovedByHomeroom grades on /classroom/grades/submitted/:classId and scopes by sectionId', async () => {
    const teacherCookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      branchId: 'branch-1',
    });
    prisma.class.findUnique.mockResolvedValueOnce({ teacherId: null });
    prisma.teacherAssignment.findMany.mockResolvedValueOnce([]);
    prisma.section.findMany.mockResolvedValueOnce([{ id: 'sec-a' }]);
    prisma.$queryRawUnsafe.mockResolvedValueOnce([
      {
        id: 'g-1',
        subject: 'Math',
        quiz: 8,
        assignment: 16,
        midterm: 25,
        final: 35,
        total: 84,
        percentage: 84,
        submissionStatus: 'ApprovedByHomeroom',
        submittedAt: '2026-12-19T10:00:00.000Z',
        submittedToId: 'teacher-1',
        classId: VALID_CLASS_ID,
        studentId: VALID_STUDENT_ID,
        componentScores: { Quiz: 8, Assignment: 16, Midterm: 25, Final: 35 },
        student_id: VALID_STUDENT_ID,
        student_number: 'STU/0001/19',
        student_name: 'Salmaan Student',
        student_email: 'salmaan@school.test',
      },
    ]);

    const res = await request(app)
      .get(`/api/classroom/grades/submitted/${VALID_CLASS_ID}?semesterId=${VALID_SEM_ID}&sectionId=sec-a`)
      .set('Cookie', [teacherCookie]);

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].submissionStatus).toBe('ApprovedByHomeroom');
    expect(prisma.$queryRawUnsafe).toHaveBeenCalled();
    const [sql, ...sqlParams] = prisma.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain("IN ('SubmittedToHomeroom', 'ApprovedByHomeroom')");
    expect(sqlParams).toEqual([VALID_CLASS_ID, 'teacher-1', VALID_SEM_ID, 'sec-a']);
  });

  it('resolves branch-aware active year and returns class sections on GET /api/assignments/me even when section year falls back', async () => {
    const teacherCookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      branchId: 'branch-1',
    });
    prisma.academicYear.findFirst.mockResolvedValueOnce({
      id: 'branch-year-1',
      year: '2026/2027',
      isActive: true,
      branchId: 'branch-1',
    });
    prisma.teacherAssignment.findMany.mockResolvedValueOnce([
      {
        id: 'assign-1',
        teacherId: 'teacher-1',
        classId: VALID_CLASS_ID,
        sectionId: null,
        academicYearId: 'branch-year-1',
        subject: { id: 'subj-1', name: 'Herrega' },
        class: {
          id: VALID_CLASS_ID,
          name: 'Grade 3',
          academicYearId: 'branch-year-1',
          students: [],
          sections: [
            {
              id: 'sec-a',
              name: 'A',
              academicYearId: 'legacy-year-0',
              enrollments: [
                {
                  academicYearId: 'branch-year-1',
                  student: {
                    id: VALID_STUDENT_ID,
                    studentId: 'STU/0001/19',
                    user: { id: 'u-1', name: 'Student One', email: 's1@school.test' },
                    guardians: [],
                  },
                },
              ],
            },
          ],
        },
      },
    ]);

    const res = await request(app)
      .get('/api/assignments/me')
      .set('Cookie', [teacherCookie]);

    expect(res.statusCode).toBe(200);
    expect(prisma.academicYear.findFirst).toHaveBeenCalledWith({
      where: { isActive: true, branchId: 'branch-1' },
    });
    expect(res.body).toHaveLength(1);
    expect(res.body[0].class.sections).toEqual([
      { _id: 'sec-a', id: 'sec-a', name: 'A' },
    ]);
    expect(res.body[0].class.students).toHaveLength(1);
    expect(res.body[0].class.students[0].sectionName).toBe('A');
  });

  it('includes ClassSubject links on GET /api/assignments/me when no TeacherAssignment row exists', async () => {
    const teacherCookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      branchId: 'branch-1',
    });
    prisma.academicYear.findFirst.mockResolvedValueOnce({
      id: VALID_YEAR_ID,
      year: '2026/2027',
      isActive: true,
      branchId: 'branch-1',
    });
    prisma.teacherAssignment.findMany.mockResolvedValueOnce([]);
    prisma.classSubject.findMany.mockResolvedValueOnce([
      {
        teacherId: 'teacher-1',
        classId: VALID_CLASS_ID,
        subjectId: 'subj-chem',
        subject: { id: 'subj-chem', name: 'Chemistry' },
        class: {
          id: VALID_CLASS_ID,
          name: 'Grade 10',
          academicYearId: VALID_YEAR_ID,
          students: [],
          sections: [
            {
              id: 'sec-a',
              name: 'A',
              academicYearId: VALID_YEAR_ID,
              enrollments: [],
            },
          ],
        },
      },
    ]);

    const res = await request(app)
      .get('/api/assignments/me')
      .set('Cookie', [teacherCookie]);

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].class.subject).toBe('Chemistry');
    expect(res.body[0].class.sections).toEqual([{ _id: 'sec-a', id: 'sec-a', name: 'A' }]);
  });

  it('returns all registered courses on GET /api/classroom/grades/class-summary/:classId for SuperAdmin and BranchAdmin even before grades exist', async () => {
    const branchAdminCookie = createAuthCookie({
      _id: 'user-branch-admin',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: 'branch-1',
    });
    prisma.class.findUnique
      .mockResolvedValueOnce({
        id: VALID_CLASS_ID,
        name: 'Grade 3',
        grade: 'Grade 3',
        branchId: 'branch-1',
        academicYearId: VALID_YEAR_ID,
      })
      .mockResolvedValueOnce({
        students: [],
        sections: [
          {
            id: 'sec-a',
            name: 'A',
            enrollments: [
              {
                student: {
                  id: VALID_STUDENT_ID,
                  studentId: 'STU/0001/19',
                  user: { id: 'u-1', name: 'Salmaan Student' },
                },
              },
            ],
          },
        ],
      });
    prisma.grade.findMany.mockResolvedValueOnce([
      {
        id: 'grade-herrega',
        studentId: VALID_STUDENT_ID,
        classId: VALID_CLASS_ID,
        subject: 'Herrega',
        teacherId: 'user-teacher-1',
        quiz: 0,
        assignment: null,
        test: null,
        midterm: null,
        final: null,
        componentScores: { Quiz: 0, Final: null },
        maxTotal: 100,
        total: 0,
        percentage: 0,
        submissionStatus: 'Draft',
        createdAt: new Date('2026-12-19T10:00:00.000Z'),
        updatedAt: new Date('2026-12-19T10:00:00.000Z'),
      },
      {
        id: 'grade-empty-draft',
        studentId: VALID_STUDENT_ID,
        classId: VALID_CLASS_ID,
        subject: 'Amharic',
        teacherId: 'user-teacher-1',
        quiz: null,
        assignment: null,
        test: null,
        midterm: null,
        final: null,
        componentScores: { Quiz: null, Final: null },
        maxTotal: 100,
        total: 0,
        percentage: 0,
        submissionStatus: 'Draft',
        createdAt: new Date('2026-12-19T10:00:00.000Z'),
        updatedAt: new Date('2026-12-19T10:00:00.000Z'),
      },
    ]);
    prisma.classSubject.findMany.mockResolvedValueOnce([
      { subject: { id: 's-1', name: 'Herrega' } },
      { subject: { id: 's-2', name: 'English' } },
    ]);
    prisma.subject.findMany.mockResolvedValueOnce([
      { id: 's-3', name: 'Gadaa', gradesOffered: ['Grade 3'] },
      { id: 's-4', name: 'Physics', gradesOffered: ['Grade 10'] },
    ]);
    prisma.timetable.findMany.mockResolvedValueOnce([
      { subject: { id: 's-5', name: 'Amharic' } },
    ]);

    const res = await request(app)
      .get(`/api/classroom/grades/class-summary/${VALID_CLASS_ID}?semesterId=${VALID_SEM_ID}`)
      .set('Cookie', [branchAdminCookie]);

    expect(res.statusCode).toBe(200);
    expect(res.body.subjects).toEqual(['Amharic', 'English', 'Gadaa', 'Herrega']);
    const herrega = res.body.grades.find((g) => g.subject === 'Herrega');
    const amharic = res.body.grades.find((g) => g.subject === 'Amharic');
    expect(herrega.isGraded).toBe(true);
    expect(herrega.percentage).toBe(0);
    expect(amharic.isGraded).toBe(false);
    expect(amharic.percentage).toBeNull();
  });

  it('allows section homeroom teacher to approve SubmittedToHomeroom grades on POST /api/classroom/grades/approve', async () => {
    const teacherCookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      branchId: 'branch-1',
    });
    prisma.$queryRawUnsafe.mockResolvedValueOnce([{ id: 'g-1' }]);
    prisma.$executeRawUnsafe.mockResolvedValueOnce(1);
    prisma.grade.findMany.mockResolvedValueOnce([]);

    const res = await request(app)
      .post('/api/classroom/grades/approve')
      .set('Cookie', [teacherCookie])
      .send({ gradeIds: ['g-1'] });

    expect(res.statusCode).toBe(200);
    expect(prisma.$queryRawUnsafe).toHaveBeenCalled();
    const [sql, ...params] = prisma.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain('homeroomTeacherId');
    expect(params).toEqual(['g-1', 'teacher-1', 'SubmittedToHomeroom']);
    expect(prisma.$executeRawUnsafe).toHaveBeenCalled();
  });

  it('returns actual assigned subject names instead of General on GET /api/stats/teacher/me', async () => {
    const teacherCookie = createAuthCookie({
      _id: 'user-teacher-1',
      role: 'Teacher',
      branchId: 'branch-1',
    });
    prisma.teacher.findUnique.mockResolvedValueOnce({
      id: 'teacher-1',
      teacherId: 'TCH/001',
      subject: 'Chemistry',
      user: { id: 'user-teacher-1', name: 'Teacher One', email: 't1@school.test', role: 'Teacher' },
    });
    prisma.class.findMany.mockResolvedValueOnce([]);
    prisma.teacherAssignment.findMany
      .mockResolvedValueOnce([
        {
          id: 'ta-1',
          classId: VALID_CLASS_ID,
          sectionId: null,
          subjectId: 'subj-1',
          assignmentType: 'SubjectTeacher',
          subject: { id: 'subj-1', name: 'Herrega' },
          class: {
            id: VALID_CLASS_ID,
            name: 'Grade 3',
            subject: 'General',
            stream: null,
            sections: [],
          },
        },
      ])
      .mockResolvedValueOnce([]);
    prisma.section.findMany.mockResolvedValueOnce([]);
    prisma.classSubject.findMany
      .mockResolvedValueOnce([
        {
          subject: { id: 'subj-2', name: 'Physics' },
          class: {
            id: VALID_CLASS_ID,
            name: 'Grade 3',
            subject: 'General',
            stream: null,
            sections: [],
          },
        },
      ])
      .mockResolvedValueOnce([]);
    prisma.attendanceRecord.groupBy.mockResolvedValueOnce([]);
    prisma.grade.aggregate.mockResolvedValueOnce({ _avg: { percentage: null }, _count: 0 });
    prisma.attendance.findFirst.mockResolvedValueOnce(null);
    prisma.attendance.count.mockResolvedValueOnce(0);
    prisma.grade.findMany.mockResolvedValueOnce([]);
    prisma.attendance.findMany.mockResolvedValueOnce([]);

    const res = await request(app)
      .get('/api/stats/teacher/me')
      .set('Cookie', [teacherCookie]);

    expect(res.statusCode).toBe(200);
    expect(res.body.classSummaries).toHaveLength(1);
    expect(res.body.classSummaries[0].subject).toBe('Physics, Herrega');
  });
});
