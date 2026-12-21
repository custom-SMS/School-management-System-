const request = require('supertest');

jest.mock('../prisma', () => ({
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  academicYear: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  teacher: {
    findFirst: jest.fn(),
    count: jest.fn(),
  },
  class: {
    findUnique: jest.fn(),
  },
  studyMaterial: {
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
  },
  student: {
    findMany: jest.fn(),
  },
  attendance: {
    findMany: jest.fn(),
  },
  section: {
    findMany: jest.fn(),
  },
  enrollment: {
    findMany: jest.fn(),
  },
}));

const app = require('../server');
const prisma = require('../prisma');
const { createAuthCookie } = require('./helpers');

describe('Material Branch Isolation & Attendance Report', () => {
  const activeYear = { id: 'year-1', year: '2026/2027', isActive: true };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.academicYear.findFirst.mockResolvedValue(activeYear);
    prisma.academicYear.findUnique.mockResolvedValue(activeYear);
    prisma.studyMaterial.findMany.mockResolvedValue([]);
    prisma.studyMaterial.count.mockResolvedValue(0);
    prisma.attendance.findMany.mockResolvedValue([]);
    prisma.section.findMany.mockResolvedValue([]);
    prisma.enrollment.findMany.mockResolvedValue([]);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('locks BranchAdmin material oversight to their assigned branch even if another branchId is queried', async () => {
    const branchAdminCookie = createAuthCookie({
      _id: 'branch-admin-1',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: 'branch-1',
    });

    const res = await request(app)
      .get('/api/coursework/admin/all-materials?branchId=branch-2')
      .set('Cookie', [branchAdminCookie]);

    expect(res.statusCode).toBe(200);
    expect(prisma.studyMaterial.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ branchId: 'branch-1' }),
      })
    );
  });

  it('allows SuperAdmin to filter materials by branchId query param', async () => {
    const superCookie = createAuthCookie({ _id: 'super-1', role: 'SuperAdmin' });

    const res = await request(app)
      .get('/api/coursework/admin/all-materials?branchId=branch-2')
      .set('Cookie', [superCookie]);

    expect(res.statusCode).toBe(200);
    expect(prisma.studyMaterial.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ branchId: 'branch-2' }),
      })
    );
  });

  it('resolves material branchId from selected class when creating material', async () => {
    const teacherCookie = createAuthCookie({
      _id: 'teacher-user-1',
      role: 'Teacher',
      branchId: null,
    });
    prisma.teacher.findFirst.mockResolvedValue({
      id: 'teacher-1',
      branchId: null,
      subject: 'Math',
      user: { name: 'Teacher One' },
    });
    prisma.class.findUnique.mockResolvedValue({ branchId: 'branch-2' });
    prisma.studyMaterial.create.mockResolvedValue({
      id: 'mat-1',
      title: 'Algebra Notes',
      subject: 'Math',
      branchId: 'branch-2',
    });
    prisma.student.findMany.mockResolvedValue([]);

    const res = await request(app)
      .post('/api/coursework/materials')
      .set('Cookie', [teacherCookie])
      .send({
        title: 'Algebra Notes',
        subject: 'Math',
        grade: 'Grade 9',
        fileUrl: 'https://example.com/notes.pdf',
        fileName: 'notes.pdf',
        classId: 'class-2',
      });

    expect(res.statusCode).toBe(201);
    expect(prisma.studyMaterial.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ branchId: 'branch-2' }),
      })
    );
  });

  it('attendance report includes nullable academicYearId records via class year and computes rates', async () => {
    const branchAdminCookie = createAuthCookie({
      _id: 'branch-admin-1',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: 'branch-1',
    });

    prisma.attendance.findMany.mockResolvedValue([
      {
        id: 'att-1',
        classId: 'class-1',
        class: { id: 'class-1', name: 'Grade 9A', subject: 'Math', branch: { id: 'branch-1', name: 'Main' } },
        records: [
          { status: 'Present' },
          { status: 'Present' },
          { status: 'Late' },
          { status: 'Absent' },
        ],
      },
    ]);

    const res = await request(app)
      .get('/api/reports/attendance')
      .set('Cookie', [branchAdminCookie]);

    expect(res.statusCode).toBe(200);
    expect(prisma.attendance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          class: { branchId: 'branch-1' },
          OR: expect.arrayContaining([
            { academicYearId: 'year-1' },
            {
              academicYearId: null,
              class: { academicYearId: 'year-1', branchId: 'branch-1' },
            },
          ]),
        }),
      })
    );
    expect(res.body.summary).toEqual({
      totalSessions: 1,
      totalRecords: 4,
      present: 2,
      absent: 1,
      late: 1,
      attendanceRate: 75,
      absenteeismRate: 25,
      tardinessRate: 25,
    });
    expect(res.body.byClass).toHaveLength(1);
    expect(res.body.byClass[0].classId).toBe('class-1');
    expect(res.body.byClass[0].attendanceRate).toBe(75);
  });

  it('returns detailed class attendance sessions and blocks cross-branch BranchAdmin access', async () => {
    const branchAdminCookie = createAuthCookie({
      _id: 'branch-admin-1',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: 'branch-1',
    });

    prisma.class.findUnique.mockResolvedValueOnce({
      id: 'class-2',
      name: 'Grade 10',
      subject: 'Physics',
      grade: 'Grade 10',
      stream: '',
      branchId: 'branch-2',
      academicYearId: 'year-1',
      branch: { id: 'branch-2', name: 'East Campus' },
    });

    const forbiddenRes = await request(app)
      .get('/api/reports/attendance/class-2')
      .set('Cookie', [branchAdminCookie]);

    expect(forbiddenRes.statusCode).toBe(403);

    prisma.class.findUnique.mockResolvedValueOnce({
      id: 'class-1',
      name: 'Grade 9',
      subject: 'General',
      grade: 'Grade 9',
      stream: '',
      branchId: 'branch-1',
      academicYearId: 'year-1',
      branch: { id: 'branch-1', name: 'Main Campus' },
    });
    prisma.attendance.findMany.mockResolvedValueOnce([
      {
        id: 'att-1',
        date: '2026-12-14T08:00:00.000Z',
        locked: false,
        unlocked: false,
        recordedBy: { id: 'u1', name: 'Teacher A', role: 'Teacher' },
        records: [
          {
            id: 'r1',
            studentId: 's1',
            status: 'Present',
            student: { id: 's1', studentId: 'STU-001', grade: 'Grade 9', user: { name: 'Abebe' } },
          },
          {
            id: 'r2',
            studentId: 's2',
            status: 'Absent',
            student: { id: 's2', studentId: 'STU-002', grade: 'Grade 9', user: { name: 'Bekele' } },
          },
        ],
      },
    ]);

    prisma.section.findMany.mockResolvedValueOnce([
      { id: 'sec-a', name: 'Section A' },
      { id: 'sec-b', name: 'Section B' },
    ]);
    prisma.enrollment.findMany.mockResolvedValueOnce([
      { studentId: 's1', sectionId: 'sec-a', section: { id: 'sec-a', name: 'Section A' } },
      { studentId: 's2', sectionId: 'sec-b', section: { id: 'sec-b', name: 'Section B' } },
    ]);

    const okRes = await request(app)
      .get('/api/reports/attendance/class-1')
      .set('Cookie', [branchAdminCookie]);

    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.class.name).toBe('Grade 9');
    expect(okRes.body.hasSections).toBe(true);
    expect(okRes.body.sections).toHaveLength(2);
    expect(okRes.body.summary).toMatchObject({
      totalSessions: 1,
      totalRecords: 2,
      present: 1,
      absent: 1,
      late: 0,
      attendanceRate: 50,
    });
    expect(okRes.body.sessions[0].records[0]).toMatchObject({
      studentCode: 'STU-001',
      studentName: 'Abebe',
      sectionName: 'Section A',
      status: 'Present',
    });
    expect(okRes.body.sessions[0].records[1]).toMatchObject({
      studentCode: 'STU-002',
      studentName: 'Bekele',
      sectionName: 'Section B',
      status: 'Absent',
    });
  });

  it('filters class attendance details by month when month query param is provided', async () => {
    const branchAdminCookie = createAuthCookie({
      _id: 'branch-admin-1',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: 'branch-1',
    });

    prisma.class.findUnique.mockResolvedValueOnce({
      id: 'class-1',
      name: 'Grade 9',
      subject: 'General',
      grade: 'Grade 9',
      stream: '',
      branchId: 'branch-1',
      academicYearId: 'year-1',
      branch: { id: 'branch-1', name: 'Main Campus' },
    });

    prisma.attendance.findMany
      .mockResolvedValueOnce([
        { date: '2026-12-14T08:00:00.000Z' },
        { date: '2026-12-03T08:00:00.000Z' },
        { date: '2026-11-20T08:00:00.000Z' },
      ])
      .mockResolvedValueOnce([
        {
          id: 'att-nov',
          date: '2026-11-20T08:00:00.000Z',
          locked: false,
          unlocked: false,
          recordedBy: { id: 'u1', name: 'Teacher A', role: 'Teacher' },
          records: [
            {
              id: 'r-nov',
              studentId: 's1',
              status: 'Present',
              student: { id: 's1', studentId: 'STU-001', grade: 'Grade 9', user: { name: 'Abebe' } },
            },
          ],
        },
      ]);

    prisma.section.findMany.mockResolvedValueOnce([]);
    prisma.enrollment.findMany.mockResolvedValueOnce([]);

    const res = await request(app)
      .get('/api/reports/attendance/class-1?month=2026-11')
      .set('Cookie', [branchAdminCookie]);

    expect(res.statusCode).toBe(200);
    expect(res.body.selectedMonth).toBe('2026-11');
    expect(res.body.availableMonths).toEqual(['2026-12', '2026-11']);
    expect(res.body.sessions).toHaveLength(1);
    expect(res.body.sessions[0].id).toBe('att-nov');
    expect(prisma.attendance.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          classId: 'class-1',
          date: {
            gte: new Date('2026-11-01T00:00:00.000Z'),
            lt: new Date('2026-12-01T00:00:00.000Z'),
          },
        }),
      })
    );
  });
});
