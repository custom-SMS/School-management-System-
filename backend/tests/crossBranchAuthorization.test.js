const { randomUUID } = require('crypto');

// Mock Redis/cache modules before loading server so tests never depend on external network/Redis
jest.mock('../utils/cache', () => {
  const actual = jest.requireActual('../utils/cache');
  return {
    cacheKey: actual.cacheKey,
    getCachedJson: jest.fn().mockResolvedValue(null),
    setCachedJson: jest.fn().mockResolvedValue(undefined),
    delKey: jest.fn().mockResolvedValue(undefined),
    shouldBypassCache: jest.fn().mockReturnValue(true),
  };
});

jest.mock('../utils/cacheVersions', () => ({
  bumpResourceVersion: jest.fn().mockResolvedValue(1),
  getResourceVersion: jest.fn().mockResolvedValue(1),
}));

// Stateful in-memory Prisma store simulating relational models without touching any real DB
const store = {
  academicYears: [],
  semesters: [],
  gradingStructures: [],
  classes: [],
  sections: [],
  students: [],
  enrollments: [],
  teachers: [],
  subjects: [],
  classSubjects: [],
  teacherAssignments: [],
  attendances: [],
  attendanceRecords: [],
  grades: [],
  reportCards: [],
  timetables: [],
  auditLogs: [],
  systemSettings: [{ key: 'grading', value: { passMark: 50 } }],
};

const matchesScalar = (val, cond) => {
  if (cond === undefined) return true;
  if (cond === null || typeof cond !== 'object' || cond instanceof Date) {
    return val === cond;
  }
  if ('in' in cond) return cond.in.includes(val);
  if ('notIn' in cond) return !cond.notIn.includes(val);
  if ('not' in cond) return val !== cond.not;
  if ('equals' in cond) {
    if (cond.mode === 'insensitive') {
      return String(val || '').toLowerCase() === String(cond.equals || '').toLowerCase();
    }
    return val === cond.equals;
  }
  if ('gte' in cond && !(val >= cond.gte)) return false;
  if ('lte' in cond && !(val <= cond.lte)) return false;
  if ('gt' in cond && !(val > cond.gt)) return false;
  if ('lt' in cond && !(val < cond.lt)) return false;
  return true;
};

const matchesWhere = (row, where = {}, tableName = '') => {
  if (!where || Object.keys(where).length === 0) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (key === 'AND') {
      if (!cond.every((c) => matchesWhere(row, c, tableName))) return false;
      continue;
    }
    if (key === 'OR') {
      if (!cond.some((c) => matchesWhere(row, c, tableName))) return false;
      continue;
    }
    if (key === 'NOT') {
      if (matchesWhere(row, cond, tableName)) return false;
      continue;
    }
    if (key === 'class' && tableName === 'section') {
      const cls = store.classes.find((c) => c.id === row.classId);
      if (!cls || !matchesWhere(cls, cond, 'class')) return false;
      continue;
    }
    if (key === 'section' && tableName === 'enrollment') {
      const sec = store.sections.find((s) => s.id === row.sectionId);
      if (!sec || !matchesWhere(sec, cond, 'section')) return false;
      continue;
    }
    if (key === 'attendance' && tableName === 'attendanceRecord') {
      const att = store.attendances.find((a) => a.id === row.attendanceId);
      if (!att || !matchesWhere(att, cond, 'attendance')) return false;
      continue;
    }
    if (key === 'academicYear' && tableName === 'teacherAssignment') {
      const ay = store.academicYears.find((y) => y.id === row.academicYearId);
      if (!ay || !matchesWhere(ay, cond, 'academicYear')) return false;
      continue;
    }
    if (key === 'student' && (tableName === 'reportCard' || tableName === 'grade' || tableName === 'attendanceRecord' || tableName === 'enrollment')) {
      const stu = store.students.find((s) => s.id === row.studentId);
      if (!stu || !matchesWhere(stu, cond, 'student')) return false;
      continue;
    }
    if (!matchesScalar(row[key], cond)) return false;
  }
  return true;
};

const hydrateClass = (cls, include = {}) => {
  if (!cls) return null;
  const out = { ...cls };
  if (include._count?.select) {
    out._count = {};
    if (include._count.select.students) out._count.students = (cls.studentIds || []).length;
    if (include._count.select.attendances) out._count.attendances = store.attendances.filter((a) => a.classId === cls.id).length;
    if (include._count.select.grades) out._count.grades = store.grades.filter((g) => g.classId === cls.id).length;
    if (include._count.select.assignments) out._count.assignments = store.teacherAssignments.filter((a) => a.classId === cls.id).length;
    if (include._count.select.timetables) out._count.timetables = store.timetables.filter((t) => t.classId === cls.id).length;
    if (include._count.select.sections) out._count.sections = store.sections.filter((s) => s.classId === cls.id).length;
  }
  if (include.sections) {
    out.sections = store.sections.filter((s) => s.classId === cls.id);
  }
  if (include.students) {
    out.students = store.students.filter((s) => (cls.studentIds || []).includes(s.id));
  }
  return out;
};

const hydrateStudent = (student, selectOrInclude = {}) => {
  if (!student) return null;
  const out = { ...student };
  const classesOpt = selectOrInclude?.classes;
  if (classesOpt) {
    const classWhere = classesOpt.where || {};
    out.classes = store.classes
      .filter((c) => (c.studentIds || []).includes(student.id) && matchesWhere(c, classWhere, 'class'))
      .map((c) => ({ ...c }));
  }
  const enrollOpt = selectOrInclude?.enrollments;
  if (enrollOpt) {
    const enrollWhere = enrollOpt.where || {};
    out.enrollments = store.enrollments
      .filter((e) => e.studentId === student.id && matchesWhere(e, enrollWhere, 'enrollment'))
      .map((e) => ({
        ...e,
        section: e.sectionId ? store.sections.find((s) => s.id === e.sectionId) || null : null,
      }));
  }
  out.user = { id: student.userId, name: student.name || 'Student', email: `${student.id}@test.local` };
  return out;
};

