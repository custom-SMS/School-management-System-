const request = require('supertest');

jest.mock('../prisma', () => ({
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  academicYear: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  teacher: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  subject: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  section: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
  },
  class: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  teacherAssignment: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    deleteMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  classSubject: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
}));

const app = require('../server');
const prisma = require('../prisma');
const { createAuthCookie } = require('./helpers');

describe('SubjectTeacher vs HomeRoomTeacher Override', () => {
  const activeYear = { id: 'year-1', year: '2026/2027', isActive: true, branchId: null };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.academicYear.findFirst.mockResolvedValue(activeYear);
    prisma.academicYear.findUnique.mockResolvedValue(activeYear);
    prisma.section.findUnique.mockResolvedValue({
      id: 'sec-1',
      classId: 'class-1',
      homeroomTeacherId: 'homeroom-t1',
      homeroomTeacher: { user: { name: 'Abulkadir Hussein Kedir' } },
      class: { id: 'class-1', name: 'Grade 1', branchId: 'branch-1' },
    });
    prisma.subject.findUnique.mockResolvedValue({
      id: 'subj-1',
      name: 'A Oromoo',
      branchId: 'branch-1',
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('returns overrideType SubjectTeacher (not Homeroom) when replacing a subject teacher', async () => {
    const cookie = createAuthCookie({
      _id: 'admin-1',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: 'branch-1',
    });

    prisma.teacher.findUnique
      .mockResolvedValueOnce({ id: 't-new', branchId: 'branch-1', user: { name: 'Teacher Math Main Campus' } })
      .mockResolvedValueOnce({ id: 't-new', branchId: 'branch-1', user: { name: 'Teacher Math Main Campus' } });

    prisma.teacherAssignment.findFirst.mockResolvedValueOnce({
      id: 'assign-old',
      teacherId: 't-old',
      teacher: { user: { name: 'Old Subject Teacher' } },
      subject: { name: 'A Oromoo' },
    });

    const res = await request(app)
      .post('/api/assignments')
      .set('Cookie', [cookie])
      .send({
        teacherId: 't-new',
        subjectId: 'subj-1',
        sectionId: 'sec-1',
        assignmentType: 'SubjectTeacher',
      });

    expect(res.statusCode).toBe(409);
    expect(res.body.requiresConfirmation).toBe(true);
    expect(res.body.overrideType).toBe('SubjectTeacher');
    expect(res.body.subjectName).toBe('A Oromoo');
    expect(res.body.previousTeacher).toBe('Old Subject Teacher');
  });

  it('confirming SubjectTeacher override does not modify homeroomTeacherId or class.teacherId', async () => {
    const cookie = createAuthCookie({
      _id: 'admin-1',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: 'branch-1',
    });

    prisma.teacher.findUnique.mockResolvedValueOnce({
      id: 't-new',
      branchId: 'branch-1',
      user: { name: 'Teacher Math Main Campus' },
    });
    prisma.teacherAssignment.deleteMany.mockResolvedValue({ count: 1 });
    prisma.teacherAssignment.findFirst.mockResolvedValue(null);
    prisma.teacherAssignment.create.mockResolvedValue({
      id: 'assign-new',
      teacherId: 't-new',
      classId: 'class-1',
      subjectId: 'subj-1',
      assignedById: 'admin-1',
    });
    prisma.classSubject.findFirst.mockResolvedValue(null);
    prisma.classSubject.create.mockResolvedValue({ id: 'cs-1' });

    const res = await request(app)
      .post('/api/assignments')
      .set('Cookie', [cookie])
      .send({
        teacherId: 't-new',
        subjectId: 'subj-1',
        sectionId: 'sec-1',
        assignmentType: 'SubjectTeacher',
        confirmOverride: true,
      });

    expect(res.statusCode).toBe(201);
    expect(prisma.teacherAssignment.deleteMany).toHaveBeenCalledWith({
      where: {
        classId: 'class-1',
        sectionId: 'sec-1',
        subjectId: 'subj-1',
        assignmentType: 'SubjectTeacher',
        academicYearId: 'year-1',
        teacherId: { not: 't-new' },
      },
    });
    expect(prisma.section.update).not.toHaveBeenCalled();
    expect(prisma.class.update).not.toHaveBeenCalled();
  });

  it('filters teachers and subjects by BranchAdmin branchId in GET /api/assignments/options', async () => {
    const cookie = createAuthCookie({
      _id: 'admin-1',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: 'branch-1',
    });

    prisma.teacher.findMany.mockResolvedValue([]);
    prisma.class.findMany.mockResolvedValue([]);
    prisma.subject.findMany.mockResolvedValue([]);
    prisma.section.findMany.mockResolvedValue([]);
    prisma.teacherAssignment.findMany.mockResolvedValue([]);
    prisma.classSubject.findMany.mockResolvedValue([]);

    const res = await request(app)
      .get('/api/assignments/options')
      .set('Cookie', [cookie])
      .set('x-no-cache', '1');

    expect(res.statusCode).toBe(200);
    expect(prisma.teacher.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { branchId: 'branch-1' },
      })
    );
    expect(prisma.subject.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { branchId: 'branch-1' },
      })
    );
  });

  it('allows assigning a different SubjectTeacher to Section B when Section A already has a teacher for the same subject', async () => {
    const cookie = createAuthCookie({
      _id: 'admin-1',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: 'branch-1',
    });

    prisma.section.findUnique.mockResolvedValueOnce({
      id: 'sec-2',
      name: 'B',
      classId: 'class-1',
      homeroomTeacherId: null,
      class: { id: 'class-1', name: 'Grade 1', branchId: 'branch-1' },
    });
    prisma.teacher.findUnique.mockResolvedValueOnce({
      id: 't-sec-b',
      branchId: 'branch-1',
      user: { name: 'Teacher B' },
    });
    prisma.teacherAssignment.findFirst.mockResolvedValue(null);
    prisma.teacherAssignment.deleteMany.mockResolvedValue({ count: 0 });
    prisma.teacherAssignment.create.mockResolvedValue({
      id: 'assign-sec-b',
      teacherId: 't-sec-b',
      classId: 'class-1',
      sectionId: 'sec-2',
      subjectId: 'subj-1',
      assignedById: 'admin-1',
    });
    prisma.classSubject.findFirst.mockResolvedValue(null);
    prisma.classSubject.create.mockResolvedValue({ id: 'cs-1' });

    const res = await request(app)
      .post('/api/assignments')
      .set('Cookie', [cookie])
      .send({
        teacherId: 't-sec-b',
        subjectId: 'subj-1',
        sectionId: 'sec-2',
        assignmentType: 'SubjectTeacher',
      });

    expect(res.statusCode).toBe(201);
    expect(prisma.teacherAssignment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          classId: 'class-1',
          sectionId: 'sec-2',
          subjectId: 'subj-1',
          assignmentType: 'SubjectTeacher',
        }),
      })
    );
    expect(prisma.teacherAssignment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          teacherId: 't-sec-b',
          classId: 'class-1',
          sectionId: 'sec-2',
          subjectId: 'subj-1',
        }),
      })
    );
  });

  it('allows assigning a different HomeRoomTeacher to Section B when Section A already has a homeroom teacher', async () => {
    const cookie = createAuthCookie({
      _id: 'admin-1',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      branchId: 'branch-1',
    });

    prisma.section.findUnique
      .mockResolvedValueOnce({
        id: 'sec-2',
        name: 'B',
        classId: 'class-1',
        homeroomTeacherId: null,
        class: { id: 'class-1', name: 'Grade 1', branchId: 'branch-1' },
      })
      .mockResolvedValueOnce({
        id: 'sec-2',
        name: 'B',
        classId: 'class-1',
        homeroomTeacherId: null,
        homeroomTeacher: null,
        class: { name: 'Grade 1' },
      });
    prisma.teacher.findUnique.mockResolvedValueOnce({
      id: 't-hr-b',
      branchId: 'branch-1',
      user: { name: 'Homeroom B' },
    });
    prisma.class.findMany.mockResolvedValue([]);
    prisma.section.findMany.mockResolvedValue([]);
    prisma.teacherAssignment.findMany.mockResolvedValue([]);
    prisma.teacherAssignment.deleteMany.mockResolvedValue({ count: 0 });
    prisma.teacherAssignment.findFirst.mockResolvedValue(null);
    prisma.teacherAssignment.create.mockResolvedValue({
      id: 'assign-hr-b',
      teacherId: 't-hr-b',
      classId: 'class-1',
      sectionId: 'sec-2',
      subjectId: null,
      assignedById: 'admin-1',
    });
    prisma.section.update.mockResolvedValue({ id: 'sec-2', homeroomTeacherId: 't-hr-b' });

    const res = await request(app)
      .post('/api/assignments')
      .set('Cookie', [cookie])
      .send({
        teacherId: 't-hr-b',
        sectionId: 'sec-2',
        assignmentType: 'HomeRoomTeacher',
      });

    expect(res.statusCode).toBe(201);
    expect(prisma.section.update).toHaveBeenCalledWith({
      where: { id: 'sec-2' },
      data: { homeroomTeacherId: 't-hr-b' },
    });
    expect(prisma.teacherAssignment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          teacherId: 't-hr-b',
          classId: 'class-1',
          sectionId: 'sec-2',
          assignmentType: 'HomeRoomTeacher',
        }),
      })
    );
  });
});