const mockPrisma = {
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  $queryRaw: jest.fn().mockResolvedValue([]),
  $queryRawUnsafe: jest.fn().mockResolvedValue([]),
  $executeRawUnsafe: jest.fn().mockImplementation(async (sql, ...params) => {
    if (sql.includes('UPDATE "Grade"') && params.length === 3) {
      const [submittedAt, submittedToId, id] = params;
      const g = store.grades.find((item) => item.id === id);
      if (g) {
        g.submissionStatus = 'SubmittedToHomeroom';
        g.submittedAt = new Date(submittedAt);
        g.submittedToId = submittedToId;
      }
    }
    return 1;
  }),
  $transaction: jest.fn(async (arg) => {
    if (typeof arg === 'function') {
      return arg(mockPrisma);
    }
    return Promise.all(arg);
  }),
  academicYear: {
    findFirst: jest.fn(async ({ where } = {}) => store.academicYears.find((y) => matchesWhere(y, where, 'academicYear')) || null),
    findUnique: jest.fn(async ({ where }) => store.academicYears.find((y) => y.id === where.id) || null),
  },
  semester: {
    findFirst: jest.fn(async ({ where } = {}) => store.semesters.find((s) => matchesWhere(s, where, 'semester')) || null),
    findUnique: jest.fn(async ({ where }) => store.semesters.find((s) => s.id === where.id) || null),
    findMany: jest.fn(async ({ where } = {}) => store.semesters.filter((s) => matchesWhere(s, where, 'semester'))),
  },
  rolePermission: {
    findUnique: jest.fn(async ({ where }) => {
      const rp = where?.role_permission;
      if (!rp) return null;
      if (rp.role === 'Admin') return { id: `rp-${rp.permission}`, role: rp.role, permission: rp.permission };
      return null;
    }),
  },
  gradingStructure: {
    findFirst: jest.fn(async ({ where } = {}) => store.gradingStructures.find((g) => matchesWhere(g, where, 'gradingStructure')) || null),
  },
  systemSetting: {
    findUnique: jest.fn(async ({ where }) => store.systemSettings.find((s) => s.key === where.key) || null),
  },
  class: {
    findUnique: jest.fn(async ({ where, include }) => {
      const cls = store.classes.find((c) => c.id === where.id);
      return hydrateClass(cls, include);
    }),
    findFirst: jest.fn(async ({ where } = {}) => {
      const cls = store.classes.find((c) => matchesWhere(c, where, 'class'));
      return cls ? { ...cls } : null;
    }),
    findMany: jest.fn(async ({ where } = {}) => {
      return store.classes.filter((c) => matchesWhere(c, where, 'class')).map((c) => ({ ...c }));
    }),
    create: jest.fn(async ({ data }) => {
      const id = data.id || randomUUID();
      const created = {
        id,
        name: data.name,
        grade: data.grade || null,
        subject: data.subject || 'General',
        schedule: data.schedule || null,
        stream: data.stream || null,
        branchId: data.branch?.connect?.id ?? data.branchId ?? null,
        teacherId: data.teacher?.connect?.id ?? data.teacherId ?? null,
        academicYearId: data.academicYear?.connect?.id ?? data.academicYearId,
        studentIds: [],
        createdAt: new Date(),
      };
      store.classes.push(created);
      if (data.classSubjects?.create) {
        data.classSubjects.create.forEach((cs) => {
          store.classSubjects.push({ id: randomUUID(), classId: id, subjectId: cs.subjectId, teacherId: cs.teacherId || null });
        });
      }
      return { ...created, classSubjects: [] };
    }),
    update: jest.fn(async ({ where, data }) => {
      const cls = store.classes.find((c) => c.id === where.id);
      if (!cls) throw new Error('Class not found');
      if (data.name !== undefined) cls.name = data.name;
      if (data.stream !== undefined) cls.stream = data.stream;
      if (data.teacher?.connect?.id) cls.teacherId = data.teacher.connect.id;
      if (data.teacher?.disconnect) cls.teacherId = null;
      if (data.teacherId !== undefined) cls.teacherId = data.teacherId;
      return { ...cls };
    }),
    delete: jest.fn(async ({ where }) => {
      const idx = store.classes.findIndex((c) => c.id === where.id);
      if (idx === -1) throw new Error('Class not found');
      const [removed] = store.classes.splice(idx, 1);
      // Cascade sections and classSubjects as in Prisma schema
      store.sections = store.sections.filter((s) => s.classId !== where.id);
      store.classSubjects = store.classSubjects.filter((cs) => cs.classId !== where.id);
      return removed;
    }),
  },
  section: {
    findUnique: jest.fn(async ({ where, include }) => {
      const sec = store.sections.find((s) => s.id === where.id);
      if (!sec) return null;
      const out = { ...sec };
      if (include?.class) {
        out.class = store.classes.find((c) => c.id === sec.classId) || null;
      }
      if (include?.enrollments) {
        out.enrollments = store.enrollments.filter((e) => e.sectionId === sec.id && matchesWhere(e, include.enrollments.where, 'enrollment'));
      }
      return out;
    }),
    findFirst: jest.fn(async ({ where } = {}) => store.sections.find((s) => matchesWhere(s, where, 'section')) || null),
    findMany: jest.fn(async ({ where } = {}) => store.sections.filter((s) => matchesWhere(s, where, 'section'))),
    count: jest.fn(async ({ where } = {}) => store.sections.filter((s) => matchesWhere(s, where, 'section')).length),
    create: jest.fn(async ({ data }) => {
      const created = {
        id: randomUUID(),
        name: data.name,
        classId: data.class?.connect?.id ?? data.classId,
        academicYearId: data.academicYear?.connect?.id ?? data.academicYearId,
        homeroomTeacherId: data.homeroomTeacher?.connect?.id ?? null,
        createdAt: new Date(),
      };
      store.sections.push(created);
      return { ...created, homeroomTeacher: null };
    }),
    update: jest.fn(async ({ where, data }) => {
      const sec = store.sections.find((s) => s.id === where.id);
      if (!sec) throw new Error('Section not found');
      if (data.name !== undefined) sec.name = data.name;
      if (data.homeroomTeacher?.disconnect) sec.homeroomTeacherId = null;
      if (data.homeroomTeacher?.connect?.id) sec.homeroomTeacherId = data.homeroomTeacher.connect.id;
      return { ...sec, class: store.classes.find((c) => c.id === sec.classId) || null, homeroomTeacher: null };
    }),
    updateMany: jest.fn(async ({ where, data }) => {
      let count = 0;
      store.sections.forEach((s) => {
        if (matchesWhere(s, where, 'section')) {
          Object.assign(s, data);
          count += 1;
        }
      });
      return { count };
    }),
    delete: jest.fn(async ({ where }) => {
      const idx = store.sections.findIndex((s) => s.id === where.id);
      if (idx === -1) throw new Error('Section not found');
      const [removed] = store.sections.splice(idx, 1);
      return removed;
    }),
    deleteMany: jest.fn(async ({ where }) => {
      const before = store.sections.length;
      store.sections = store.sections.filter((s) => !matchesWhere(s, where, 'section'));
      return { count: before - store.sections.length };
    }),
  },
  student: {
    findUnique: jest.fn(async ({ where, select, include }) => {
      const s = store.students.find((item) => item.id === where.id);
      return hydrateStudent(s, select || include);
    }),
    findMany: jest.fn(async ({ where, select, include } = {}) => {
      let list = store.students;
      if (where?.id?.in) {
        list = list.filter((s) => where.id.in.includes(s.id));
      } else if (where?.classes?.some?.id) {
        const cid = where.classes.some.id;
        list = list.filter((s) => {
          const cls = store.classes.find((c) => c.id === cid);
          return cls && (cls.studentIds || []).includes(s.id);
        });
      }
      return list.map((s) => hydrateStudent(s, select || include));
    }),
    update: jest.fn(async ({ where, data }) => {
      const s = store.students.find((item) => item.id === where.id);
      if (!s) throw new Error('Student not found');
      if (data.classes?.disconnect?.id) {
        const cls = store.classes.find((c) => c.id === data.classes.disconnect.id);
        if (cls) cls.studentIds = (cls.studentIds || []).filter((id) => id !== s.id);
      }
      return { ...s };
    }),
  },
  enrollment: {
    findFirst: jest.fn(async ({ where, include } = {}) => {
      const found = store.enrollments.find((e) => matchesWhere(e, where, 'enrollment'));
      if (!found) return null;
      const out = { ...found };
      if (include?.section) out.section = found.sectionId ? store.sections.find((s) => s.id === found.sectionId) || null : null;
      return out;
    }),
    findMany: jest.fn(async ({ where } = {}) => {
      return store.enrollments
        .filter((e) => matchesWhere(e, where, 'enrollment'))
        .map((e) => ({
          ...e,
          section: e.sectionId ? store.sections.find((s) => s.id === e.sectionId) || null : null,
        }));
    }),
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), ...data };
      store.enrollments.push(created);
      return { ...created };
    }),
    updateMany: jest.fn(async ({ where, data }) => {
      let count = 0;
      store.enrollments.forEach((e) => {
        if (matchesWhere(e, where, 'enrollment')) {
          Object.assign(e, data);
          count += 1;
        }
      });
      return { count };
    }),
    upsert: jest.fn(async ({ where, update, create }) => {
      const { studentId, academicYearId } = where.studentId_academicYearId;
      let existing = store.enrollments.find((e) => e.studentId === studentId && e.academicYearId === academicYearId);
      if (existing) {
        Object.assign(existing, update);
        return { ...existing };
      }
      const created = { id: randomUUID(), ...create };
      store.enrollments.push(created);
      return { ...created };
    }),
  },
  teacher: {
    findUnique: jest.fn(async ({ where }) => {
      if (where.id) return store.teachers.find((t) => t.id === where.id) || null;
      if (where.userId) return store.teachers.find((t) => t.userId === where.userId) || null;
      return null;
    }),
  },
  subject: {
    findUnique: jest.fn(async ({ where }) => store.subjects.find((s) => s.id === where.id) || null),
    findMany: jest.fn(async ({ where } = {}) => store.subjects.filter((s) => matchesWhere(s, where, 'subject'))),
  },
  classSubject: {
    findUnique: jest.fn(async ({ where, include }) => {
      const { classId, subjectId } = where.classId_subjectId;
      const cs = store.classSubjects.find((item) => item.classId === classId && item.subjectId === subjectId);
      if (!cs) return null;
      const out = { ...cs };
      if (include?.subject) out.subject = store.subjects.find((s) => s.id === cs.subjectId) || null;
      return out;
    }),
    findFirst: jest.fn(async ({ where } = {}) => store.classSubjects.find((cs) => matchesWhere(cs, where, 'classSubject')) || null),
    findMany: jest.fn(async ({ where } = {}) => store.classSubjects.filter((cs) => matchesWhere(cs, where, 'classSubject')).map((cs) => ({
      ...cs,
      subject: store.subjects.find((s) => s.id === cs.subjectId) || null,
    }))),
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), classId: data.classId, subjectId: data.subjectId, teacherId: data.teacherId || null };
      store.classSubjects.push(created);
      return {
        ...created,
        subject: store.subjects.find((s) => s.id === created.subjectId) || null,
        teacher: created.teacherId ? store.teachers.find((t) => t.id === created.teacherId) || null : null,
      };
    }),
    update: jest.fn(async ({ where, data }) => {
      const { classId, subjectId } = where.classId_subjectId;
      const cs = store.classSubjects.find((item) => item.classId === classId && item.subjectId === subjectId);
      if (!cs) throw new Error('ClassSubject not found');
      Object.assign(cs, data);
      return {
        ...cs,
        subject: store.subjects.find((s) => s.id === cs.subjectId) || null,
        teacher: cs.teacherId ? store.teachers.find((t) => t.id === cs.teacherId) || null : null,
      };
    }),
    delete: jest.fn(async ({ where }) => {
      const { classId, subjectId } = where.classId_subjectId;
      const idx = store.classSubjects.findIndex((item) => item.classId === classId && item.subjectId === subjectId);
      if (idx === -1) throw new Error('ClassSubject not found');
      const [removed] = store.classSubjects.splice(idx, 1);
      return removed;
    }),
    updateMany: jest.fn(async ({ where, data }) => {
      let count = 0;
      store.classSubjects.forEach((cs) => {
        if (matchesWhere(cs, where, 'classSubject')) {
          Object.assign(cs, data);
          count += 1;
        }
      });
      return { count };
    }),
  },
  teacherAssignment: {
    findUnique: jest.fn(async ({ where, include }) => {
      const a = store.teacherAssignments.find((item) => item.id === where.id);
      if (!a) return null;
      const out = { ...a };
      if (include?.class) out.class = a.classId ? store.classes.find((c) => c.id === a.classId) || null : null;
      if (include?.teacher) out.teacher = a.teacherId ? store.teachers.find((t) => t.id === a.teacherId) || null : null;
      return out;
    }),
    findFirst: jest.fn(async ({ where } = {}) => store.teacherAssignments.find((a) => matchesWhere(a, where, 'teacherAssignment')) || null),
    findMany: jest.fn(async ({ where, include } = {}) => {
      return store.teacherAssignments
        .filter((a) => matchesWhere(a, where, 'teacherAssignment'))
        .map((a) => {
          const out = { ...a };
          if (include?.class) {
            out.class = hydrateClass(store.classes.find((c) => c.id === a.classId), include.class.include);
          }
          return out;
        });
    }),
    delete: jest.fn(async ({ where }) => {
      const idx = store.teacherAssignments.findIndex((a) => a.id === where.id);
      if (idx === -1) throw new Error('Assignment not found');
      const [removed] = store.teacherAssignments.splice(idx, 1);
      return removed;
    }),
    deleteMany: jest.fn(async ({ where }) => {
      const before = store.teacherAssignments.length;
      store.teacherAssignments = store.teacherAssignments.filter((a) => !matchesWhere(a, where, 'teacherAssignment'));
      return { count: before - store.teacherAssignments.length };
    }),
    create: jest.fn(async ({ data }) => {
      const created = {
        id: randomUUID(),
        teacherId: data.teacher?.connect?.id ?? data.teacherId,
        classId: data.class?.connect?.id ?? data.classId ?? null,
        subjectId: data.subjectId ?? null,
        assignmentType: data.assignmentType || 'SubjectTeacher',
        assignedById: data.assignedBy?.connect?.id ?? data.assignedById,
        academicYearId: data.academicYear?.connect?.id ?? data.academicYearId,
      };
      store.teacherAssignments.push(created);
      return created;
    }),
  },
  attendance: {
    findFirst: jest.fn(async ({ where, include } = {}) => {
      const att = store.attendances.find((a) => matchesWhere(a, where, 'attendance'));
      if (!att) return null;
      const out = { ...att };
      if (include?.records) out.records = store.attendanceRecords.filter((r) => r.attendanceId === att.id);
      return out;
    }),
    create: jest.fn(async ({ data }) => {
      const id = randomUUID();
      const att = {
        id,
        classId: data.classId,
        academicYearId: data.academicYearId || null,
        date: data.date,
        recordedById: data.recordedById,
        locked: false,
        unlocked: false,
        createdAt: new Date(),
      };
      store.attendances.push(att);
      const recs = (data.records?.create || []).map((r) => {
        const rec = { id: randomUUID(), attendanceId: id, studentId: r.studentId, status: r.status };
        store.attendanceRecords.push(rec);
        return rec;
      });
      return { ...att, records: recs };
    }),
    update: jest.fn(async ({ where, data }) => {
      const att = store.attendances.find((a) => a.id === where.id);
      if (!att) throw new Error('Attendance not found');
      if (data.date) att.date = data.date;
      if (data.recordedById) att.recordedById = data.recordedById;
      if (data.records?.deleteMany) {
        store.attendanceRecords = store.attendanceRecords.filter((r) => r.attendanceId !== att.id);
      }
      const recs = (data.records?.create || []).map((r) => {
        const rec = { id: randomUUID(), attendanceId: att.id, studentId: r.studentId, status: r.status };
        store.attendanceRecords.push(rec);
        return rec;
      });
      return { ...att, records: recs };
    }),
    deleteMany: jest.fn(async ({ where }) => {
      const removedIds = new Set(store.attendances.filter((a) => matchesWhere(a, where, 'attendance')).map((a) => a.id));
      store.attendances = store.attendances.filter((a) => !removedIds.has(a.id));
      store.attendanceRecords = store.attendanceRecords.filter((r) => !removedIds.has(r.attendanceId));
      return { count: removedIds.size };
    }),
  },
  attendanceRecord: {
    findMany: jest.fn(async ({ where } = {}) => {
      return store.attendanceRecords
        .filter((r) => matchesWhere(r, where, 'attendanceRecord'))
        .map((r) => ({ ...r, attendance: store.attendances.find((a) => a.id === r.attendanceId) || null }));
    }),
  },
  grade: {
    findFirst: jest.fn(async ({ where } = {}) => store.grades.find((g) => matchesWhere(g, where, 'grade')) || null),
    findMany: jest.fn(async ({ where } = {}) => store.grades.filter((g) => matchesWhere(g, where, 'grade'))),
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), ...data, submissionStatus: data.submissionStatus || 'Draft', createdAt: new Date(), updatedAt: new Date() };
      store.grades.push(created);
      return { ...created };
    }),
    update: jest.fn(async ({ where, data }) => {
      const g = store.grades.find((item) => item.id === where.id);
      if (!g) throw new Error('Grade not found');
      Object.assign(g, data, { updatedAt: new Date() });
      return { ...g };
    }),
    updateMany: jest.fn(async ({ where, data }) => {
      let count = 0;
      store.grades.forEach((g) => {
        if (matchesWhere(g, where, 'grade')) {
          Object.assign(g, data);
          count += 1;
        }
      });
      return { count };
    }),
    deleteMany: jest.fn(async ({ where }) => {
      const before = store.grades.length;
      store.grades = store.grades.filter((g) => !matchesWhere(g, where, 'grade'));
      return { count: before - store.grades.length };
    }),
  },
  reportCard: {
    findUnique: jest.fn(async ({ where, include, select }) => {
      let rc = null;
      if (where.id) {
        rc = store.reportCards.find((r) => r.id === where.id) || null;
      } else if (where.studentId_academicYearId_semesterId) {
        const k = where.studentId_academicYearId_semesterId;
        rc = store.reportCards.find((r) => r.studentId === k.studentId && r.academicYearId === k.academicYearId && r.semesterId === k.semesterId) || null;
      }
      if (!rc) return null;
      const out = { ...rc };
      if (include?.student || select?.student) {
        out.student = hydrateStudent(store.students.find((s) => s.id === rc.studentId), { classes: true });
      }
      return out;
    }),
    findFirst: jest.fn(async ({ where } = {}) => store.reportCards.find((r) => matchesWhere(r, where, 'reportCard')) || null),
    findMany: jest.fn(async ({ where, select } = {}) => {
      return store.reportCards
        .filter((r) => matchesWhere(r, where, 'reportCard'))
        .map((r) => {
          const out = { ...r };
          if (select?.student) {
            out.student = store.students.find((s) => s.id === r.studentId) || null;
          }
          return out;
        });
    }),
    count: jest.fn(async ({ where } = {}) => store.reportCards.filter((r) => matchesWhere(r, where, 'reportCard')).length),
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), published: false, workflowStatus: 'Draft', ...data };
      store.reportCards.push(created);
      return { ...created };
    }),
    createMany: jest.fn(async ({ data = [] }) => {
      data.forEach((item) => {
        store.reportCards.push({ id: randomUUID(), published: false, workflowStatus: 'Draft', ...item });
      });
      return { count: data.length };
    }),
    update: jest.fn(async ({ where, data }) => {
      const rc = store.reportCards.find((r) => r.id === where.id || (where.studentId_academicYearId_semesterId && r.studentId === where.studentId_academicYearId_semesterId.studentId && r.academicYearId === where.studentId_academicYearId_semesterId.academicYearId && r.semesterId === where.studentId_academicYearId_semesterId.semesterId));
      if (!rc) throw new Error('ReportCard not found');
      Object.assign(rc, data);
      return { ...rc };
    }),
    updateMany: jest.fn(async ({ where, data }) => {
      let count = 0;
      store.reportCards.forEach((r) => {
        if (matchesWhere(r, where, 'reportCard')) {
          Object.assign(r, data);
          count += 1;
        }
      });
      return { count };
    }),
    upsert: jest.fn(async ({ where, update, create }) => {
      const k = where.studentId_academicYearId_semesterId;
      let rc = store.reportCards.find((r) => r.studentId === k.studentId && r.academicYearId === k.academicYearId && r.semesterId === k.semesterId);
      if (rc) {
        Object.assign(rc, update);
        return { ...rc };
      }
      rc = { id: randomUUID(), ...create };
      store.reportCards.push(rc);
      return { ...rc };
    }),
  },
  reportCardHistory: {
    findFirst: jest.fn(async () => null),
    create: jest.fn(async ({ data }) => ({ id: randomUUID(), ...data })),
  },
  timetable: {
    findUnique: jest.fn(async ({ where, include }) => {
      const slot = store.timetables.find((t) => t.id === where.id);
      if (!slot) return null;
      const out = { ...slot };
      if (include?.class) out.class = store.classes.find((c) => c.id === slot.classId) || null;
      return out;
    }),
    findFirst: jest.fn(async ({ where } = {}) => store.timetables.find((t) => matchesWhere(t, where, 'timetable')) || null),
    create: jest.fn(async ({ data }) => {
      const created = { id: randomUUID(), ...data };
      store.timetables.push(created);
      return { ...created };
    }),
    update: jest.fn(async ({ where, data }) => {
      const slot = store.timetables.find((t) => t.id === where.id);
      if (!slot) throw new Error('Timetable not found');
      Object.assign(slot, data);
      return { ...slot };
    }),
    delete: jest.fn(async ({ where }) => {
      const idx = store.timetables.findIndex((t) => t.id === where.id);
      if (idx === -1) throw new Error('Timetable not found');
      const [removed] = store.timetables.splice(idx, 1);
      return removed;
    }),
    deleteMany: jest.fn(async ({ where }) => {
      const before = store.timetables.length;
      store.timetables = store.timetables.filter((t) => !matchesWhere(t, where, 'timetable'));
      return { count: before - store.timetables.length };
    }),
  },
  auditLog: {
    create: jest.fn(async ({ data }) => {
      const entry = { id: randomUUID(), ...data, timestamp: new Date() };
      store.auditLogs.push(entry);
      return entry;
    }),
  },
};

jest.mock('../prisma', () => mockPrisma);

const request = require('supertest');
const app = require('../server');
const { createAuthCookie } = require('./helpers');

// Fixed UUIDs for deterministic relational testing
const IDS = {
  school: '10000000-0000-4000-8000-000000000001',
  branch1: '10000000-0000-4000-8000-000000000011',
  branch3: '10000000-0000-4000-8000-000000000033',
  activeYear: '20000000-0000-4000-8000-000000000001',
  archivedYear: '20000000-0000-4000-8000-000000000002',
  sem1: '21000000-0000-4000-8000-000000000001',
  archivedSem1: '21000000-0000-4000-8000-000000000002',

  // Classes
  b1Class: '30000000-0000-4000-8000-000000000011',
  b1Grade9Class: '30000000-0000-4000-8000-000000000012',
  b1EmptyClass: '30000000-0000-4000-8000-000000000013',
  b1ForceClass: '30000000-0000-4000-8000-000000000014',
  b1ArchivedClass: '30000000-0000-4000-8000-000000000015',
  b3Class: '30000000-0000-4000-8000-000000000031',
  b3EmptyClass: '30000000-0000-4000-8000-000000000032',
  b3ForceClass: '30000000-0000-4000-8000-000000000033',

  // Sections
  b1Section: '40000000-0000-4000-8000-000000000011',
  b1EmptySection: '40000000-0000-4000-8000-000000000012',
  b3Section: '40000000-0000-4000-8000-000000000031',
  b3EmptySection: '40000000-0000-4000-8000-000000000032',

  // Teachers (profile IDs & user IDs)
  b1Teacher: '50000000-0000-4000-8000-000000000011',
  b1TeacherUser: '51000000-0000-4000-8000-000000000011',
  b1FreeTeacher: '50000000-0000-4000-8000-000000000012',
  b1FreeTeacherUser: '51000000-0000-4000-8000-000000000012',
  b1ClassSubjTeacher: '50000000-0000-4000-8000-000000000013',
  b1ClassSubjTeacherUser: '51000000-0000-4000-8000-000000000013',
  b3Teacher: '50000000-0000-4000-8000-000000000031',
  b3TeacherUser: '51000000-0000-4000-8000-000000000031',
  b3FreeTeacher: '50000000-0000-4000-8000-000000000032',
  b3FreeTeacherUser: '51000000-0000-4000-8000-000000000032',

  // Students
  b1Student: '60000000-0000-4000-8000-000000000011',
  b1Grade9Student: '60000000-0000-4000-8000-000000000012',
  b1UnenrolledSameGradeStudent: '60000000-0000-4000-8000-000000000013',
  b3Student: '60000000-0000-4000-8000-000000000031',
  transferredStudent: '60000000-0000-4000-8000-000000000099',

  // Subjects
  globalSubject: '70000000-0000-4000-8000-000000000001',
  b1Subject: '70000000-0000-4000-8000-000000000011',
  b1ExtraSubject: '70000000-0000-4000-8000-000000000012',
  b3Subject: '70000000-0000-4000-8000-000000000031',
  b3ExtraSubject: '70000000-0000-4000-8000-000000000032',

  // Assignments
  b1SubjAssign: '80000000-0000-4000-8000-000000000011',
  b1HomeroomAssign: '80000000-0000-4000-8000-000000000012',
  b3SubjAssign: '80000000-0000-4000-8000-000000000031',
  b3HomeroomAssign: '80000000-0000-4000-8000-000000000032',

  // Timetables
  b1Timetable: '90000000-0000-4000-8000-000000000011',
  b3Timetable: '90000000-0000-4000-8000-000000000031',

  nonExistent: '99999999-9999-4999-8999-999999999999',
};

function resetSeedData() {
  store.academicYears = [
    { id: IDS.activeYear, year: '2025/2026', branchId: null, isActive: true, createdAt: new Date('2025-09-01') },
    { id: IDS.archivedYear, year: '2024/2025', branchId: null, isActive: false, createdAt: new Date('2024-09-01') },
  ];
  store.semesters = [
    { id: IDS.sem1, academicYearId: IDS.activeYear, name: 'Semester 1', order: 1, isActive: true },
    { id: IDS.archivedSem1, academicYearId: IDS.archivedYear, name: 'Semester 1', order: 1, isActive: false },
  ];
  store.gradingStructures = [
    {
      id: 'gs-1',
      isActive: true,
      branchId: null,
      components: [
        { name: 'Quiz', weight: 10 },
        { name: 'Assignment', weight: 20 },
        { name: 'Midterm', weight: 30 },
        { name: 'Final', weight: 40 },
      ],
      passMark: 50,
    },
  ];
  store.teachers = [
    { id: IDS.b1Teacher, userId: IDS.b1TeacherUser, teacherId: 'TCH-0001', branchId: IDS.branch1, subject: 'Math' },
    { id: IDS.b1FreeTeacher, userId: IDS.b1FreeTeacherUser, teacherId: 'TCH-0002', branchId: IDS.branch1, subject: 'English' },
    { id: IDS.b1ClassSubjTeacher, userId: IDS.b1ClassSubjTeacherUser, teacherId: 'TCH-0003', branchId: IDS.branch1, subject: 'Biology' },
    { id: IDS.b3Teacher, userId: IDS.b3TeacherUser, teacherId: 'TCH-0004', branchId: IDS.branch3, subject: 'Physics' },
    { id: IDS.b3FreeTeacher, userId: IDS.b3FreeTeacherUser, teacherId: 'TCH-0005', branchId: IDS.branch3, subject: 'Chemistry' },
  ];
  store.classes = [
    {
      id: IDS.b1Class,
      name: 'Grade 10',
      grade: 'Grade 10',
      branchId: IDS.branch1,
      teacherId: IDS.b1Teacher,
      academicYearId: IDS.activeYear,
      stream: null,
      studentIds: [IDS.b1Student],
    },
    {
      id: IDS.b1Grade9Class,
      name: 'Grade 9',
      grade: 'Grade 9',
      branchId: IDS.branch1,
      teacherId: null,
      academicYearId: IDS.activeYear,
      stream: null,
      studentIds: [IDS.b1Grade9Student],
    },
    {
      id: IDS.b1EmptyClass,
      name: 'Grade 7',
      grade: 'Grade 7',
      branchId: IDS.branch1,
      teacherId: null,
      academicYearId: IDS.activeYear,
      stream: null,
      studentIds: [],
    },
    {
      id: IDS.b1ForceClass,
      name: 'Grade 6',
      grade: 'Grade 6',
      branchId: IDS.branch1,
      teacherId: null,
      academicYearId: IDS.activeYear,
      stream: null,
      studentIds: [],
    },
    {
      id: IDS.b1ArchivedClass,
      name: 'Grade 9',
      grade: 'Grade 9',
      branchId: IDS.branch1,
      teacherId: IDS.b1Teacher,
      academicYearId: IDS.archivedYear,
      stream: null,
      studentIds: [],
    },
    {
      id: IDS.b3Class,
      name: 'Grade 10',
      grade: 'Grade 10',
      branchId: IDS.branch3,
      teacherId: IDS.b3Teacher,
      academicYearId: IDS.activeYear,
      stream: null,
      studentIds: [IDS.b3Student],
    },
    {
      id: IDS.b3EmptyClass,
      name: 'Grade 7',
      grade: 'Grade 7',
      branchId: IDS.branch3,
      teacherId: null,
      academicYearId: IDS.activeYear,
      stream: null,
      studentIds: [],
    },
    {
      id: IDS.b3ForceClass,
      name: 'Grade 6',
      grade: 'Grade 6',
      branchId: IDS.branch3,
      teacherId: null,
      academicYearId: IDS.activeYear,
      stream: null,
      studentIds: [],
    },
  ];
  store.sections = [
    { id: IDS.b1Section, name: 'A', classId: IDS.b1Class, academicYearId: IDS.activeYear, homeroomTeacherId: IDS.b1Teacher },
    { id: IDS.b1EmptySection, name: 'B', classId: IDS.b1Class, academicYearId: IDS.activeYear, homeroomTeacherId: null },
    { id: '40000000-0000-4000-8000-000000000019', name: 'A', classId: IDS.b1ArchivedClass, academicYearId: IDS.archivedYear, homeroomTeacherId: IDS.b1Teacher },
    { id: IDS.b3Section, name: 'A', classId: IDS.b3Class, academicYearId: IDS.activeYear, homeroomTeacherId: IDS.b3Teacher },
    { id: IDS.b3EmptySection, name: 'B', classId: IDS.b3Class, academicYearId: IDS.activeYear, homeroomTeacherId: null },
  ];
  store.students = [
    { id: IDS.b1Student, userId: 'stu-u-1', studentId: 'STU/0001/18', grade: 'Grade 10', branchId: IDS.branch1, name: 'Branch1 Student' },
    { id: IDS.b1Grade9Student, userId: 'stu-u-2', studentId: 'STU/0002/18', grade: 'Grade 9', branchId: IDS.branch1, name: 'Branch1 Grade9 Student' },
    { id: IDS.b1UnenrolledSameGradeStudent, userId: 'stu-u-3', studentId: 'STU/0003/18', grade: 'Grade 10', branchId: IDS.branch1, name: 'Branch1 Unassigned' },
    { id: IDS.b3Student, userId: 'stu-u-4', studentId: 'STU/0004/18', grade: 'Grade 10', branchId: IDS.branch3, name: 'Branch3 Student' },
    // Transferred student: currently Branch 3, historically enrolled in Branch 1 archived class
    { id: IDS.transferredStudent, userId: 'stu-u-5', studentId: 'STU/0005/18', grade: 'Grade 10', branchId: IDS.branch3, name: 'Transferred Student' },
  ];
  store.enrollments = [
    { id: 'enr-1', studentId: IDS.b1Student, academicYearId: IDS.activeYear, grade: 'Grade 10', sectionId: IDS.b1Section, status: 'Enrolled' },
    { id: 'enr-2', studentId: IDS.b1Grade9Student, academicYearId: IDS.activeYear, grade: 'Grade 9', sectionId: null, status: 'Enrolled' },
    { id: 'enr-3', studentId: IDS.b3Student, academicYearId: IDS.activeYear, grade: 'Grade 10', sectionId: IDS.b3Section, status: 'Enrolled' },
    { id: 'enr-4', studentId: IDS.transferredStudent, academicYearId: IDS.archivedYear, grade: 'Grade 9', sectionId: '40000000-0000-4000-8000-000000000019', status: 'Promoted' },
    { id: 'enr-5', studentId: IDS.transferredStudent, academicYearId: IDS.activeYear, grade: 'Grade 10', sectionId: IDS.b3Section, status: 'Enrolled' },
  ];
  store.subjects = [
    { id: IDS.globalSubject, name: 'Civics', branchId: null },
    { id: IDS.b1Subject, name: 'Math', branchId: IDS.branch1 },
    { id: IDS.b1ExtraSubject, name: 'Biology', branchId: IDS.branch1 },
    { id: IDS.b3Subject, name: 'Physics', branchId: IDS.branch3 },
    { id: IDS.b3ExtraSubject, name: 'Chemistry', branchId: IDS.branch3 },
  ];
  store.classSubjects = [
    { id: 'cs-1', classId: IDS.b1Class, subjectId: IDS.b1Subject, teacherId: IDS.b1Teacher },
    { id: 'cs-2', classId: IDS.b1Class, subjectId: IDS.b1ExtraSubject, teacherId: IDS.b1ClassSubjTeacher },
    { id: 'cs-3', classId: IDS.b3Class, subjectId: IDS.b3Subject, teacherId: IDS.b3Teacher },
  ];
  store.teacherAssignments = [
    { id: IDS.b1SubjAssign, teacherId: IDS.b1Teacher, classId: IDS.b1Class, subjectId: IDS.b1Subject, assignmentType: 'SubjectTeacher', academicYearId: IDS.activeYear },
    { id: IDS.b1HomeroomAssign, teacherId: IDS.b1Teacher, classId: IDS.b1Class, subjectId: null, assignmentType: 'HomeRoomTeacher', academicYearId: IDS.activeYear },
    { id: IDS.b3SubjAssign, teacherId: IDS.b3Teacher, classId: IDS.b3Class, subjectId: IDS.b3Subject, assignmentType: 'SubjectTeacher', academicYearId: IDS.activeYear },
    { id: IDS.b3HomeroomAssign, teacherId: IDS.b3Teacher, classId: IDS.b3Class, subjectId: null, assignmentType: 'HomeRoomTeacher', academicYearId: IDS.activeYear },
  ];
  store.timetables = [
    { id: IDS.b1Timetable, classId: IDS.b1Class, academicYearId: IDS.activeYear, subjectId: IDS.b1Subject, dayOfWeek: 'Monday', startTime: '08:00', endTime: '09:00' },
    { id: IDS.b3Timetable, classId: IDS.b3Class, academicYearId: IDS.activeYear, subjectId: IDS.b3Subject, dayOfWeek: 'Monday', startTime: '08:00', endTime: '09:00' },
  ];
  store.grades = [
    { id: 'grd-b3-init', studentId: IDS.b3Student, classId: IDS.b3Class, subject: 'Physics', percentage: 80, total: 80, academicYearId: IDS.activeYear, semesterId: IDS.sem1, submissionStatus: 'Draft' },
  ];
  store.reportCards = [
    {
      id: 'rc-b1-1',
      studentId: IDS.b1Student,
      academicYearId: IDS.activeYear,
      semesterId: IDS.sem1,
      grade: 'Grade 10',
      averageScore: 85,
      attendancePercentage: 100,
      status: 'Pass',
      published: false,
      workflowStatus: 'Draft',
    },
    {
      id: 'rc-b3-1',
      studentId: IDS.b3Student,
      academicYearId: IDS.activeYear,
      semesterId: IDS.sem1,
      grade: 'Grade 10',
      averageScore: 80,
      attendancePercentage: 100,
      status: 'Pass',
      published: false,
      workflowStatus: 'Draft',
    },
  ];
  store.attendances = [];
  store.attendanceRecords = [];
  store.auditLogs = [];
}

function snapshotStore() {
  return JSON.stringify({
    classes: store.classes,
    sections: store.sections,
    enrollments: store.enrollments,
    classSubjects: store.classSubjects,
    teacherAssignments: store.teacherAssignments,
    attendances: store.attendances,
    attendanceRecords: store.attendanceRecords,
    grades: store.grades,
    reportCards: store.reportCards,
    timetables: store.timetables,
  });
}

describe('F-02 Cross-Branch Academic Record Authorization', () => {
  let branch1Cookie;
  let branch3Cookie;
  let superAdminCookie;
  let schoolAdminCookie;
  let missingBranchAdminCookie;
  let unscopedAdminCookie;
  let b1TeacherCookie;
  let b1ClassSubjTeacherCookie;
  let b1LegacyNoBranchTeacherCookie;

  beforeAll(() => {
    branch1Cookie = createAuthCookie({
      _id: 'admin-b1',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      schoolId: IDS.school,
      branchId: IDS.branch1,
    });
    branch3Cookie = createAuthCookie({
      _id: 'admin-b3',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      schoolId: IDS.school,
      branchId: IDS.branch3,
    });
    superAdminCookie = createAuthCookie({
      _id: 'superadmin-1',
      role: 'SuperAdmin',
      scopeType: null,
      schoolId: null,
      branchId: null,
    });
    schoolAdminCookie = createAuthCookie({
      _id: 'schooladmin-1',
      role: 'Admin',
      scopeType: 'SchoolAdmin',
      schoolId: IDS.school,
      branchId: null,
    });
    missingBranchAdminCookie = createAuthCookie({
      _id: 'admin-no-branch',
      role: 'Admin',
      scopeType: 'BranchAdmin',
      schoolId: IDS.school,
      branchId: null,
    });
    unscopedAdminCookie = createAuthCookie({
      _id: 'admin-unscoped',
      role: 'Admin',
      scopeType: null,
      schoolId: IDS.school,
      branchId: null,
    });
    b1TeacherCookie = createAuthCookie({
      _id: IDS.b1TeacherUser,
      role: 'Teacher',
      scopeType: null,
      branchId: IDS.branch1,
    });
    b1ClassSubjTeacherCookie = createAuthCookie({
      _id: IDS.b1ClassSubjTeacherUser,
      role: 'Teacher',
      scopeType: null,
      branchId: IDS.branch1,
    });
    b1LegacyNoBranchTeacherCookie = createAuthCookie({
      _id: IDS.b1TeacherUser,
      role: 'Teacher',
      scopeType: null,
      branchId: null,
    });
  });

  beforeEach(() => {
    resetSeedData();
  });

  // ── Test 1: Same-Branch Authorization (Branch 1) ─────────────────────────────
  describe('Test 1: Same-Branch Authorization (Branch 1 BranchAdmin)', () => {
    it('allows Branch 1 BranchAdmin to perform all authorized classroom, section, class-subject, assignment, and timetable mutations in Branch 1', async () => {
      // POST /api/classroom/grades
      const gradeRes = await request(app)
        .post('/api/classroom/grades')
        .set('Cookie', [branch1Cookie])
        .send({
          classId: IDS.b1Class,
          subject: 'Math',
          gradesData: [{ student: IDS.b1Student, marks: { Quiz: 8, Assignment: 18, Midterm: 25, Final: 35 } }],
        });
      expect(gradeRes.statusCode).toBe(200);

      // POST /api/classroom/attendance
      const attRes = await request(app)
        .post('/api/classroom/attendance')
        .set('Cookie', [branch1Cookie])
        .send({
          classId: IDS.b1Class,
          date: new Date().toISOString().slice(0, 10),
          records: [{ student: IDS.b1Student, status: 'Present' }],
        });
      expect([200, 201]).toContain(attRes.statusCode);

      // POST /api/classroom/sections
      const secCreateRes = await request(app)
        .post('/api/classroom/sections')
        .set('Cookie', [branch1Cookie])
        .send({ classId: IDS.b1Class, name: 'C' });
      expect(secCreateRes.statusCode).toBe(201);

      // PUT /api/classroom/sections/detail/:sectionId
      const secUpdRes = await request(app)
        .put(`/api/classroom/sections/detail/${IDS.b1EmptySection}`)
        .set('Cookie', [branch1Cookie])
        .send({ name: 'B2', homeroomTeacherId: IDS.b1FreeTeacher });
      expect(secUpdRes.statusCode).toBe(200);

      // PUT /api/classroom/sections/detail/:sectionId/students
      const secStuRes = await request(app)
        .put(`/api/classroom/sections/detail/${IDS.b1Section}/students`)
        .set('Cookie', [branch1Cookie])
        .send({ studentIds: [IDS.b1Student] });
      expect(secStuRes.statusCode).toBe(200);

      // DELETE /api/classroom/sections/detail/:sectionId (newly created empty C)
      const secDelRes = await request(app)
        .delete(`/api/classroom/sections/detail/${secCreateRes.body.id}`)
        .set('Cookie', [branch1Cookie]);
      expect(secDelRes.statusCode).toBe(200);

      // POST /api/classroom/classes
      const clsCreateRes = await request(app)
        .post('/api/classroom/classes')
        .set('Cookie', [branch1Cookie])
        .send({ name: 'Grade 8' });
      expect(clsCreateRes.statusCode).toBe(201);
      expect(clsCreateRes.body.branchId).toBe(IDS.branch1);

      // PUT /api/classroom/classes/:id
      const clsUpdRes = await request(app)
        .put(`/api/classroom/classes/${IDS.b1EmptyClass}`)
        .set('Cookie', [branch1Cookie])
        .send({ name: 'Grade 5' });
      expect(clsUpdRes.statusCode).toBe(200);

      // DELETE /api/classroom/classes/:id
      const clsDelRes = await request(app)
        .delete(`/api/classroom/classes/${IDS.b1EmptyClass}`)
        .set('Cookie', [branch1Cookie]);
      expect(clsDelRes.statusCode).toBe(200);

      // DELETE /api/classroom/classes/:id/force
      const clsForceRes = await request(app)
        .delete(`/api/classroom/classes/${IDS.b1ForceClass}/force`)
        .set('Cookie', [branch1Cookie]);
      expect(clsForceRes.statusCode).toBe(200);

      // POST /api/classroom/class-subjects (global subject)
      const csAddRes = await request(app)
        .post('/api/classroom/class-subjects')
        .set('Cookie', [branch1Cookie])
        .send({ classId: IDS.b1Class, subjectId: IDS.globalSubject, teacherId: IDS.b1FreeTeacher });
      expect(csAddRes.statusCode).toBe(201);

      // PUT /api/classroom/class-subjects/:classId/:subjectId/teacher
      const csTeachRes = await request(app)
        .put(`/api/classroom/class-subjects/${IDS.b1Class}/${IDS.globalSubject}/teacher`)
        .set('Cookie', [branch1Cookie])
        .send({ teacherId: IDS.b1Teacher });
      expect(csTeachRes.statusCode).toBe(200);

      // DELETE /api/classroom/class-subjects/:classId/:subjectId
      const csDelRes = await request(app)
        .delete(`/api/classroom/class-subjects/${IDS.b1Class}/${IDS.globalSubject}`)
        .set('Cookie', [branch1Cookie]);
      expect(csDelRes.statusCode).toBe(200);

      // DELETE /api/assignments/:id
      const assignDelRes = await request(app)
        .delete(`/api/assignments/${IDS.b1SubjAssign}`)
        .set('Cookie', [branch1Cookie]);
      expect(assignDelRes.statusCode).toBe(200);

      // DELETE /api/assignments/homeroom/:classId
      const hrDelRes = await request(app)
        .delete(`/api/assignments/homeroom/${IDS.b1Class}`)
        .set('Cookie', [branch1Cookie]);
      expect(hrDelRes.statusCode).toBe(200);

      // DELETE /api/timetables/:id
      const ttDelRes = await request(app)
        .delete(`/api/timetables/${IDS.b1Timetable}`)
        .set('Cookie', [branch1Cookie]);
      expect(ttDelRes.statusCode).toBe(200);
    });
  });

  // ── Test 2 & Test 10: Cross-Branch Authorization + DB Integrity ──────────────
  describe('Test 2 & Test 10: Cross-Branch Tampering Blocked (Branch 1 -> Branch 3) & DB Integrity', () => {
    it('rejects every cross-branch mutation with HTTP 403 (even with forged X-Branch-Id) and leaves DB unchanged', async () => {
      const before = snapshotStore();

      const requests = [
        request(app)
          .post('/api/classroom/grades')
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3)
          .send({
            classId: IDS.b3Class,
            subject: 'Physics',
            gradesData: [{ student: IDS.b3Student, marks: { Quiz: 10, Assignment: 20, Midterm: 30, Final: 40 } }],
          }),
        request(app)
          .post('/api/classroom/attendance')
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3)
          .send({
            classId: IDS.b3Class,
            date: new Date().toISOString().slice(0, 10),
            records: [{ student: IDS.b3Student, status: 'Absent' }],
          }),
        request(app)
          .post('/api/classroom/sections')
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3)
          .send({ classId: IDS.b3Class, name: 'HACK' }),
        request(app)
          .delete(`/api/classroom/classes/${IDS.b3EmptyClass}`)
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3),
        request(app)
          .delete(`/api/assignments/homeroom/${IDS.b3Class}`)
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3),
        request(app)
          .delete(`/api/classroom/classes/${IDS.b3ForceClass}/force`)
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3),
        request(app)
          .put(`/api/classroom/classes/${IDS.b3Class}`)
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3)
          .send({ name: 'Grade 11' }),
        request(app)
          .put(`/api/classroom/sections/detail/${IDS.b3Section}`)
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3)
          .send({ name: 'Z' }),
        request(app)
          .delete(`/api/classroom/sections/detail/${IDS.b3EmptySection}`)
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3),
        request(app)
          .put(`/api/classroom/sections/detail/${IDS.b3Section}/students`)
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3)
          .send({ studentIds: [] }),
        request(app)
          .post('/api/classroom/class-subjects')
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3)
          .send({ classId: IDS.b3Class, subjectId: IDS.b3ExtraSubject }),
        request(app)
          .delete(`/api/classroom/class-subjects/${IDS.b3Class}/${IDS.b3Subject}`)
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3),
        request(app)
          .put(`/api/classroom/class-subjects/${IDS.b3Class}/${IDS.b3Subject}/teacher`)
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3)
          .send({ teacherId: IDS.b3FreeTeacher }),
        request(app)
          .delete(`/api/assignments/${IDS.b3SubjAssign}`)
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3),
        request(app)
          .delete(`/api/timetables/${IDS.b3Timetable}`)
          .set('Cookie', [branch1Cookie])
          .set('X-Branch-Id', IDS.branch3),
      ];

      const responses = await Promise.all(requests);
      responses.forEach((res) => {
        expect(res.statusCode).toBe(403);
      });

      expect(snapshotStore()).toBe(before);
    });
  });

  // ── Test 3: Reverse Branch Authorization (Branch 3) ──────────────────────────
  describe('Test 3: Reverse Branch Authorization (Branch 3 BranchAdmin)', () => {
    it('allows Branch 3 BranchAdmin to modify Branch 3 resources and blocks Branch 1 resources with 403', async () => {
      const okGrade = await request(app)
        .post('/api/classroom/grades')
        .set('Cookie', [branch3Cookie])
        .send({
          classId: IDS.b3Class,
          subject: 'Physics',
          gradesData: [{ student: IDS.b3Student, marks: { Quiz: 9, Assignment: 18, Midterm: 27, Final: 36 } }],
        });
      expect(okGrade.statusCode).toBe(200);

      const okDel = await request(app)
        .delete(`/api/classroom/classes/${IDS.b3EmptyClass}`)
        .set('Cookie', [branch3Cookie]);
      expect(okDel.statusCode).toBe(200);

      const beforeB1 = snapshotStore();
      const deniedB1 = await request(app)
        .delete(`/api/assignments/homeroom/${IDS.b1Class}`)
        .set('Cookie', [branch3Cookie]);
      expect(deniedB1.statusCode).toBe(403);
      expect(snapshotStore()).toBe(beforeB1);
    });
  });

  // ── Test 4: SuperAdmin Compatibility ─────────────────────────────────────────
  describe('Test 4: SuperAdmin Cross-Branch & Historical Compatibility', () => {
    it('preserves SuperAdmin access across Branch 1 and Branch 3 even when X-Branch-Id header is active', async () => {
      const b3WithB1Header = await request(app)
        .post('/api/classroom/sections')
        .set('Cookie', [superAdminCookie])
        .set('X-Branch-Id', IDS.branch1)
        .send({ classId: IDS.b3Class, name: 'SA' });
      expect(b3WithB1Header.statusCode).toBe(201);

      const b3Force = await request(app)
        .delete(`/api/classroom/classes/${IDS.b3ForceClass}/force`)
        .set('Cookie', [superAdminCookie])
        .set('X-Branch-Id', IDS.branch1);
      expect(b3Force.statusCode).toBe(200);

      const b1Homeroom = await request(app)
        .delete(`/api/assignments/homeroom/${IDS.b1Class}`)
        .set('Cookie', [superAdminCookie])
        .set('X-Branch-Id', IDS.branch3);
      expect(b1Homeroom.statusCode).toBe(200);
    });

    it('allows SuperAdmin historical grade edit for a transferred student enrolled in an archived Branch 1 class', async () => {
      const histRes = await request(app)
        .post('/api/classroom/grades')
        .set('Cookie', [superAdminCookie])
        .set('X-Modification-Reason', 'Audit correction for transferred student')
        .send({
          classId: IDS.b1ArchivedClass,
          subject: 'Math',
          academicYearId: IDS.archivedYear,
          semesterId: IDS.archivedSem1,
          gradesData: [{ student: IDS.transferredStudent, marks: { Quiz: 9, Assignment: 19, Midterm: 28, Final: 38 } }],
        });
      expect(histRes.statusCode).toBe(200);
      expect(histRes.body.results).toHaveLength(1);
    });
  });

  // ── Test 5: SchoolAdmin Compatibility ────────────────────────────────────────
  describe('Test 5: SchoolAdmin Compatibility', () => {
    it('allows school-wide mutations without X-Branch-Id, and scopes to X-Branch-Id when explicitly set', async () => {
      const b1Res = await request(app)
        .post('/api/classroom/sections')
        .set('Cookie', [schoolAdminCookie])
        .send({ classId: IDS.b1Class, name: 'S1' });
      expect(b1Res.statusCode).toBe(201);

      const b3Res = await request(app)
        .post('/api/classroom/sections')
        .set('Cookie', [schoolAdminCookie])
        .send({ classId: IDS.b3Class, name: 'S3' });
      expect(b3Res.statusCode).toBe(201);

      // Explicitly scoped via X-Branch-Id to Branch 1: Branch 3 must be 403, Branch 1 succeeds
      const scopedDenied = await request(app)
        .delete(`/api/timetables/${IDS.b3Timetable}`)
        .set('Cookie', [schoolAdminCookie])
        .set('X-Branch-Id', IDS.branch1);
      expect(scopedDenied.statusCode).toBe(403);

      const scopedOk = await request(app)
        .delete(`/api/timetables/${IDS.b1Timetable}`)
        .set('Cookie', [schoolAdminCookie])
        .set('X-Branch-Id', IDS.branch1);
      expect(scopedOk.statusCode).toBe(200);
    });
  });

  // ── Test 6: Teacher Compatibility ────────────────────────────────────────────
  describe('Test 6: Teacher Authorization & Compatibility', () => {
    it('allows assigned SubjectTeacher and ClassSubject teacher, and legacy teacher without branchId in JWT', async () => {
      const subjGrade = await request(app)
        .post('/api/classroom/grades')
        .set('Cookie', [b1TeacherCookie])
        .send({
          classId: IDS.b1Class,
          subject: 'Math',
          gradesData: [{ student: IDS.b1Student, marks: { Quiz: 8, Assignment: 15, Midterm: 24, Final: 33 } }],
        });
      expect(subjGrade.statusCode).toBe(200);

      const classSubjGrade = await request(app)
        .post('/api/classroom/grades')
        .set('Cookie', [b1ClassSubjTeacherCookie])
        .send({
          classId: IDS.b1Class,
          subject: 'Biology',
          gradesData: [{ student: IDS.b1Student, marks: { Quiz: 7, Assignment: 15, Midterm: 25, Final: 30 } }],
        });
      expect(classSubjGrade.statusCode).toBe(200);

      const legacyTeacherAtt = await request(app)
        .post('/api/classroom/attendance')
        .set('Cookie', [b1LegacyNoBranchTeacherCookie])
        .send({
          classId: IDS.b1Class,
          date: new Date().toISOString().slice(0, 10),
          records: [{ student: IDS.b1Student, status: 'Present' }],
        });
      expect([200, 201]).toContain(legacyTeacherAtt.statusCode);
    });

    it('prevents Teacher from bypassing classId check via isTeacherAssignedToStudents with another classId', async () => {
      const before = snapshotStore();
      const res = await request(app)
        .post('/api/classroom/grades')
        .set('Cookie', [b1TeacherCookie])
        .send({
          classId: IDS.b3Class,
          subject: 'Physics',
          gradesData: [{ student: IDS.b1Student, marks: { Quiz: 10, Assignment: 20, Midterm: 30, Final: 40 } }],
        });
      expect(res.statusCode).toBe(403);
      expect(snapshotStore()).toBe(before);
    });

    it('rejects non-existent classId with 404 for Teacher without creating a Default class', async () => {
      const before = snapshotStore();
      const res = await request(app)
        .post('/api/classroom/attendance')
        .set('Cookie', [b1TeacherCookie])
        .send({
          classId: IDS.nonExistent,
          date: new Date().toISOString().slice(0, 10),
          records: [{ student: IDS.b1Student, status: 'Present' }],
        });
      expect(res.statusCode).toBe(404);
      expect(store.classes.some((c) => c.name === 'Default')).toBe(false);
      expect(snapshotStore()).toBe(before);
    });
  });

  // ── Test 7: Manipulated / Non-existent Resource IDs ──────────────────────────
  describe('Test 7: Manipulated & Non-Existent Resource IDs', () => {
    it('returns 404 for non-existent IDs and creates no Default class or unintended records', async () => {
      const before = snapshotStore();

      const checks = await Promise.all([
        request(app).post('/api/classroom/grades').set('Cookie', [branch1Cookie]).send({
          classId: IDS.nonExistent,
          subject: 'Math',
          gradesData: [{ student: IDS.b1Student, marks: { Quiz: 5 } }],
        }),
        request(app).post('/api/classroom/attendance').set('Cookie', [branch1Cookie]).send({
          classId: IDS.nonExistent,
          date: new Date().toISOString().slice(0, 10),
          records: [{ student: IDS.b1Student, status: 'Present' }],
        }),
        request(app).post('/api/classroom/sections').set('Cookie', [branch1Cookie]).send({ classId: IDS.nonExistent, name: 'X' }),
        request(app).delete(`/api/classroom/classes/${IDS.nonExistent}`).set('Cookie', [branch1Cookie]),
        request(app).delete(`/api/assignments/homeroom/${IDS.nonExistent}`).set('Cookie', [branch1Cookie]),
        request(app).delete(`/api/assignments/${IDS.nonExistent}`).set('Cookie', [branch1Cookie]),
        request(app).delete(`/api/timetables/${IDS.nonExistent}`).set('Cookie', [branch1Cookie]),
      ]);

      checks.forEach((res) => expect(res.statusCode).toBe(404));
      expect(store.classes.some((c) => c.name === 'Default')).toBe(false);
      expect(snapshotStore()).toBe(before);
    });
  });

  // ── Test 8: Mismatched Relationships & Partial-Write Prevention ──────────────
  describe('Test 8: Mismatched Relationships & Partial-Write Prevention', () => {
    it('rejects Branch 1 class + [Branch 1 student, Branch 3 student] batch in POST /grades with zero partial writes', async () => {
      const before = snapshotStore();
      const res = await request(app)
        .post('/api/classroom/grades')
        .set('Cookie', [branch1Cookie])
        .send({
          classId: IDS.b1Class,
          subject: 'Math',
          gradesData: [
            { student: IDS.b1Student, marks: { Quiz: 9, Assignment: 19, Midterm: 28, Final: 38 } },
            { student: IDS.b3Student, marks: { Quiz: 10, Assignment: 20, Midterm: 30, Final: 40 } },
          ],
        });
      expect(res.statusCode).toBe(403);
      expect(snapshotStore()).toBe(before);
    });

    it('rejects Branch 1 class + Branch 3 student in POST /attendance with zero records written', async () => {
      const before = snapshotStore();
      const res = await request(app)
        .post('/api/classroom/attendance')
        .set('Cookie', [branch1Cookie])
        .send({
          classId: IDS.b1Class,
          date: new Date().toISOString().slice(0, 10),
          records: [
            { student: IDS.b1Student, status: 'Present' },
            { student: IDS.b3Student, status: 'Present' },
          ],
        });
      expect(res.statusCode).toBe(403);
      expect(snapshotStore()).toBe(before);
    });

    it('rejects Branch 1 section + Branch 3 student in PUT /sections/detail/:sectionId/students', async () => {
      const before = snapshotStore();
      const res = await request(app)
        .put(`/api/classroom/sections/detail/${IDS.b1Section}/students`)
        .set('Cookie', [branch1Cookie])
        .send({ studentIds: [IDS.b1Student, IDS.b3Student] });
      expect(res.statusCode).toBe(403);
      expect(snapshotStore()).toBe(before);
    });

    it('rejects Branch 1 class + Branch 3 teacher across class, section, and class-subject endpoints', async () => {
      const before = snapshotStore();

      const createCls = await request(app)
        .post('/api/classroom/classes')
        .set('Cookie', [branch1Cookie])
        .send({ name: 'Grade 8', teacherId: IDS.b3FreeTeacher });
      expect(createCls.statusCode).toBe(403);

      const updCls = await request(app)
        .put(`/api/classroom/classes/${IDS.b1EmptyClass}`)
        .set('Cookie', [branch1Cookie])
        .send({ teacherId: IDS.b3FreeTeacher });
      expect(updCls.statusCode).toBe(403);

      const updSec = await request(app)
        .put(`/api/classroom/sections/detail/${IDS.b1EmptySection}`)
        .set('Cookie', [branch1Cookie])
        .send({ homeroomTeacherId: IDS.b3FreeTeacher });
      expect(updSec.statusCode).toBe(403);

      const addCs = await request(app)
        .post('/api/classroom/class-subjects')
        .set('Cookie', [branch1Cookie])
        .send({ classId: IDS.b1Class, subjectId: IDS.globalSubject, teacherId: IDS.b3FreeTeacher });
      expect(addCs.statusCode).toBe(403);

      const updCs = await request(app)
        .put(`/api/classroom/class-subjects/${IDS.b1Class}/${IDS.b1Subject}/teacher`)
        .set('Cookie', [branch1Cookie])
        .send({ teacherId: IDS.b3FreeTeacher });
      expect(updCs.statusCode).toBe(403);

      expect(snapshotStore()).toBe(before);
    });

    it('rejects Branch 1 class + Branch 3 subject, and Branch 1 Grade 10 class + Branch 1 Grade 9 student', async () => {
      const before = snapshotStore();

      const badSubj = await request(app)
        .post('/api/classroom/class-subjects')
        .set('Cookie', [branch1Cookie])
        .send({ classId: IDS.b1Class, subjectId: IDS.b3Subject });
      expect(badSubj.statusCode).toBe(403);

      const badGradeStudent = await request(app)
        .post('/api/classroom/grades')
        .set('Cookie', [branch1Cookie])
        .send({
          classId: IDS.b1Class,
          subject: 'Math',
          gradesData: [{ student: IDS.b1Grade9Student, marks: { Quiz: 8 } }],
        });
      expect(badGradeStudent.statusCode).toBe(400);

      const unenrolledSameGrade = await request(app)
        .post('/api/classroom/grades')
        .set('Cookie', [branch1Cookie])
        .send({
          classId: IDS.b1Class,
          subject: 'Math',
          gradesData: [{ student: IDS.b1UnenrolledSameGradeStudent, marks: { Quiz: 8 } }],
        });
      expect(unenrolledSameGrade.statusCode).toBe(400);

      expect(snapshotStore()).toBe(before);
    });
  });

  // ── Test 9: Missing Branch Assignment Fails Closed ───────────────────────────
  describe('Test 9: Missing Branch Assignment Fails Closed', () => {
    it('denies BranchAdmin or unscoped Admin with no branchId (403) across all mutation endpoints', async () => {
      const before = snapshotStore();

      for (const cookie of [missingBranchAdminCookie, unscopedAdminCookie]) {
        const res1 = await request(app)
          .post('/api/classroom/grades')
          .set('Cookie', [cookie])
          .send({
            classId: IDS.b1Class,
            subject: 'Math',
            gradesData: [{ student: IDS.b1Student, marks: { Quiz: 8 } }],
          });
        expect(res1.statusCode).toBe(403);

        const res2 = await request(app)
          .post('/api/classroom/classes')
          .set('Cookie', [cookie])
          .send({ name: 'Grade 8' });
        expect(res2.statusCode).toBe(403);

        const res3 = await request(app)
          .delete(`/api/classroom/classes/${IDS.b1EmptyClass}`)
          .set('Cookie', [cookie]);
        expect(res3.statusCode).toBe(403);

        const res4 = await request(app)
          .delete(`/api/assignments/homeroom/${IDS.b1Class}`)
          .set('Cookie', [cookie]);
        expect(res4.statusCode).toBe(403);

        const res5 = await request(app)
          .delete(`/api/timetables/${IDS.b1Timetable}`)
          .set('Cookie', [cookie]);
        expect(res5.statusCode).toBe(403);
      }

      expect(snapshotStore()).toBe(before);
    });
  });

  // ── Test 11: Report Cards, Attendance Register, Timetables, Student Promotion, Year-End ──
  describe('Test 11: Extended Academic Record Endpoints Cross-Branch Authorization', () => {
    it('blocks Branch 1 BranchAdmin from tampering with or reading Branch 3 report cards, attendance register, timetable updates, promotions, and year-end ops', async () => {
      const before = snapshotStore();

      const deniedRequests = [
        request(app).post('/api/report-cards/submit-to-admin').set('Cookie', [branch1Cookie]).send({ reportCardIds: ['rc-b3-1'] }),
        request(app).patch('/api/report-cards/rc-b3-1/publish').set('Cookie', [branch1Cookie]).send({ published: true }),
        request(app).patch('/api/report-cards/rc-b3-1/comments').set('Cookie', [branch1Cookie]).send({ comments: 'Tampered' }),
        request(app).patch('/api/report-cards/rc-b3-1/homeroom-review').set('Cookie', [branch1Cookie]).send({ conductGrade: 'F', promotionStatus: 'Not Promoted' }),
        request(app).patch('/api/report-cards/homeroom-review/upsert').set('Cookie', [branch1Cookie]).send({ studentId: IDS.b3Student, academicYearId: IDS.activeYear, semesterId: IDS.sem1, conductGrade: 'F' }),
        request(app).patch('/api/report-cards/rc-b3-1/promote').set('Cookie', [branch1Cookie]).send({ promotionStatus: 'Not Promoted' }),
        request(app).put(`/api/report-cards/full/${IDS.b3Student}/${IDS.activeYear}`).set('Cookie', [branch1Cookie]).send({ promotionStatus: 'Not Promoted', published: true }),
        request(app).get(`/api/report-cards/${IDS.b3Student}/${IDS.activeYear}?semesterId=${IDS.sem1}`).set('Cookie', [branch1Cookie]),
        request(app).get(`/api/report-cards/class/${IDS.b3Class}/${IDS.activeYear}?semesterId=${IDS.sem1}`).set('Cookie', [branch1Cookie]),
        request(app).get(`/api/report-cards/full/${IDS.b3Student}/${IDS.activeYear}`).set('Cookie', [branch1Cookie]),
        request(app).get(`/api/classroom/attendance/register?classId=${IDS.b3Class}&startDate=2026-12-01&endDate=2026-12-06`).set('Cookie', [branch1Cookie]),
        request(app).post('/api/timetables').set('Cookie', [branch1Cookie]).send({
          id: IDS.b3Timetable,
          academicYearId: IDS.activeYear,
          classId: IDS.b1Class,
          subjectId: IDS.b1Subject,
          dayOfWeek: 'Tuesday',
          startTime: '09:00',
          endTime: '10:00',
        }),
        request(app).post('/api/assignments').set('Cookie', [branch1Cookie]).send({
          teacherId: IDS.b1Teacher,
          classId: IDS.b1Class,
          subjectId: IDS.b3Subject,
          assignmentType: 'SubjectTeacher',
        }),
        request(app).post('/api/students/promote').set('Cookie', [branch1Cookie]).send({
          studentId: IDS.b3Student,
          nextGrade: 'Grade 11',
          nextAcademicYearId: IDS.archivedYear,
        }),
        request(app).post('/api/students/promote').set('Cookie', [branch1Cookie]).send({
          studentId: IDS.b1Student,
          nextGrade: 'Grade 11',
          nextAcademicYearId: IDS.archivedYear,
          sectionId: IDS.b3Section,
        }),
        request(app).post(`/api/academic-years/${IDS.activeYear}/archive-report-cards`).set('Cookie', [branch1Cookie]),
        request(app).post(`/api/academic-years/${IDS.activeYear}/promote-students`).set('Cookie', [branch1Cookie]).send({
          sourceAcademicYearId: IDS.archivedYear,
        }),
      ];

      const responses = await Promise.all(deniedRequests);
      responses.forEach((res) => {
        expect(res.statusCode).toBe(403);
      });

      expect(snapshotStore()).toBe(before);
    });

    it('scopes bulk report-card compile, publish, and unpublish to the BranchAdmin branch without touching Branch 3', async () => {
      const compileRes = await request(app)
        .post('/api/report-cards/compile')
        .set('Cookie', [branch1Cookie])
        .send({ academicYearId: IDS.activeYear, semesterId: IDS.sem1 });
      expect(compileRes.statusCode).toBe(200);

      const publishRes = await request(app)
        .post('/api/report-cards/publish')
        .set('Cookie', [branch1Cookie])
        .send({ academicYearId: IDS.activeYear, semesterId: IDS.sem1 });
      expect(publishRes.statusCode).toBe(200);

      const b1Card = store.reportCards.find((r) => r.id === 'rc-b1-1');
      const b3Card = store.reportCards.find((r) => r.id === 'rc-b3-1');
      expect(b1Card.published).toBe(true);
      expect(b3Card.published).toBe(false);
      expect(b3Card.workflowStatus).toBe('Draft');

      const unpublishRes = await request(app)
        .post('/api/report-cards/unpublish')
        .set('Cookie', [branch1Cookie])
        .send({ academicYearId: IDS.activeYear, semesterId: IDS.sem1 });
      expect(unpublishRes.statusCode).toBe(200);
      expect(b1Card.published).toBe(false);
      expect(b3Card.published).toBe(false);
    });

    it('allows Branch 1 BranchAdmin to manage Branch 1 report cards while denying unscoped admins (403)', async () => {
      const okUpdate = await request(app)
        .patch('/api/report-cards/rc-b1-1/comments')
        .set('Cookie', [branch1Cookie])
        .send({ comments: 'Great progress' });
      expect(okUpdate.statusCode).toBe(200);

      const deniedNoBranch = await request(app)
        .post('/api/report-cards/publish')
        .set('Cookie', [missingBranchAdminCookie])
        .send({ academicYearId: IDS.activeYear, semesterId: IDS.sem1 });
      expect(deniedNoBranch.statusCode).toBe(403);

      const deniedStudentPromoteNoBranch = await request(app)
        .post('/api/students/promote')
        .set('Cookie', [missingBranchAdminCookie])
        .send({
          studentId: IDS.b1Student,
          nextGrade: 'Grade 11',
          nextAcademicYearId: IDS.archivedYear,
        });
      expect(deniedStudentPromoteNoBranch.statusCode).toBe(403);
    });
  });
});
