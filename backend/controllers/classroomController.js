const prisma = require('../prisma');
const {
  getCachedJson,
  setCachedJson,
  delKey,
  shouldBypassCache,
} = require('../utils/cache');
const {
  classesKey,
  sectionsByClassKey,
  classroomOptionsKey,
} = require('../utils/classroomCacheKeys');

const { ensureHomeroomAssignmentAllowed, resolveClassHomeroomTeacherId } = require('../utils/homeroomGuard');
const { getAdminBranchScope, isBranchScopedAdmin, hasAdminBranchAccess, validateStudentsForClass } = require('../utils/branchAuth');
const { createClassSchema, updateClassSchema, saveGradesSchema, recordAttendanceSchema, parsePagination } = require('../utils/validation');
const { checkHistoricalAccess } = require('../utils/historicalCorrection');
const { compileClassReportCards } = require('./reportCardController');
const { GRADE_ORDER } = require('../utils/gradeOrder');

const { getActiveAcademicYear } = require('../utils/academicYear');
const { sendSafeError } = require('../utils/errorHandler');
const { bumpResourceVersion } = require('../utils/cacheVersions');

const invalidateClassroomsCache = async () => {
  // Bump Redis cache version before sending response so an immediate GET never reads stale cache
  try {
    await bumpResourceVersion('classrooms');
  } catch (cacheErr) {
    console.error('Failed to bump classrooms cache version:', cacheErr.message);
  }
};

const {
  resolveRequestedBranchId,
  validateTargetBranchAccess,
  resolveGradingStructure,
  resolveClassRegisteredSubjects,
  hasAnyFilledMark,
  isSubmissionWindowOpen,
} = require('../utils/gradingStructure');

const getSelectedYear = async (req, branchId = null) => {
  const superAdminYearHeader = req?.headers?.['x-super-admin-year-view-id'];
  if (req?.user?.role === 'SuperAdmin' && superAdminYearHeader) {
    if (req?.selectedAcademicYear?.id === superAdminYearHeader) {
      return req.selectedAcademicYear;
    }
    const year = await prisma.academicYear.findUnique({
      where: { id: superAdminYearHeader }
    });
    if (year) return year;
  }
  if (branchId) {
    return getActiveAcademicYear({ branchId });
  }
  if (req?.selectedAcademicYear) return req.selectedAcademicYear;
  return getActiveAcademicYear({ branchId });
};

/**
 * Resolves the consistent (academicYearId, semester) pair used by both grade
 * writes (saveGrades) and grade reads (getGrades, getClassGradeSummary, recallGrades).
 */
const resolveGradeContext = async (
  req,
  {
    branchId = null,
    classAcademicYearId = null,
    requestedYearId = null,
    requestedSemesterId = null,
  } = {},
) => {
  const superAdminYearHeader = req?.user?.role === 'SuperAdmin'
    ? req?.headers?.['x-super-admin-year-view-id']
    : null;

  let semester = null;
  if (requestedSemesterId) {
    semester = await prisma.semester.findUnique({
      where: { id: requestedSemesterId },
    });
  }

  let targetYearId = null;
  if (superAdminYearHeader) {
    const headerYear = await getSelectedYear(req, branchId);
    targetYearId = requestedYearId || headerYear?.id || null;
  } else if (requestedYearId) {
    targetYearId = requestedYearId;
  } else if (semester?.academicYearId) {
    targetYearId = semester.academicYearId;
  } else {
    const activeYear = await getSelectedYear(req, branchId);
    targetYearId = activeYear?.id || classAcademicYearId || null;
  }

  if (!semester && targetYearId) {
    semester = await prisma.semester.findFirst({
      where: {
        isActive: true,
        academicYearId: targetYearId,
      },
    }) || await prisma.semester.findFirst({
      where: { academicYearId: targetYearId },
      orderBy: { order: 'asc' },
    });
  }

  return { targetYearId, semester };
};

const cleanGradeName = (name) => {
  return String(name || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/grade|class/g, '');
};

// Single source of truth — matches GRADE_ORDER in utils/gradeOrder.js
const ALLOWED_CLASS_NAMES = GRADE_ORDER;


const getTeacherProfile = async (userId) => {
  return prisma.teacher.findUnique({
    where: { userId }
  });
};

const mapGradeToResponse = (grade) => ({
  _id: grade.id,
  student: grade.studentId,
  class: grade.classId,
  subject: grade.subject,
  teacher: grade.teacherId,
  // Use dynamic componentScores if present; fall back to legacy fixed fields for old records
  marks: grade.componentScores || {
    quiz: grade.quiz,
    assignment: grade.assignment,
    test: grade.test,
    midterm: grade.midterm,
    final: grade.final
  },
  submissionStatus: grade.submissionStatus,
  maxTotal: grade.maxTotal,
  total: grade.total,
  percentage: grade.percentage,
  createdAt: grade.createdAt,
  updatedAt: grade.updatedAt
});

const isTeacherAssignedToClass = async (teacherId, classId, subject = null) => {
  if (!classId) return false;

  const klass = await prisma.class.findUnique({
    where: { id: classId },
    select: { id: true, teacherId: true, academicYearId: true, subject: true }
  });
  if (!klass) return false;

  if (klass.teacherId && klass.teacherId === teacherId) return true;

  const yearFilter = klass.academicYearId
    ? { academicYearId: klass.academicYearId }
    : {};

  const assignment = await prisma.teacherAssignment.findFirst({
    where: {
      teacherId,
      classId,
      ...yearFilter,
      ...(klass.academicYearId ? {} : { academicYear: { isActive: true } })
    }
  });

  // HomeRoomTeacher has full access to the class regardless of subject
  if (assignment && assignment.assignmentType === 'HomeRoomTeacher') return true;

  // SubjectTeacher only has access if they're assigned to this class
  if (assignment && assignment.assignmentType === 'SubjectTeacher') {
    // If subject is specified, check if they teach that subject
    if (subject) {
      return assignment.subjectId === subject || klass.subject === subject;
    }
    return true;
  }

  const [homeroomSection, classSubject] = await Promise.all([
    prisma.section.findFirst({
      where: {
        classId,
        homeroomTeacherId: teacherId,
        ...yearFilter
      },
      select: { id: true }
    }),
    prisma.classSubject.findFirst({
      where: {
        classId,
        teacherId
      },
      select: { id: true }
    })
  ]);

  return Boolean(homeroomSection || classSubject);
};

const isTeacherAssignedToStudents = async (teacherId, studentIds = []) => {
  if (!studentIds.length) return false;

  // Get active academic year
  const activeYear = await prisma.academicYear.findFirst({
    where: { isActive: true }
  });

  const assignments = await prisma.teacherAssignment.findMany({
    where: { 
      teacherId,
      ...(activeYear ? { academicYearId: activeYear.id } : {})
    },
    include: {
      class: {
        include: {
          students: { select: { id: true } },
          sections: {
            where: activeYear ? { academicYearId: activeYear.id } : {},
            include: {
              enrollments: {
                where: { status: { in: ['Enrolled', 'Promoted', 'Repeated'] } },
                select: { studentId: true }
              }
            }
          }
        }
      }
    }
  });

  const allowed = new Set();
  assignments.forEach((assignment) => {
    // HomeRoomTeacher has access to all students in the class
    // SubjectTeacher has access to students in their assigned class
    (assignment.class?.students || []).forEach((student) => {
      if (student?.id) {
        allowed.add(student.id);
      }
    });
    // Also include students from section enrollments
    (assignment.class?.sections || []).forEach((section) => {
      (section.enrollments || []).forEach((enrollment) => {
        allowed.add(enrollment.studentId);
      });
    });
  });

  return studentIds.every((studentId) => allowed.has(studentId));
};

const resolveTeacherClass = async (teacherId, classId, studentIds = []) => {
  if (classId && classId !== 'General') {
    const klass = await prisma.class.findUnique({
      where: { id: classId }
    });
    if (klass) return klass;
  }

  const assignedClass = await prisma.class.findFirst({
    where: { teacherId }
  });
  if (assignedClass) return assignedClass;

  const defaultClass = await prisma.class.findFirst({
    where: { name: 'Default', teacherId, subject: 'General' }
  });

  if (defaultClass) {
    return prisma.class.update({
      where: { id: defaultClass.id },
      data: {
        students: {
          set: studentIds.map(id => ({ id }))
        }
      }
    });
  } else {
    const activeYear = await prisma.academicYear.findFirst({
      where: { isActive: true }
    });
    if (!activeYear) {
      throw new Error('No active academic year found to create a default class.');
    }
    return prisma.class.create({
      data: {
        name: 'Default',
        subject: 'General',
        teacher: teacherId ? { connect: { id: teacherId } } : undefined,
        academicYear: {
          connect: { id: activeYear.id }
        },
        students: {
          connect: studentIds.map(id => ({ id }))
        }
      }
    });
  }
};

// @desc    Get classroom options for grades/attendance screens
// @route   GET /api/classroom/options
// @access  Private (Teacher/Admin)
const getClassroomOptions = async (req, res) => {
  try {
    const isLean = req.query.lean === 'true';
    if (!isLean && !shouldBypassCache(req)) {
      const teacherId = req.user?._id || null;
      const cacheKey = classroomOptionsKey(req.branchFilter || {}, req.user?.role, teacherId);
      const cached = await getCachedJson(cacheKey);
      if (cached) return res.status(200).json(cached);
    }

    let where = { ...(req.branchFilter || {}) };
    const targetYear = await getSelectedYear(req);
    const targetYearId = targetYear?.id;
    // Filter by the selected academic year (from dropdown or active year)
    if (targetYearId) {
      where.academicYearId = targetYearId;
    }

    let teacherProfile = null;
    const assignedSectionIdsByClass = new Map();
    const classWideAssignmentClassIds = new Set();

    if (req.user.role !== 'Admin' && req.user.role !== 'SuperAdmin') {
      teacherProfile = await getTeacherProfile(req.user._id);
      if (!teacherProfile) {
        return res.status(404).json({ message: 'Teacher profile not found' });
      }

      const teacherAssignments = await prisma.teacherAssignment.findMany({
        where: {
          teacherId: teacherProfile.id,
          ...(targetYearId ? { academicYearId: targetYearId } : {})
        },
        select: { classId: true, sectionId: true }
      });

      teacherAssignments.forEach((a) => {
        if (!a.classId) return;
        if (a.sectionId) {
          if (!assignedSectionIdsByClass.has(a.classId)) assignedSectionIdsByClass.set(a.classId, new Set());
          assignedSectionIdsByClass.get(a.classId).add(a.sectionId);
        } else {
          classWideAssignmentClassIds.add(a.classId);
        }
      });

      where = {
        ...where,
        OR: [
          { teacherId: teacherProfile.id },
          { sections: { some: { homeroomTeacherId: teacherProfile.id } } },
          { assignments: { some: { teacherId: teacherProfile.id, ...(targetYearId ? { academicYearId: targetYearId } : {}) } } }
        ]
      };
    }

    const classes = isLean
      ? await prisma.class.findMany({
          where,
          select: {
            id: true,
            name: true,
            grade: true,
            subject: true,
            branchId: true,
            stream: true,
            teacherId: true,
            sections: {
              select: {
                id: true,
                name: true,
                homeroomTeacherId: true,
              },
              orderBy: { name: 'asc' },
            },
          },
          orderBy: { name: 'asc' },
        })
      : await prisma.class.findMany({
          where,
          include: {
            teacher: {
              include: {
                user: { select: { id: true, name: true, email: true } }
              }
            },
            students: {
              include: {
                user: { select: { id: true, name: true, email: true } }
              }
            },
            sections: {
              include: {
                enrollments: {
                  where: {
                    status: { in: ['Enrolled', 'Promoted', 'Repeated'] },
                    ...(targetYearId ? { academicYearId: targetYearId } : {})
                  },
                  include: {
                    student: {
                      include: {
                        user: { select: { id: true, name: true, email: true } }
                      }
                    }
                  }
                }
              }
            }
          },
          orderBy: { createdAt: 'desc' }
        });

    const responseClasses = classes.map(c => {
      const isClassWideTeacher = !teacherProfile || c.teacherId === teacherProfile.id || classWideAssignmentClassIds.has(c.id);
      const allowedSecIds = assignedSectionIdsByClass.get(c.id);
      const scopedSections = isClassWideTeacher
        ? (c.sections || [])
        : (c.sections || []).filter((s) =>
            s.homeroomTeacherId === teacherProfile.id || (allowedSecIds && allowedSecIds.has(s.id))
          );

      // Map student to section metadata
      const studentToSection = new Map();
      scopedSections.forEach(section => {
        (section.enrollments || []).forEach(e => {
          if (e.student) {
            studentToSection.set(e.student.id, {
              sectionId: section.id,
              sectionName: section.name
            });
          }
        });
      });

      // Prefer students from section enrollments; fall back to direct M2M only for class-wide access
      const enrolledStudents = scopedSections
        .flatMap(section => (section.enrollments || []).map(e => e.student).filter(Boolean));

      const source = enrolledStudents.length > 0 ? enrolledStudents : (isClassWideTeacher ? (c.students || []) : []);

      // De-duplicate by id
      const seen = new Set();
      const uniqueStudents = source
        .filter(s => s && !seen.has(s.id) && seen.add(s.id))
        .map(student => {
          const sec = studentToSection.get(student.id);
          return {
            ...student,
            _id: student.id,
            sectionId: sec?.sectionId || student.sectionId || null,
            sectionName: sec?.sectionName || student.sectionName || null,
            user: student.user ? { ...student.user, _id: student.user.id } : null
          };
        });

      const formattedSections = scopedSections.map(s => ({
        _id: s.id,
        id: s.id,
        name: s.name
      }));

      return {
        ...c,
        _id: c.id,
        sections: formattedSections,
        teacher: c.teacher ? {
          ...c.teacher,
          _id: c.teacher.id,
          user: c.teacher.user ? { ...c.teacher.user, _id: c.teacher.user.id } : null
        } : null,
        students: uniqueStudents
      };
    });

    const payload = { classes: responseClasses };

    if (!shouldBypassCache(req)) {
      const teacherId = req.user?._id || null;
      const cacheKey = classroomOptionsKey(req.branchFilter || {}, req.user?.role, teacherId);
      // Keep cache short since data changes frequently
      await setCachedJson(cacheKey, payload, 60);
    }

    res.status(200).json(payload);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const ensureTeacherAuthorization = async (req, classId, studentIds = []) => {
  if (req.user.role === 'Admin' || req.user.role === 'SuperAdmin') return { ok: true };

  const teacher = await getTeacherProfile(req.user._id);
  if (!teacher) {
    return { ok: false, status: 404, message: 'Teacher profile not found' };
  }

  if (classId && classId !== 'General') {
    const classAllowed = await isTeacherAssignedToClass(teacher.id, classId);
    if (classAllowed) return { ok: true, teacher };
    return { ok: false, status: 403, message: 'Access denied. Class is not assigned to this teacher.' };
  }

  const studentAllowed = await isTeacherAssignedToStudents(teacher.id, studentIds);
  if (studentAllowed) return { ok: true, teacher };

  return { ok: false, status: 403, message: 'Access denied. Students/classes are not assigned to this teacher.' };
};

// @desc    Record or update attendance for a class
// @route   POST /api/classroom/attendance
// @access  Private (Teacher/Admin)
const normalizeDateBounds = (value) => {
  const date = value ? new Date(value) : new Date();
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);

  const end = new Date(date);
  end.setHours(23, 59, 59, 999);

  return { date, start, end };
};

const getAttendanceResponse = (attendance) => ({
  _id: attendance.id,
  class: attendance.classId,
  date: attendance.date,
  recordedBy: attendance.recordedById,
  createdAt: attendance.createdAt,
  records: (attendance.records || []).map((r) => ({
    _id: r.id,
    student: r.studentId,
    status: r.status
  }))
});

// @desc    Record or update attendance for a class
// @route   POST /api/classroom/attendance
// @access  Private (Teacher/Admin)
const recordAttendance = async (req, res) => {
  try {
    const { classId, date, records } = recordAttendanceSchema.parse(req.body);
    const studentIds = (records || []).map((record) => record.student).filter(Boolean);

    const targetClass = await prisma.class.findUnique({
      where: { id: classId },
      select: { id: true, branchId: true, name: true, grade: true, stream: true, academicYearId: true }
    });

    if (!targetClass) {
      return res.status(404).json({ message: 'Class not found.' });
    }

    if (!hasAdminBranchAccess(req, targetClass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    const authorization = await ensureTeacherAuthorization(req, classId, studentIds);
    if (!authorization.ok) {
      return res.status(authorization.status).json({ message: authorization.message });
    }

    const { date: attendanceDate, start: dayStart, end: dayEnd } = normalizeDateBounds(date);
    const today = new Date();

    // Prevent future dates
    if (attendanceDate > today) {
      return res.status(400).json({ message: 'Cannot record attendance for a future date.' });
    }

    const activeYear = await prisma.academicYear.findFirst({
      where: { isActive: true, branchId: targetClass.branchId || undefined }
    }) || await prisma.academicYear.findFirst({
      where: { isActive: true }
    });

    const targetYearId = targetClass.academicYearId || activeYear?.id || null;
    const targetYear = targetYearId
      ? await prisma.academicYear.findUnique({ where: { id: targetYearId }, select: { isActive: true } })
      : null;
    const isHistoricalEdit = Boolean(targetYear && !targetYear.isActive && req.user?.role === 'SuperAdmin');

    const studentValidation = await validateStudentsForClass(prisma, {
      targetClass,
      targetYearId,
      studentIds,
      req,
      isHistoricalEdit
    });
    if (!studentValidation.ok) {
      return res.status(studentValidation.status).json({ message: studentValidation.message });
    }

    const existingAttendance = await prisma.attendance.findFirst({
      where: {
        classId: targetClass.id,
        date: {
          gte: dayStart,
          lte: dayEnd
        }
      },
      include: {
        records: true
      }
    });

    // Lock check (7 days limit or explicitly locked, overridden by explicit unlock)
    const diffTime = Math.abs(today - attendanceDate);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    const isLocked = (diffDays > 7 || (existingAttendance && existingAttendance.locked)) && (!existingAttendance || !existingAttendance.unlocked);

    if (isLocked && req.user.role !== 'SuperAdmin') {
      return res.status(403).json({ message: 'This attendance session is locked and cannot be modified. Only SuperAdmin can unlock it.' });
    }

    let attendance;

    if (existingAttendance) {

      attendance = await prisma.attendance.update({
        where: { id: existingAttendance.id },
        data: {
          date: attendanceDate,
          recordedById: req.user._id,
          academicYearId: activeYear?.id || existingAttendance.academicYearId || null,
          records: {
            deleteMany: {},
            create: records.map((record) => ({
              studentId: record.student,
              status: record.status
            }))
          }
        },
        include: {
          records: true
        }
      });

      return res.status(200).json({
        message: 'Attendance updated successfully',
        attendance: getAttendanceResponse(attendance)
      });
    }

    attendance = await prisma.attendance.create({
      data: {
        classId: targetClass.id,
        academicYearId: activeYear?.id || null,
        date: attendanceDate,
        recordedById: req.user._id,
        records: {
          create: records.map((record) => ({
            studentId: record.student,
            status: record.status
          }))
        }
      },
      include: {
        records: true
      }
    });

    res.status(201).json({
      message: 'Attendance recorded successfully',
      attendance: getAttendanceResponse(attendance)
    });
  } catch (error) {
    return sendSafeError(res, error, { context: 'recordAttendance' });
  }
};

const getAttendanceRegister = async (req, res) => {
  try {
    const { classId, startDate, endDate } = req.query;

    if (!classId || !startDate || !endDate) {
      return res.status(400).json({ message: 'classId, startDate, and endDate are required.' });
    }

    const start = new Date(startDate);
    start.setHours(0, 0, 0, 0);

    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return res.status(400).json({ message: 'Invalid date range supplied.' });
    }

    if (start > end) {
      return res.status(400).json({ message: 'startDate cannot be after endDate.' });
    }

    const targetClass = await prisma.class.findUnique({
      where: { id: classId },
      include: {
        students: {
          include: {
            user: { select: { name: true } }
          },
          orderBy: { studentId: 'asc' }
        }
      }
    });

    if (!targetClass) {
      return res.status(404).json({ message: 'Class not found.' });
    }

    if (!hasAdminBranchAccess(req, targetClass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    const authorization = await ensureTeacherAuthorization(req, classId);
    if (!authorization.ok) {
      return res.status(authorization.status).json({ message: authorization.message });
    }

    // Scope students to teacher's assigned sections when the teacher is section-assigned
    let registerStudents = targetClass.students || [];
    const requestedSectionId = req.query.sectionId || null;
    if (requestedSectionId) {
      const enrollments = await prisma.enrollment.findMany({
        where: {
          sectionId: requestedSectionId,
          section: { classId },
          status: { in: ['Enrolled', 'Promoted', 'Repeated'] }
        },
        include: {
          student: { include: { user: { select: { name: true } } } }
        },
        orderBy: { student: { studentId: 'asc' } }
      });
      registerStudents = enrollments.map((e) => e.student).filter(Boolean);
    } else if (req.user?.role === 'Teacher') {
      const teacher = await getTeacherProfile(req.user._id);
      if (teacher && targetClass.teacherId !== teacher.id) {
        const [hrSections, teacherAssignments] = await Promise.all([
          prisma.section.findMany({
            where: { classId, homeroomTeacherId: teacher.id },
            select: { id: true }
          }),
          prisma.teacherAssignment.findMany({
            where: { teacherId: teacher.id, classId },
            select: { sectionId: true }
          })
        ]);
        const hasClassWide = teacherAssignments.some((a) => !a.sectionId);
        if (!hasClassWide) {
          const allowedSectionIds = [...new Set([
            ...hrSections.map((s) => s.id),
            ...teacherAssignments.map((a) => a.sectionId).filter(Boolean)
          ])];
          if (allowedSectionIds.length > 0) {
            const enrollments = await prisma.enrollment.findMany({
              where: {
                sectionId: { in: allowedSectionIds },
                status: { in: ['Enrolled', 'Promoted', 'Repeated'] }
              },
              include: {
                student: { include: { user: { select: { name: true } } } }
              },
              orderBy: { student: { studentId: 'asc' } }
            });
            const seen = new Set();
            registerStudents = enrollments
              .map((e) => e.student)
              .filter((s) => s && !seen.has(s.id) && seen.add(s.id));
          }
        }
      }
    }

    const dates = [];
    for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
      dates.push(new Date(cursor));
    }

    const attendanceSessions = await prisma.attendance.findMany({
      where: {
        classId,
        date: {
          gte: start,
          lte: end
        }
      },
      include: {
        records: true
      },
      orderBy: { date: 'asc' }
    });

    const sessionByDate = new Map(
      attendanceSessions.map((session) => {
        const key = new Date(session.date).toISOString().slice(0, 10);
        return [key, session];
      })
    );

    const dateColumns = dates.map((entry) => {
      const iso = entry.toISOString().slice(0, 10);
      return {
        date: iso,
        day: entry.getDate(),
        weekday: entry.toLocaleDateString('en-US', { weekday: 'short' }),
        hasSession: sessionByDate.has(iso)
      };
    });

    const students = registerStudents.map((student) => {
      const marksByDate = {};
      let present = 0;
      let absent = 0;
      let late = 0;

      dateColumns.forEach((column) => {
        const session = sessionByDate.get(column.date);
        const record = session?.records?.find((item) => item.studentId === student.id);
        const shortStatus = record?.status === 'Present' ? 'P' : record?.status === 'Absent' ? 'A' : record?.status === 'Late' ? 'L' : '';

        if (shortStatus === 'P') present += 1;
        if (shortStatus === 'A') absent += 1;
        if (shortStatus === 'L') late += 1;

        marksByDate[column.date] = shortStatus;
      });

      return {
        id: student.id,
        name: student.user?.name || 'Student',
        studentId: student.studentId,
        grade: student.grade,
        marksByDate,
        totals: {
          present,
          absent,
          late
        }
      };
    });

    res.status(200).json({
      class: {
        id: targetClass.id,
        name: targetClass.name,
        subject: targetClass.subject || ''
      },
      period: {
        startDate: start.toISOString().slice(0, 10),
        endDate: end.toISOString().slice(0, 10)
      },
      dates: dateColumns,
      students
    });
  } catch (error) {
    console.error('Attendance Register Error:', error);
    return sendSafeError(res, error);
  }
};

// @desc    List attendance sessions (for SuperAdmin lock management)
// @route   GET /api/classroom/attendance
// @access  Private (Admin/SuperAdmin)
const getAttendanceSessions = async (req, res) => {
  try {
    const pagination = parsePagination(req.query, { defaultPage: 1, defaultLimit: 10 });
    if (pagination.error) {
      return res.status(400).json({ message: pagination.error });
    }
    const { page, limit, skip } = pagination;
    const { className, status } = req.query;

    // Build where clause with filters
    const where = {
      class: { ...(req.branchFilter || {}) }
    };

    // Add class name filter
    if (className) {
      where.class.name = {
        contains: className,
        mode: 'insensitive'
      };
    }

    // Add status filter (locked/open)
    if (status === 'locked' || status === 'open') {
      where.locked = status === 'locked';
    }

    const [sessions, total] = await Promise.all([
      prisma.attendance.findMany({
        where,
        include: {
          class: { select: { id: true, name: true, subject: true } },
          recordedBy: { select: { id: true, name: true } },
          _count: { select: { records: true } }
        },
        orderBy: { date: 'desc' },
        skip,
        take: limit
      }),
      prisma.attendance.count({
        where
      })
    ]);

    const response = sessions.map((s) => {
      const diffDays = Math.ceil(Math.abs(new Date() - new Date(s.date)) / (1000 * 60 * 60 * 24));
      const locked = (s.locked || diffDays > 7) && !s.unlocked;
      return {
        _id: s.id,
        className: s.class?.name || 'Unknown class',
        subject: s.class?.subject || '',
        date: s.date,
        recordedBy: s.recordedBy?.name || '—',
        recordCount: s._count?.records || 0,
        ageDays: diffDays,
        locked: locked
      };
    });

    res.status(200).json({
      data: response,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const unlockAttendance = async (req, res) => {
  try {
    const { id } = req.params;

    // Verify the session exists before attempting update
    const existing = await prisma.attendance.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ message: 'Attendance session not found. It may have been deleted.' });
    }

    const attendance = await prisma.attendance.update({
      where: { id },
      data: { locked: false, unlocked: true }
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(req.user._id, 'Unlock Attendance Session', id, `Unlocked attendance session on date: ${attendance.date}`);

    res.status(200).json({ message: 'Attendance session unlocked successfully.', attendance });
  } catch (error) {
    // Prisma "record not found" code
    if (error.code === 'P2025') {
      return res.status(404).json({ message: 'Attendance session not found.' });
    }
    return sendSafeError(res, error);
  }
};

// @desc    Bulk save/update grades (like a spreadsheet)
// @route   POST /api/classroom/grades
// @access  Private (Teacher/Admin)
const saveGrades = async (req, res) => {
  try {
    const { classId, subject, teacherId, gradesData, submitToHomeroom, academicYearId } = saveGradesSchema.parse(req.body);

    const studentIds = (gradesData || []).map((data) => data.student).filter(Boolean);

    const klass = await prisma.class.findUnique({
      where: { id: classId },
      select: { id: true, teacherId: true, branchId: true, name: true, grade: true, stream: true, academicYearId: true }
    });

    if (!klass) {
      return res.status(404).json({ message: 'Class not found.' });
    }

    if (!hasAdminBranchAccess(req, klass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    const authorization = await ensureTeacherAuthorization(req, classId, studentIds);
    if (!authorization.ok) {
      return res.status(authorization.status).json({ message: authorization.message });
    }

    const { targetYearId, semester: activeSemester } = await resolveGradeContext(req, {
      branchId: klass.branchId || null,
      classAcademicYearId: klass.academicYearId || null,
      requestedYearId: academicYearId || null,
      requestedSemesterId: req.body.semesterId || null,
    });

    if (!targetYearId) {
      return res.status(400).json({ message: 'Academic year context could not be resolved.' });
    }

    // Enforce historical access check
    const histCheck = await checkHistoricalAccess(req, targetYearId);
    if (!histCheck.ok) {
      return res.status(histCheck.status).json({ message: histCheck.message });
    }

    // SuperAdmin controls when teachers are allowed to publish grades to homeroom
    if (submitToHomeroom && !histCheck.reason && req.user?.role !== 'SuperAdmin') {
      const submissionOpen = await isSubmissionWindowOpen(prisma, 'gradeSubmissionOpen');
      if (!submissionOpen) {
        return res.status(403).json({
          message: 'Grade submission is currently closed by the Super Admin.',
          code: 'GRADE_SUBMISSION_CLOSED',
        });
      }
    }

    // Validate all submitted students belong to the target class / enrollment before any writes
    const studentValidation = await validateStudentsForClass(prisma, {
      targetClass: klass,
      targetYearId,
      studentIds,
      req,
      isHistoricalEdit: Boolean(histCheck.reason)
    });
    if (!studentValidation.ok) {
      return res.status(studentValidation.status).json({ message: studentValidation.message });
    }

    // Fetch active grading structure weights for the class's branch (falling back to school-wide default)
    const weights = (await resolveGradingStructure(prisma, {
      academicYearId: targetYearId,
      branchId: klass?.branchId || null,
    })) || {
      components: [
        { name: 'Quiz', weight: 10 },
        { name: 'Assignment', weight: 20 },
        { name: 'Midterm', weight: 30 },
        { name: 'Final', weight: 40 },
      ],
      passMark: 50,
    };

    // Resolve dynamic grading components (prefer new JSON field, fall back to legacy fixed fields)
    const gradingComponents = Array.isArray(weights.components) && weights.components.length > 0
      ? weights.components
      : [
          { name: 'Quiz', weight: weights.quizWeight ?? 10 },
          { name: 'Assignment', weight: weights.assignmentWeight ?? 20 },
          { name: 'Midterm', weight: weights.midtermWeight ?? 30 },
          { name: 'Final', weight: weights.finalWeight ?? 40 },
        ];

    // If submitting to homeroom, resolve the homeroom teachers for each student
    let studentSectionTeacherMap = new Map();
    let classHomeroomTeacherId = null;
    if (submitToHomeroom && !histCheck.reason) {
      classHomeroomTeacherId = await resolveClassHomeroomTeacherId(prisma, classId);

      const enrollments = await prisma.enrollment.findMany({
        where: {
          studentId: { in: studentIds },
          academicYearId: targetYearId || undefined,
          status: 'Enrolled',
          section: { classId }
        },
        select: {
          studentId: true,
          section: {
            select: { homeroomTeacherId: true }
          }
        }
      });

      studentSectionTeacherMap = new Map(
        enrollments.map(e => [e.studentId, e.section?.homeroomTeacherId])
      );

      // Verify that every student has a resolved homeroom teacher
      for (const studentId of studentIds) {
        const resolvedTeacherId = studentSectionTeacherMap.get(studentId) || classHomeroomTeacherId;
        if (!resolvedTeacherId) {
          return res.status(400).json({ message: 'No homeroom teacher assigned to one or more students\' sections or class. Cannot submit grades.' });
        }
      }
    }

    // Pre-validate every grade entry before performing any database writes
    const knownComponentNames = new Set(gradingComponents.map((c) => c.name));
    const legacyMarkKeys = new Set(['quiz', 'assignment', 'test', 'midterm', 'final']);
    const preparedGrades = [];
    for (let data of gradesData) {
      const marks = data.marks || {};

      const unknownNonZeroKeys = Object.entries(marks)
        .filter(([key, val]) =>
          !knownComponentNames.has(key) &&
          !legacyMarkKeys.has(key) &&
          val !== null &&
          val !== undefined &&
          Number(val) !== 0
        )
        .map(([key]) => key);

      if (unknownNonZeroKeys.length > 0) {
        return res.status(400).json({
          message: `Grade components (${unknownNonZeroKeys.join(', ')}) do not match the active grading structure (${gradingComponents.map((c) => c.name).join(', ')}). Please refresh and try again.`,
          code: 'GRADING_STRUCTURE_MISMATCH',
        });
      }

      // Validate and score each dynamic component (preserve null for unfilled components)
      const componentScores = {};
      let total = 0;
      for (const comp of gradingComponents) {
        const raw = marks[comp.name];
        if (raw === null || raw === undefined || raw === '') {
          componentScores[comp.name] = null;
          continue;
        }
        const score = Number(raw);
        const maxScore = comp.weight; // The weight is also the max score for this component

        // Validate score is between 0 and max score for this component
        if (Number.isNaN(score) || score < 0 || score > maxScore) {
          return res.status(400).json({
            message: `${comp.name} score must be between 0 and ${maxScore}.`,
            field: comp.name,
            maxAllowed: maxScore,
            studentId: data.student
          });
        }
        // Store raw score directly
        componentScores[comp.name] = score;
        // Calculate total contribution: (score / maxScore) * weight
        const percentageForComponent = maxScore > 0 ? (score / maxScore) * 100 : 0;
        total += percentageForComponent * (comp.weight / 100);
      }

      // Legacy fixed fields for backward compatibility (preserve null when unfilled)
      const toNullableNum = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
      const quiz = toNullableNum(marks.quiz) ?? toNullableNum(componentScores['Quiz']);
      const assignment = toNullableNum(marks.assignment) ?? toNullableNum(componentScores['Assignment']);
      const midterm = toNullableNum(marks.midterm) ?? toNullableNum(componentScores['Midterm']);
      const final = toNullableNum(marks.final) ?? toNullableNum(componentScores['Final']) ?? toNullableNum(componentScores['Final Exam']);
      const test = toNullableNum(marks.test);

      const percentage = Number(total.toFixed(2));
      preparedGrades.push({
        studentId: data.student,
        componentScores,
        total,
        quiz,
        assignment,
        test,
        midterm,
        final,
        percentage
      });
    }

    // Bulk-fetch existing grades for all submitted students in one query
    const existingGrades = await prisma.grade.findMany({
      where: {
        studentId: { in: studentIds },
        classId,
        subject,
        ...(activeSemester?.id ? { semesterId: activeSemester.id } : {}),
      }
    });
    const existingGradeMap = new Map(existingGrades.map((g) => [g.studentId, g]));

    // Pre-fetch student names for historical audit logs in one query if needed
    const studentObjMap = new Map();
    if (histCheck.reason && studentIds.length > 0) {
      const students = await prisma.student.findMany({
        where: { id: { in: studentIds } },
        include: { user: { select: { name: true } } }
      });
      students.forEach((s) => studentObjMap.set(s.id, s));
    }

    // Write grades in bounded parallel chunks instead of sequential per-student round-trips
    const CHUNK_SIZE = 20;
    const savedGrades = [];
    const auditLogsToCreate = [];

    for (let i = 0; i < preparedGrades.length; i += CHUNK_SIZE) {
      const chunk = preparedGrades.slice(i, i + CHUNK_SIZE);
      const chunkSaved = await Promise.all(chunk.map(async (item) => {
        const { studentId: gradeStudentId, componentScores, total, quiz, assignment, test, midterm, final, percentage } = item;
        const existingGrade = existingGradeMap.get(gradeStudentId);
        const gradeData = {
          quiz,
          assignment,
          test,
          midterm,
          final,
          componentScores,   // dynamic scores stored as JSON
          total,
          percentage,
          teacherId: req.user._id,
          academicYearId: targetYearId || null,
          semesterId: activeSemester?.id || null,
          // Historical corrections are automatically approved to avoid workflow locks in archives
          ...(histCheck.reason ? { submissionStatus: 'ApprovedByHomeroom' } : {})
        };

        if (existingGrade) {
          // Do not overwrite already-submitted or approved grades during a draft save; require recall first
          if (
            !submitToHomeroom &&
            !histCheck.reason &&
            req.user?.role !== 'SuperAdmin' &&
            (existingGrade.submissionStatus === 'SubmittedToHomeroom' || existingGrade.submissionStatus === 'ApprovedByHomeroom')
          ) {
            return existingGrade;
          }

          if (histCheck.reason && (
            existingGrade.quiz !== quiz ||
            existingGrade.assignment !== assignment ||
            existingGrade.midterm !== midterm ||
            existingGrade.final !== final
          )) {
            const studentObj = studentObjMap.get(gradeStudentId);
            auditLogsToCreate.push({
              userId: req.user._id,
              action: 'Historical Grade Correction',
              affectedRecord: existingGrade.id,
              details: `Grade corrected for ${studentObj?.user?.name || 'Student'} (${studentObj?.studentId}) in ${subject}. Old total percentage: ${existingGrade.percentage}%, New: ${percentage}%`,
              branchId: klass?.branchId || null,
              metadata: {
                academicYearId: targetYearId,
                studentId: studentObj?.studentId,
                studentName: studentObj?.user?.name,
                subject,
                oldQuiz: existingGrade.quiz,
                newQuiz: quiz,
                oldAssignment: existingGrade.assignment,
                newAssignment: assignment,
                oldMidterm: existingGrade.midterm,
                newMidterm: midterm,
                oldFinal: existingGrade.final,
                newFinal: final,
                oldPercentage: existingGrade.percentage,
                newPercentage: percentage,
                reason: histCheck.reason
              }
            });
          }

          return prisma.grade.update({
            where: { id: existingGrade.id },
            data: gradeData
          });
        }

        return prisma.grade.create({
          data: {
            studentId: gradeStudentId,
            classId,
            subject,
            ...gradeData,
          }
        });
      }));
      savedGrades.push(...chunkSaved);
    }

    if (auditLogsToCreate.length > 0) {
      await prisma.auditLog.createMany({ data: auditLogsToCreate });
    }

    // Bulk-apply submission status via raw SQL grouped by homeroom teacher
    if (submitToHomeroom && !histCheck.reason && savedGrades.length > 0) {
      const now = new Date().toISOString();
      const byHomeroom = new Map();
      savedGrades.forEach((g) => {
        const tid = studentSectionTeacherMap.get(g.studentId) || classHomeroomTeacherId || null;
        if (!byHomeroom.has(tid)) byHomeroom.set(tid, []);
        byHomeroom.get(tid).push(g.id);
      });

      await Promise.all(Array.from(byHomeroom.entries()).map(([tid, ids]) => {
        const placeholders = ids.map((_, idx) => `$${idx + 3}`).join(', ');
        return prisma.$executeRawUnsafe(
          `UPDATE "Grade" SET "submissionStatus" = 'SubmittedToHomeroom', "submittedAt" = $1::timestamp, "submittedToId" = $2 WHERE id IN (${placeholders})`,
          now, tid, ...ids
        );
      }));

      savedGrades.forEach((g) => {
        g.submissionStatus = 'SubmittedToHomeroom';
        g.submittedAt = new Date(now);
        g.submittedToId = studentSectionTeacherMap.get(g.studentId) || classHomeroomTeacherId;
      });
    }

    const results = savedGrades.map(mapGradeToResponse);

    // Only recompile report cards when submitting to homeroom or making a historical correction
    // (skipping on Draft saves avoids heavy class-wide recalculation on every draft click)
    if (activeSemester?.id && (submitToHomeroom || histCheck.reason)) {
      await compileClassReportCards(targetYearId, activeSemester.id, classId, req.user._id, histCheck.reason);
    }

    await invalidateClassroomsCache();

    res.status(200).json({ message: submitToHomeroom ? 'Grades submitted to homeroom teacher successfully' : 'Grades saved successfully', results });
  } catch (error) {
    return sendSafeError(res, error, { context: 'saveGrades' });
  }
};

const recallGrades = async (req, res) => {
  try {
    const { classId, subject, semesterId, studentIds, reason } = req.body || {};
    const isAdminOrSuper = req.user?.role === 'Admin' || req.user?.role === 'SuperAdmin';
    if (!classId || (!isAdminOrSuper && !subject)) {
      return res.status(400).json({ message: isAdminOrSuper ? 'classId is required.' : 'classId and subject are required.' });
    }

    const klass = await prisma.class.findUnique({
      where: { id: classId },
      select: { id: true, branchId: true, name: true, academicYearId: true }
    });
    if (!klass) {
      return res.status(404).json({ message: 'Class not found.' });
    }
    if (!hasAdminBranchAccess(req, klass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    if (!isAdminOrSuper) {
      const authorization = await ensureTeacherAuthorization(req, classId, Array.isArray(studentIds) ? studentIds : []);
      if (!authorization.ok) {
        return res.status(authorization.status).json({ message: authorization.message });
      }
      const submissionOpen = await isSubmissionWindowOpen(prisma, 'gradeSubmissionOpen');
      if (!submissionOpen) {
        return res.status(403).json({
          message: 'Grade submission is currently closed by the Super Admin. Recall is unavailable.',
          code: 'GRADE_SUBMISSION_CLOSED',
        });
      }
    }

    const { targetYearId, semester: resolvedSemester } = await resolveGradeContext(req, {
      branchId: klass.branchId || null,
      classAcademicYearId: klass.academicYearId || null,
      requestedSemesterId: semesterId || null,
    });
    const resolvedSemesterId = resolvedSemester?.id || semesterId || null;

    const normalizedSubject = subject && subject !== 'ALL' ? subject : null;
    const baseWhere = {
      classId,
      ...(normalizedSubject ? { subject: normalizedSubject } : {}),
      ...(targetYearId ? { academicYearId: targetYearId } : {}),
      ...(resolvedSemesterId ? { semesterId: resolvedSemesterId } : {}),
      ...(Array.isArray(studentIds) && studentIds.length > 0 ? { studentId: { in: studentIds } } : {}),
    };

    const allowedStatuses = isAdminOrSuper
      ? ['SubmittedToHomeroom', 'ApprovedByHomeroom']
      : ['SubmittedToHomeroom'];

    const matchingGrades = await prisma.grade.findMany({
      where: baseWhere,
      select: { id: true, submissionStatus: true }
    });

    const recallIds = matchingGrades
      .filter((g) => allowedStatuses.includes(g.submissionStatus))
      .map((g) => g.id);

    if (recallIds.length === 0) {
      const hasApproved = matchingGrades.some((g) => g.submissionStatus === 'ApprovedByHomeroom');
      if (!isAdminOrSuper && hasApproved) {
        return res.status(409).json({
          message: 'These grades have already been approved by the Homeroom Teacher. Ask an Admin or Super Admin to recall them.'
        });
      }
      return res.status(400).json({ message: 'No submitted grades found to recall.' });
    }

    await prisma.grade.updateMany({
      where: { id: { in: recallIds } },
      data: {
        submissionStatus: 'Draft',
        submittedAt: null,
        submittedToId: null,
        ...(isAdminOrSuper ? { approvedAt: null, approvedById: null } : {}),
      }
    });

    try {
      const { logActivity } = require('../middleware/auditLogger');
      await logActivity(
        req.user._id,
        'Recall Grades',
        recallIds.join(','),
        `Recalled ${recallIds.length} ${normalizedSubject || 'All Subjects'} grade(s) in ${klass.name} back to Draft${reason ? `: ${reason}` : ''}`
      );
    } catch (auditErr) {
      console.error('Failed to log grade recall:', auditErr.message);
    }

    await invalidateClassroomsCache();

    return res.status(200).json({
      message: `Recalled ${recallIds.length} grade(s) back to Draft for editing.`,
      recalledCount: recallIds.length,
    });
  } catch (error) {
    return sendSafeError(res, error, { context: 'recallGrades' });
  }
};

// @desc    Get submitted grades for homeroom teacher review
// @route   GET /api/classroom/grades/submitted/:classId
// @access  Private (Homeroom Teacher)
const getSubmittedGradesForHomeroom = async (req, res) => {
  try {
    const { classId } = req.params;
    const { semesterId, sectionId } = req.query;

    const teacherProfile = await getTeacherProfile(req.user._id);
    if (!teacherProfile) {
      return res.status(404).json({ message: 'Teacher profile not found' });
    }

    // Verify user is the homeroom teacher for this class (either class-level or section-level)
    const [klass, homeroomAssignments, sections] = await Promise.all([
      prisma.class.findUnique({
        where: { id: classId },
        select: { teacherId: true }
      }),
      prisma.teacherAssignment.findMany({
        where: {
          classId,
          teacherId: teacherProfile.id,
          assignmentType: 'HomeRoomTeacher',
        },
        select: { id: true }
      }),
      prisma.section.findMany({
        where: {
          classId,
          homeroomTeacherId: teacherProfile.id
        },
        select: { id: true }
      }),
    ]);

    const isClassHomeroom = Boolean(
      (klass && klass.teacherId === teacherProfile.id) || homeroomAssignments.length > 0
    );

    if (!isClassHomeroom && sections.length === 0) {
      return res.status(403).json({ message: 'You are not the homeroom teacher for this class or any of its sections' });
    }

    const homeroomSectionIds = sections.map((s) => s.id).filter(Boolean);
    if (sectionId && !isClassHomeroom && !homeroomSectionIds.includes(sectionId)) {
      return res.status(403).json({ message: 'You are not the homeroom teacher for this section' });
    }

    // Return both pending (SubmittedToHomeroom) and already-approved (ApprovedByHomeroom) grades
    // so homeroom review stays populated after approval or branch-admin recall.
    const queryParams = [classId, teacherProfile.id];
    const clauses = [];

    if (semesterId) {
      clauses.push(`g."semesterId" = $${queryParams.length + 1}`);
      queryParams.push(semesterId);
    }

    if (sectionId) {
      clauses.push(`EXISTS (
        SELECT 1 FROM "Enrollment" e
        WHERE e."studentId" = g."studentId"
          AND e."sectionId" = $${queryParams.length + 1}
          AND e.status IN ('Enrolled', 'Promoted', 'Repeated')
      )`);
      queryParams.push(sectionId);
    } else if (!isClassHomeroom) {
      const secPlaceholders = homeroomSectionIds.map((id) => {
        queryParams.push(id);
        return `$${queryParams.length}`;
      }).join(', ');
      clauses.push(`(
        g."submittedToId" = $2
        OR g."approvedById" = $2
        OR EXISTS (
          SELECT 1 FROM "Enrollment" e
          WHERE e."studentId" = g."studentId"
            AND e."sectionId" IN (${secPlaceholders})
            AND e.status IN ('Enrolled', 'Promoted', 'Repeated')
        )
      )`);
    }

    const extraWhere = clauses.length > 0 ? `AND ${clauses.join(' AND ')}` : '';

    const grades = await prisma.$queryRawUnsafe(`
      SELECT
        g.id,
        g.subject,
        g.quiz,
        g.assignment,
        g.midterm,
        g.final,
        g.total,
        g.percentage,
        g."submissionStatus",
        g."submittedAt",
        g."submittedToId",
        g."classId",
        g."studentId",
        g."componentScores",
        s.id as student_id,
        s."studentId" as student_number,
        u.name as student_name,
        u.email as student_email
      FROM "Grade" g
      JOIN "Student" s ON s.id = g."studentId"
      JOIN "User" u ON u.id = s."userId"
      WHERE g."classId" = $1
        AND g."submissionStatus" IN ('SubmittedToHomeroom', 'ApprovedByHomeroom')
        ${extraWhere}
      ORDER BY g.subject ASC, u.name ASC
    `, ...queryParams);

    // Shape the response to match what HomeroomGradeReview.jsx expects
    const shaped = grades.map(g => ({
      id: g.id,
      subject: g.subject,
      quiz: g.quiz,
      assignment: g.assignment,
      midterm: g.midterm,
      final: g.final,
      total: g.total,
      percentage: g.percentage,
      submissionStatus: g.submissionStatus,
      submittedAt: g.submittedAt,
      componentScores: g.componentScores, // Include component scores with max marks info
      student: {
        id: g.student_id,
        studentId: g.student_number,
        user: {
          name: g.student_name,
          email: g.student_email,
        }
      }
    }));

    res.status(200).json(shaped);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Approve grades submitted to homeroom teacher
// @route   POST /api/classroom/grades/approve
// @access  Private (Homeroom Teacher)
const approveGrades = async (req, res) => {
  try {
    const { gradeIds } = req.body;

    if (!Array.isArray(gradeIds) || gradeIds.length === 0) {
      return res.status(400).json({ message: 'gradeIds array is required' });
    }

    const teacherProfile = await getTeacherProfile(req.user._id);
    if (!teacherProfile) {
      return res.status(404).json({ message: 'Teacher profile not found' });
    }

    // Verify all grades are pending homeroom approval and this teacher is authorized
    // (either direct submittedToId or homeroom teacher of the student's class/section)
    const placeholders = gradeIds.map((_, i) => `$${i + 1}`).join(', ');
    const teacherParamIdx = gradeIds.length + 1;
    const statusParamIdx = gradeIds.length + 2;
    const checkParams = [...gradeIds, teacherProfile.id, 'SubmittedToHomeroom'];
    const verifiedGrades = await prisma.$queryRawUnsafe(
      `SELECT DISTINCT g.id
       FROM "Grade" g
       JOIN "Class" c ON c.id = g."classId"
       WHERE g.id IN (${placeholders})
         AND g."submissionStatus" = $${statusParamIdx}
         AND (
           g."submittedToId" = $${teacherParamIdx}
           OR c."teacherId" = $${teacherParamIdx}
           OR EXISTS (
             SELECT 1 FROM "TeacherAssignment" ta
             WHERE ta."classId" = g."classId"
               AND ta."teacherId" = $${teacherParamIdx}
               AND ta."assignmentType" = 'HomeRoomTeacher'
           )
           OR EXISTS (
             SELECT 1 FROM "Enrollment" e
             JOIN "Section" sec ON sec.id = e."sectionId"
             WHERE e."studentId" = g."studentId"
               AND sec."classId" = g."classId"
               AND sec."homeroomTeacherId" = $${teacherParamIdx}
               AND e.status IN ('Enrolled', 'Promoted', 'Repeated')
           )
         )`,
      ...checkParams
    );

    if (verifiedGrades.length !== gradeIds.length) {
      return res.status(400).json({ message: 'Some grades are not submitted to you or already processed' });
    }

    // Approve via raw SQL
    const now = new Date().toISOString();
    await prisma.$executeRawUnsafe(
      `UPDATE "Grade" SET "submissionStatus" = 'ApprovedByHomeroom', "approvedAt" = $1::timestamp, "approvedById" = $2 WHERE id IN (${placeholders})`,
      now, teacherProfile.id, ...gradeIds
    );

    // Auto-recompile report cards for affected students
    try {
      const approvedGrades = await prisma.grade.findMany({
        where: { id: { in: gradeIds } },
        select: { studentId: true, academicYearId: true, semesterId: true }
      });
      if (approvedGrades.length > 0) {
        const studentIds = [...new Set(approvedGrades.map(g => g.studentId))];
        const academicYearId = approvedGrades[0].academicYearId;
        const semesterId = approvedGrades[0].semesterId;
        const { recompileReportCardsForStudents } = require('./reportCardController');
        if (recompileReportCardsForStudents) {
          await recompileReportCardsForStudents(academicYearId, semesterId, studentIds);
        }
      }
    } catch (recompileErr) {
      console.error('Failed to auto-recompile report cards on grade approval:', recompileErr);
    }

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(req.user._id, 'Approve Grades', gradeIds.join(','), `Approved ${gradeIds.length} grades`);

    await invalidateClassroomsCache();

    res.status(200).json({ message: `Successfully approved ${gradeIds.length} grades` });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const setGradingStructure = async (req, res) => {
  try {
    const { components, passMark } = req.body;

    // Validate dynamic components
    if (!Array.isArray(components) || components.length === 0) {
      return res.status(400).json({ message: 'At least one grading component is required.' });
    }
    const normalizedComponents = [];
    for (const comp of components) {
      if (!comp.name || typeof comp.name !== 'string' || !comp.name.trim()) {
        return res.status(400).json({ message: 'Each component must have a valid name.' });
      }
      const weight = Number(comp.weight);
      if (Number.isNaN(weight) || weight < 0 || weight > 100) {
        return res.status(400).json({ message: `Component "${comp.name}" has an invalid weight. Must be 0–100.` });
      }
      normalizedComponents.push({
        ...comp,
        name: comp.name.trim(),
        weight,
      });
    }
    const totalWeight = normalizedComponents.reduce((sum, c) => sum + c.weight, 0);
    if (Math.abs(totalWeight - 100) > 0.001) {
      return res.status(400).json({ message: `Component weights must sum to exactly 100%. Current total: ${totalWeight}%` });
    }

    const numericPassMark = Number(passMark ?? 50);
    if (Number.isNaN(numericPassMark) || numericPassMark < 0 || numericPassMark > 100) {
      return res.status(400).json({ message: 'Pass mark must be between 0 and 100.' });
    }

    const targetBranchId = await resolveRequestedBranchId(prisma, req, { allowBody: true });
    const canManageGlobal = req.user?.role === 'SuperAdmin' || req.user?.scopeType === 'SchoolAdmin';
    if (!canManageGlobal && !targetBranchId) {
      return res.status(403).json({ message: 'Access Denied. No branch is assigned to your account.' });
    }
    const branchCheck = await validateTargetBranchAccess(prisma, req, targetBranchId);
    if (!branchCheck.ok) {
      return res.status(branchCheck.status).json({ message: branchCheck.message });
    }

    // Resolve target academic year (respecting SuperAdmin/SchoolAdmin year view header if provided)
    const targetYear = await getSelectedYear(req, targetBranchId);
    if (!targetYear) {
      return res.status(400).json({ message: 'No active academic year found. Please set an active academic year first.' });
    }

    // Map first 4 components to legacy fixed fields for backward compatibility
    const legacyMap = {};
    const legacyFields = ['quizWeight', 'assignmentWeight', 'midtermWeight', 'finalWeight'];
    normalizedComponents.slice(0, 4).forEach((comp, i) => {
      legacyMap[legacyFields[i]] = comp.weight;
    });

    const structure = await prisma.$transaction(async (tx) => {
      await tx.gradingStructure.updateMany({
        where: {
          academicYearId: targetYear.id,
          branchId: targetBranchId,
        },
        data: { isActive: false },
      });

      const existingDefault = await tx.gradingStructure.findFirst({
        where: {
          academicYearId: targetYear.id,
          branchId: targetBranchId,
          levelId: null,
          name: 'Default',
        },
        orderBy: { createdAt: 'desc' },
      });

      const payload = {
        components: normalizedComponents,
        passMark: numericPassMark,
        isActive: true,
        quizWeight: legacyMap.quizWeight ?? 10,
        assignmentWeight: legacyMap.assignmentWeight ?? 20,
        midtermWeight: legacyMap.midtermWeight ?? 30,
        finalWeight: legacyMap.finalWeight ?? 40,
      };

      if (existingDefault) {
        return tx.gradingStructure.update({
          where: { id: existingDefault.id },
          data: payload,
        });
      }

      return tx.gradingStructure.create({
        data: {
          ...payload,
          branchId: targetBranchId,
          academicYearId: targetYear.id,
        },
      });
    });

    // Bump Redis cache version before sending response so an immediate GET never reads stale cache
    try {
      const { bumpResourceVersion } = require('../utils/cacheVersions');
      await bumpResourceVersion('classrooms');
    } catch (cacheErr) {
      console.error('Failed to bump classrooms cache version:', cacheErr.message);
    }

    const { logActivity } = require('../middleware/auditLogger');
    const summary = normalizedComponents.map(c => `${c.name}: ${c.weight}%`).join(', ');
    const scopeLabel = branchCheck.branch ? `branch "${branchCheck.branch.name}" (${branchCheck.branch.id})` : 'school-wide default';
    await logActivity(
      req.user._id,
      'Configure Grading Structure',
      structure.id,
      `Set dynamic components for ${scopeLabel}: [${summary}] — Pass mark: ${numericPassMark}%`
    );

    res.status(200).json({
      id: structure.id,
      branchId: structure.branchId ?? null,
      requestedBranchId: targetBranchId ?? null,
      isCustom: Boolean(targetBranchId),
      isInherited: false,
      components: structure.components,
      passMark: structure.passMark,
      isActive: structure.isActive,
      quizMaxMarks: 20,
      assignmentMaxMarks: 50,
      midtermMaxMarks: 100,
      finalMaxMarks: 100,
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getGradingStructure = async (req, res) => {
  try {
    let targetBranchId = await resolveRequestedBranchId(prisma, req);
    if (req.query?.classId && prisma.class?.findUnique) {
      const targetClass = await prisma.class.findUnique({
        where: { id: String(req.query.classId) },
        select: { branchId: true },
      });
      if (targetClass) {
        targetBranchId = targetClass.branchId ?? null;
      }
    }

    const branchCheck = await validateTargetBranchAccess(prisma, req, targetBranchId);
    if (!branchCheck.ok) {
      return res.status(branchCheck.status).json({ message: branchCheck.message });
    }

    // Resolve academic year consistently with grade reads/writes
    const requestedYearId = req.query?.academicYearId ? String(req.query.academicYearId) : null;
    let academicYearId = null;
    if (requestedYearId && prisma.academicYear?.findUnique) {
      const requestedYear = await prisma.academicYear.findUnique({
        where: { id: requestedYearId },
        select: { id: true, isActive: true },
      });
      if (requestedYear && (requestedYear.isActive || req.user?.role === 'SuperAdmin')) {
        academicYearId = requestedYear.id;
      }
    }
    if (!academicYearId) {
      const selectedYear = await getSelectedYear(req, targetBranchId);
      if (!selectedYear) {
        return res.status(400).json({ message: 'No active academic year found.' });
      }
      academicYearId = selectedYear.id;
    }

    const structure = await resolveGradingStructure(prisma, {
      academicYearId,
      branchId: targetBranchId,
    });

    const isCustom = Boolean(targetBranchId && structure && structure.branchId === targetBranchId);
    const isInherited = Boolean(targetBranchId && !isCustom);

    if (structure?.components && Array.isArray(structure.components) && structure.components.length > 0) {
      // Return dynamic format
      return res.status(200).json({
        branchId: structure.branchId ?? null,
        requestedBranchId: targetBranchId ?? null,
        isCustom,
        isInherited,
        components: structure.components,
        passMark: structure.passMark ?? 50,
        // Legacy fields kept for old client code
        quizWeight: structure.quizWeight,
        assignmentWeight: structure.assignmentWeight,
        midtermWeight: structure.midtermWeight,
        finalWeight: structure.finalWeight,
        // Max marks fields for display
        quizMaxMarks: structure.quizMaxMarks ?? 20,
        assignmentMaxMarks: structure.assignmentMaxMarks ?? 50,
        midtermMaxMarks: structure.midtermMaxMarks ?? 100,
        finalMaxMarks: structure.finalMaxMarks ?? 100,
      });
    }

    // Fall back: convert legacy fixed fields to component format
    const fallback = structure || { quizWeight: 10, assignmentWeight: 20, midtermWeight: 30, finalWeight: 40 };
    return res.status(200).json({
      branchId: structure?.branchId ?? null,
      requestedBranchId: targetBranchId ?? null,
      isCustom,
      isInherited,
      components: [
        { name: 'Quiz', weight: fallback.quizWeight ?? 10, maxMarks: structure?.quizMaxMarks ?? 20 },
        { name: 'Assignment', weight: fallback.assignmentWeight ?? 20, maxMarks: structure?.assignmentMaxMarks ?? 50 },
        { name: 'Midterm', weight: fallback.midtermWeight ?? 30, maxMarks: structure?.midtermMaxMarks ?? 100 },
        { name: 'Final', weight: fallback.finalWeight ?? 40, maxMarks: structure?.finalMaxMarks ?? 100 },
      ],
      passMark: fallback.passMark ?? 50,
      quizWeight: fallback.quizWeight ?? 10,
      assignmentWeight: fallback.assignmentWeight ?? 20,
      midtermWeight: fallback.midtermWeight ?? 30,
      finalWeight: fallback.finalWeight ?? 40,
      quizMaxMarks: structure?.quizMaxMarks ?? 20,
      assignmentMaxMarks: structure?.assignmentMaxMarks ?? 50,
      midtermMaxMarks: structure?.midtermMaxMarks ?? 100,
      finalMaxMarks: structure?.finalMaxMarks ?? 100,
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const resetBranchGradingStructure = async (req, res) => {
  try {
    const targetBranchId = await resolveRequestedBranchId(prisma, req, { allowBody: true });
    if (!targetBranchId) {
      const canManageGlobal = req.user?.role === 'SuperAdmin' || req.user?.scopeType === 'SchoolAdmin';
      return res.status(canManageGlobal ? 400 : 403).json({
        message: canManageGlobal
          ? 'A specific branchId is required to reset to the school-wide default.'
          : 'Access Denied. No branch is assigned to your account.',
      });
    }

    const branchCheck = await validateTargetBranchAccess(prisma, req, targetBranchId);
    if (!branchCheck.ok) {
      return res.status(branchCheck.status).json({ message: branchCheck.message });
    }

    const targetYear = await getSelectedYear(req, targetBranchId);
    if (!targetYear) {
      return res.status(400).json({ message: 'No active academic year found.' });
    }

    const result = await prisma.gradingStructure.updateMany({
      where: {
        academicYearId: targetYear.id,
        branchId: targetBranchId,
        isActive: true,
      },
      data: { isActive: false },
    });

    try {
      const { bumpResourceVersion } = require('../utils/cacheVersions');
      await bumpResourceVersion('classrooms');
    } catch (cacheErr) {
      console.error('Failed to bump classrooms cache version:', cacheErr.message);
    }

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(
      req.user._id,
      'Reset Branch Grading Structure',
      targetBranchId,
      `Reverted grading structure for branch "${branchCheck.branch.name}" to school-wide default (${result.count} custom record(s) deactivated)`
    );

    const fallbackStructure = await resolveGradingStructure(prisma, {
      academicYearId: targetYear.id,
      branchId: null,
    });

    return res.status(200).json({
      message: 'Branch grading structure reset to school-wide default.',
      branchId: fallbackStructure?.branchId ?? null,
      requestedBranchId: targetBranchId,
      isCustom: false,
      isInherited: true,
      components: Array.isArray(fallbackStructure?.components) && fallbackStructure.components.length > 0
        ? fallbackStructure.components
        : [
            { name: 'Quiz', weight: fallbackStructure?.quizWeight ?? 10 },
            { name: 'Assignment', weight: fallbackStructure?.assignmentWeight ?? 20 },
            { name: 'Midterm', weight: fallbackStructure?.midtermWeight ?? 30 },
            { name: 'Final', weight: fallbackStructure?.finalWeight ?? 40 },
          ],
      passMark: fallbackStructure?.passMark ?? 50,
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getGrades = async (req, res) => {
  try {
    const { classId, subject } = req.params;
    const normalizedSubject = String(subject || '').trim();
    const { semesterId, academicYearId } = req.query;

    const targetClass = await prisma.class.findUnique({
      where: { id: classId },
      select: { branchId: true, academicYearId: true }
    });
    if (!targetClass) {
      return res.status(404).json({ message: 'Class not found.' });
    }

    if (req.user.role === 'Admin') {
      if (req.branchFilter?.branchId && targetClass.branchId !== req.branchFilter.branchId) {
        return res.status(403).json({ message: 'Access denied. Class is not in your branch.' });
      }
    } else if (req.user.role !== 'Admin' && req.user.role !== 'SuperAdmin') {
      const teacher = await getTeacherProfile(req.user._id);
      if (!teacher) return res.status(404).json({ message: 'Teacher profile not found' });
      const allowed = await isTeacherAssignedToClass(teacher.id, classId);
      if (!allowed) {
        return res.status(403).json({ message: 'Access denied. This class is not assigned to you.' });
      }
    }

    const { targetYearId, semester } = await resolveGradeContext(req, {
      branchId: targetClass.branchId || null,
      classAcademicYearId: targetClass.academicYearId || null,
      requestedYearId: academicYearId || null,
      requestedSemesterId: semesterId || null,
    });

    // Build where clause — use the same resolved (academicYearId, semesterId) as saveGrades
    const where = { classId, subject: normalizedSubject };
    if (targetYearId) {
      where.academicYearId = targetYearId;
    }

    if (semester?.id) {
      where.semesterId = semester.id;
    } else if (semesterId) {
      where.semesterId = semesterId;
    }

    const grades = await prisma.grade.findMany({
      where,
      include: {
        student: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        },
        semester: { select: { id: true, name: true, order: true } },
      }
    });

    // Fetch submissionStatus for these grades via raw SQL (new columns not in generated client)
    const gradeIds = grades.map(g => g.id);
    let submissionStatusMap = {};
    if (gradeIds.length > 0) {
      const placeholders = gradeIds.map((_, i) => `$${i + 1}`).join(', ');
      const rawRows = await prisma.$queryRawUnsafe(
        `SELECT id, "submissionStatus" FROM "Grade" WHERE id IN (${placeholders})`,
        ...gradeIds
      );
      rawRows.forEach(r => { submissionStatusMap[r.id] = r.submissionStatus; });
    }

    const responseGrades = grades.map(g => {
      const mapped = mapGradeToResponse(g);
      mapped.submissionStatus = submissionStatusMap[g.id] || 'Draft';
      if (g.student) {
        mapped.student = {
          ...g.student,
          _id: g.student.id,
          user: g.student.user ? { ...g.student.user, _id: g.student.user.id } : null
        };
      }
      mapped.semester = g.semester || null;
      return mapped;
    });

    res.status(200).json(responseGrades);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getClassGradeSummary = async (req, res) => {
  try {
    const { classId } = req.params;
    const { semesterId } = req.query;

    const targetClass = await prisma.class.findUnique({
      where: { id: classId },
      select: { id: true, name: true, grade: true, branchId: true, academicYearId: true }
    });
    if (!targetClass) {
      return res.status(404).json({ message: 'Class not found.' });
    }

    if (req.user.role === 'Admin') {
      if (req.branchFilter?.branchId && targetClass.branchId !== req.branchFilter.branchId) {
        return res.status(403).json({ message: 'Access denied. Class is not in your branch.' });
      }
    } else if (req.user.role !== 'Admin' && req.user.role !== 'SuperAdmin') {
      const teacher = await getTeacherProfile(req.user._id);
      if (!teacher) return res.status(404).json({ message: 'Teacher profile not found' });
      const allowed = await isTeacherAssignedToClass(teacher.id, classId);
      if (!allowed) {
        return res.status(403).json({ message: 'Access denied. This class is not assigned to you.' });
      }
    }

    const { targetYearId, semester: resolvedSemesterDoc } = await resolveGradeContext(req, {
      branchId: targetClass.branchId || null,
      classAcademicYearId: targetClass.academicYearId || null,
      requestedSemesterId: semesterId || null,
    });
    const resolvedSemester = resolvedSemesterDoc
      ? { id: resolvedSemesterDoc.id, name: resolvedSemesterDoc.name, order: resolvedSemesterDoc.order }
      : null;

    const [grades, classRoster, registeredSubjects] = await Promise.all([
      prisma.grade.findMany({
        where: {
          classId,
          ...(targetYearId ? { academicYearId: targetYearId } : {}),
          ...(resolvedSemester?.id ? { semesterId: resolvedSemester.id } : {}),
        },
        select: {
          id: true,
          studentId: true,
          classId: true,
          subject: true,
          teacherId: true,
          quiz: true,
          assignment: true,
          test: true,
          midterm: true,
          final: true,
          componentScores: true,
          maxTotal: true,
          total: true,
          percentage: true,
          submissionStatus: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: [{ subject: 'asc' }],
      }),
      prisma.class.findUnique({
        where: { id: classId },
        select: {
          students: {
            select: {
              id: true,
              studentId: true,
              user: { select: { id: true, name: true } }
            }
          },
          sections: {
            select: {
              id: true,
              name: true,
              enrollments: {
                where: {
                  status: { in: ['Enrolled', 'Promoted', 'Repeated'] },
                  ...(targetYearId ? { academicYearId: targetYearId } : {})
                },
                select: {
                  student: {
                    select: {
                      id: true,
                      studentId: true,
                      user: { select: { id: true, name: true } }
                    }
                  }
                }
              }
            },
            orderBy: { name: 'asc' }
          }
        }
      }),
      resolveClassRegisteredSubjects(prisma, {
        classId,
        branchId: targetClass.branchId || null,
        gradeLevel: targetClass.grade || targetClass.name || '',
        className: targetClass.name || null,
        academicYearId: targetYearId || null,
      }),
    ]);

    const studentToSec = new Map();
    (classRoster?.sections || []).forEach((sec) => {
      (sec.enrollments || []).forEach((e) => {
        if (e.student) studentToSec.set(e.student.id, { sectionId: sec.id, sectionName: sec.name });
      });
    });
    const enrolledList = (classRoster?.sections || [])
      .flatMap((sec) => (sec.enrollments || []).map((e) => e.student).filter(Boolean));
    const rosterSource = enrolledList.length > 0 ? enrolledList : (classRoster?.students || []);
    const seenStudentIds = new Set();
    const slimStudents = rosterSource
      .filter((s) => s && !seenStudentIds.has(s.id) && seenStudentIds.add(s.id))
      .map((s) => {
        const sec = studentToSec.get(s.id);
        return {
          ...s,
          _id: s.id,
          sectionId: sec?.sectionId || null,
          sectionName: sec?.sectionName || null,
          user: s.user ? { ...s.user, _id: s.user.id } : null,
        };
      });

    // Combine registered class/grade/timetable subjects with any subjects present in grades
    const subjectDisplayByNorm = new Map();
    (registeredSubjects || []).forEach((s) => {
      const label = String(s.subjectName || '').trim();
      const norm = label.toLowerCase();
      if (label && !subjectDisplayByNorm.has(norm)) {
        subjectDisplayByNorm.set(norm, label);
      }
    });
    grades.forEach((g) => {
      const label = String(g.subject || 'General').trim();
      const norm = label.toLowerCase();
      if (label && !subjectDisplayByNorm.has(norm)) {
        subjectDisplayByNorm.set(norm, label);
      }
    });
    const subjects = Array.from(subjectDisplayByNorm.values()).sort((a, b) => a.localeCompare(b));

    const mappedGrades = grades.map((g) => {
      const mapped = mapGradeToResponse(g);
      const isGraded = hasAnyFilledMark(g);
      return {
        ...mapped,
        isGraded,
        total: isGraded ? mapped.total : null,
        percentage: isGraded ? mapped.percentage : null,
        semester: resolvedSemester,
      };
    });

    return res.status(200).json({
      semester: resolvedSemester,
      subjects,
      grades: mappedGrades,
      students: slimStudents,
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getStudentGrades = async (req, res) => {
  try {
    const { studentId } = req.params;
    const { semesterId, academicYearId } = req.query;

    // Authorization: SuperAdmin can see all, Admin only their branch, Teacher only their students
    if (req.user.role === 'Admin') {
      const student = await prisma.student.findUnique({
        where: { id: studentId },
        select: { branchId: true }
      });
      if (student && req.branchFilter?.branchId && student.branchId !== req.branchFilter.branchId) {
        return res.status(403).json({ message: 'Access denied. Student is not in your branch.' });
      }
    } else if (req.user.role === 'Teacher') {
      const teacher = await getTeacherProfile(req.user._id);
      if (!teacher) return res.status(404).json({ message: 'Teacher profile not found' });
      const allowed = await isTeacherAssignedToStudents(teacher.id, [studentId]);
      if (!allowed) {
        return res.status(403).json({ message: 'Access denied. This student is not assigned to you.' });
      }
    }

    // Build filter — semester scoping
    const where = { studentId };
    if (semesterId) {
      where.semesterId = semesterId;
    }
    const targetYearId = req.user.role === 'SuperAdmin'
      ? (academicYearId || req.selectedAcademicYear?.id || req.headers['x-super-admin-year-view-id'])
      : req.selectedAcademicYear?.id;
    if (targetYearId) {
      where.academicYearId = targetYearId;
    } else {
      const activeYear = await prisma.academicYear.findFirst({ where: { isActive: true } });
      if (activeYear) where.academicYearId = activeYear.id;
    }

    const grades = await prisma.grade.findMany({
      where,
      include: {
        class: {
          select: { id: true, name: true, subject: true, stream: true }
        },
        semester: { select: { id: true, name: true, order: true } },
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }]
    });

    const responseGrades = grades.map(g => {
      const mapped = mapGradeToResponse(g);
      const isGraded = hasAnyFilledMark(g);
      mapped.isGraded = isGraded;
      if (!isGraded) {
        mapped.total = null;
        mapped.percentage = null;
      }
      mapped.classRef = g.class ? {
        ...g.class,
        _id: g.class.id
      } : null;
      mapped.semester = g.semester || null;
      return mapped;
    });

    res.status(200).json(responseGrades);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getNextSectionLetter = (sectionNames = []) => {
  const usedLetters = new Set(
    sectionNames
      .map((sectionName) => String(sectionName || '').trim().toUpperCase())
      .filter(Boolean)
  );

  let code = 65; // A
  while (usedLetters.has(String.fromCharCode(code))) {
    code += 1;
  }

  return String.fromCharCode(code);
};

const createClass = async (req, res) => {
  try {
    const { name, teacherId, schedule, stream, subjectIds } = req.body;
    if (!name) {
      return res.status(400).json({ message: 'Class name is required.' });
    }

    const normalizedName = name.trim();

    if (!ALLOWED_CLASS_NAMES.includes(normalizedName)) {
      return res.status(400).json({
        message: `Invalid class name. Allowed classes are: ${ALLOWED_CLASS_NAMES.join(', ')}.`
      });
    }

    // Stream is only valid for Grade 11 and Grade 12
    const STREAM_GRADES = ['Grade 11', 'Grade 12'];
    const ALLOWED_STREAMS = ['Social', 'Natural'];

    if (stream) {
      if (!STREAM_GRADES.includes(normalizedName)) {
        return res.status(400).json({
          message: `Stream is only applicable for Grade 11 and Grade 12. "${normalizedName}" cannot have a stream.`
        });
      }
      if (!ALLOWED_STREAMS.includes(stream)) {
        return res.status(400).json({
          message: `Invalid stream "${stream}". Allowed streams are: ${ALLOWED_STREAMS.join(', ')}.`
        });
      }
    }

    if (STREAM_GRADES.includes(normalizedName) && !stream) {
      return res.status(400).json({
        message: `A stream is required for ${normalizedName}. Please specify "Social" or "Natural".`
      });
    }

    const branchScope = getAdminBranchScope(req);
    if (branchScope.scoped && (!branchScope.branchId || branchScope.branchId === '__none__')) {
      return res.status(403).json({ message: 'Access denied. Your account is not assigned to a valid branch.' });
    }

    const branchId = branchScope.scoped
      ? branchScope.branchId
      : (req.branchFilter?.branchId || req.body.branchId || null);

    // Get the active academic year
    const activeYear = await prisma.academicYear.findFirst({
      where: { isActive: true, branchId: branchId || undefined }
    }) || await prisma.academicYear.findFirst({
      where: { isActive: true }
    });

    if (!activeYear) {
      return res.status(400).json({ message: 'No active academic year found.' });
    }

    const existingClass = await prisma.class.findFirst({
      where: {
        name: {
          equals: normalizedName,
          mode: 'insensitive'
        },
        academicYearId: activeYear.id,
        stream: stream || null,
        ...(branchId ? { branchId } : (req.branchFilter || {}))
      }
    });

    if (existingClass) {
      return res.status(400).json({ message: `Class "${normalizedName}" already exists.` });
    }

    if (teacherId) {
      const teacher = await prisma.teacher.findUnique({
        where: { id: teacherId },
        select: { id: true, branchId: true }
      });
      if (!teacher) {
        return res.status(404).json({ message: 'Selected teacher was not found.' });
      }
      if (!hasAdminBranchAccess(req, teacher.branchId)) {
        return res.status(403).json({ message: 'Access denied. Teacher belongs to another branch.' });
      }
      if (branchId && teacher.branchId && teacher.branchId !== branchId) {
        return res.status(400).json({ message: 'Teacher belongs to a different branch than the target class.' });
      }

      const homeroomCheck = await ensureHomeroomAssignmentAllowed(prisma, { teacherId });

      if (!homeroomCheck.ok) {
        return res.status(400).json({ message: homeroomCheck.message });
      }
    }

    if (Array.isArray(subjectIds) && subjectIds.length > 0) {
      const uniqueSubjectIds = [...new Set(subjectIds.filter(Boolean))];
      const subjects = await prisma.subject.findMany({
        where: { id: { in: uniqueSubjectIds } },
        select: { id: true, branchId: true }
      });
      if (subjects.length !== uniqueSubjectIds.length) {
        return res.status(404).json({ message: 'One or more selected subjects were not found.' });
      }
      for (const subj of subjects) {
        if (subj.branchId && !hasAdminBranchAccess(req, subj.branchId)) {
          return res.status(403).json({ message: 'Access denied. Subject belongs to another branch.' });
        }
        if (branchId && subj.branchId && subj.branchId !== branchId) {
          return res.status(400).json({ message: 'One or more subjects belong to another branch.' });
        }
      }
    }

    const newClass = await prisma.class.create({
      data: {
        name: normalizedName,
        subject: 'General',
        schedule,
        stream,
        academicYear: {
          connect: { id: activeYear.id }
        },
        ...(branchId ? { branch: { connect: { id: branchId } } } : {}),
        ...(teacherId ? { teacher: { connect: { id: teacherId } } } : {}),
        ...(subjectIds && subjectIds.length > 0 ? {
          classSubjects: {
            create: subjectIds.map(subjectId => ({ subjectId }))
          }
        } : {})
      },
      include: {
        classSubjects: {
          include: {
            subject: true
          }
        }
      }
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(req.user._id, 'Create Class', newClass.id, `Created class: ${normalizedName}`);

    // Clear all classroom-related cache keys
    try {
      const branchFilter = req.branchFilter || {};
      await delKey(classesKey(branchFilter, activeYear.id));
      await delKey(classroomOptionsKey(branchFilter, req.user?.role, req.user?._id));
      console.log('[Cache Cleared] Classroom cache keys cleared after class creation');
    } catch (cacheError) {
      console.error('[Cache Error] Failed to clear classroom cache:', cacheError);
    }

    res.status(201).json(newClass);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getClasses = async (req, res) => {
  try {
    // Pass branchId so getSelectedYear resolves the correct active year for
    // this branch — consistent with how createClass resolves the year.
    const branchId = req.branchFilter?.branchId || null;
    const targetYear = await getSelectedYear(req, branchId);
    const targetYearId = targetYear?.id;

    // ── Lean mode ────────────────────────────────────────────────────────────
    // When ?lean=true, skip the expensive per-class resolveClassHomeroomTeacherId
    // queries (N×3 extra DB calls) and return only the fields needed for dropdowns
    // and simple listings: id, _id, name, stream, academicYearId.
    if (req.query.lean === 'true') {
      const branchFilterClause = {
        ...(req.branchFilter || {}),
        ...(targetYearId ? { academicYearId: targetYearId } : {}),
      };
      const classes = await prisma.class.findMany({
        where: branchFilterClause,
        select: { id: true, name: true, stream: true, academicYearId: true },
        orderBy: { name: 'asc' },
      });
      return res.status(200).json(classes.map((c) => ({ ...c, _id: c.id })));
    }

    if (!shouldBypassCache(req)) {
      const cacheKey = classesKey(req.branchFilter || {}, targetYearId);
      const cached = await getCachedJson(cacheKey);
      if (cached) return res.status(200).json(cached);
    }

    // Strict branch isolation + academic year isolation
    const branchFilterClause = {
      ...(req.branchFilter || {}),
      ...(targetYearId ? { academicYearId: targetYearId } : {}),
    };

    const classes = await prisma.class.findMany({
      where: branchFilterClause,
      include: {
        teacher: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        },
        sections: {
          include: {
            homeroomTeacher: {
              include: {
                user: { select: { id: true, name: true, email: true } }
              }
            }
          }
        }
      },
      orderBy: { name: 'asc' }
    });

    const responseClasses = await Promise.all(classes.map(async (klass) => {
      const resolvedTeacherId = await resolveClassHomeroomTeacherId(prisma, klass.id, { fallbackToClass: false });
      const resolvedTeacher = resolvedTeacherId
        ? await prisma.teacher.findUnique({
          where: { id: resolvedTeacherId },
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        })
        : null;

      return {
        ...klass,
        _id: klass.id,
        teacher: klass.teacher ? {
          ...klass.teacher,
          _id: klass.teacher.id,
          user: klass.teacher.user ? { ...klass.teacher.user, _id: klass.teacher.user.id } : null
        } : null,
        homeroomTeacher: resolvedTeacher ? {
          ...resolvedTeacher,
          _id: resolvedTeacher.id,
          user: resolvedTeacher.user ? { ...resolvedTeacher.user, _id: resolvedTeacher.user.id } : null
        } : null,
        sections: (klass.sections || []).map((section) => ({
          ...section,
          _id: section.id,
          homeroomTeacher: section.homeroomTeacher ? {
            ...section.homeroomTeacher,
            _id: section.homeroomTeacher.id,
            user: section.homeroomTeacher.user ? { ...section.homeroomTeacher.user, _id: section.homeroomTeacher.user.id } : null
          } : null
        }))
      };
    }));

    if (!shouldBypassCache(req)) {
      const cacheKey = classesKey(req.branchFilter || {}, targetYearId);
      await setCachedJson(cacheKey, responseClasses, 60);
    }

    res.status(200).json(responseClasses);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const updateClass = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, stream, teacherId } = updateClassSchema.parse(req.body);

    const existingClass = await prisma.class.findUnique({ where: { id } });
    if (!existingClass) {
      return res.status(404).json({ message: 'Class not found.' });
    }

    if (!hasAdminBranchAccess(req, existingClass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    const updateData = {};

    if (name !== undefined) {
      const normalizedName = name.trim();
      if (!ALLOWED_CLASS_NAMES.includes(normalizedName)) {
        return res.status(400).json({
          message: `Invalid class name. Allowed classes are: ${ALLOWED_CLASS_NAMES.join(', ')}.`
        });
      }
      // Check duplicate name (excluding self) within the same branch and academic year
      const duplicate = await prisma.class.findFirst({
        where: {
          name: { equals: normalizedName, mode: 'insensitive' },
          id: { not: id },
          academicYearId: existingClass.academicYearId,
          ...(existingClass.branchId ? { branchId: existingClass.branchId } : {})
        }
      });
      if (duplicate) {
        return res.status(400).json({ message: `Class "${normalizedName}" already exists.` });
      }
      updateData.name = normalizedName;
    }

    if (stream !== undefined) {
      updateData.stream = stream || null;
    }

    if (teacherId !== undefined) {
      if (teacherId) {
        const teacher = await prisma.teacher.findUnique({
          where: { id: teacherId },
          select: { id: true, branchId: true }
        });
        if (!teacher) {
          return res.status(404).json({ message: 'Selected teacher was not found.' });
        }
        if (!hasAdminBranchAccess(req, teacher.branchId)) {
          return res.status(403).json({ message: 'Access denied. Teacher belongs to another branch.' });
        }
        if (existingClass.branchId && teacher.branchId && teacher.branchId !== existingClass.branchId) {
          return res.status(400).json({ message: 'Teacher belongs to a different branch than the target class.' });
        }

        const homeroomCheck = await ensureHomeroomAssignmentAllowed(prisma, { teacherId, excludeClassId: id });
        if (!homeroomCheck.ok) {
          return res.status(400).json({ message: homeroomCheck.message });
        }
        updateData.teacher = { connect: { id: teacherId } };
      } else {
        updateData.teacher = { disconnect: true };
      }
    }

    const updatedClass = await prisma.class.update({
      where: { id },
      data: updateData
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(req.user._id, 'Update Class', id, `Updated class: ${updatedClass.name}`);

    res.status(200).json(updatedClass);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const deleteClass = async (req, res) => {
  try {
    const { id } = req.params;

    const existingClass = await prisma.class.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            students: true,
            attendances: true,
            grades: true,
            assignments: true,
            timetables: true
          }
        }
      }
    });

    if (!existingClass) {
      return res.status(404).json({ message: 'Class not found.' });
    }

    if (!hasAdminBranchAccess(req, existingClass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    const relatedCount =
      (existingClass._count?.students || 0) +
      (existingClass._count?.attendances || 0) +
      (existingClass._count?.grades || 0) +
      (existingClass._count?.assignments || 0) +
      (existingClass._count?.timetables || 0);
    // Note: sections are NOT counted here because they have onDelete: Cascade
    // and are automatically removed when the class is deleted.

    if (relatedCount > 0) {
      return res.status(400).json({
        message: 'Cannot delete this class because it has related students, attendance, grades, assignments, or timetable records.'
      });
    }

    await prisma.class.delete({
      where: { id }
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(req.user._id, 'Delete Class', id, `Deleted class: ${existingClass.name}`);

    // Clear classroom cache so the list refreshes immediately
    try {
      const branchFilter = req.branchFilter || {};
      await delKey(classesKey(branchFilter, existingClass.academicYearId));
      await delKey(classroomOptionsKey(branchFilter, req.user?.role, req.user?._id));
    } catch (cacheError) {
      console.error('[Cache Error] Failed to clear classroom cache after delete:', cacheError);
    }

    res.status(200).json({ message: 'Class deleted successfully.' });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const forceDeleteClass = async (req, res) => {
  try {
    const { id } = req.params;

    const existingClass = await prisma.class.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            students: true,
            attendances: true,
            grades: true,
            assignments: true,
            sections: true,
            timetables: true
          }
        }
      }
    });

    if (!existingClass) {
      return res.status(404).json({ message: 'Class not found.' });
    }

    if (!hasAdminBranchAccess(req, existingClass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    const studentsToDetach = await prisma.student.findMany({
      where: {
        classes: {
          some: { id }
        }
      },
      select: { id: true }
    });

    await Promise.all(
      studentsToDetach.map((student) =>
        prisma.student.update({
          where: { id: student.id },
          data: {
            classes: {
              disconnect: { id }
            }
          }
        })
      )
    );

    const result = await prisma.$transaction(async (tx) => {
      const deletedAssignments = await tx.teacherAssignment.deleteMany({
        where: { classId: id }
      });

      const deletedGrades = await tx.grade.deleteMany({
        where: { classId: id }
      });

      const deletedTimetables = await tx.timetable.deleteMany({
        where: { classId: id }
      });

      const deletedAttendances = await tx.attendance.deleteMany({
        where: { classId: id }
      });

      const deletedSections = await tx.section.deleteMany({
        where: { classId: id }
      });

      await tx.class.delete({
        where: { id }
      });

      return {
        detachedStudents: studentsToDetach.length,
        deletedAssignments: deletedAssignments.count,
        deletedGrades: deletedGrades.count,
        deletedTimetables: deletedTimetables.count,
        deletedAttendances: deletedAttendances.count,
        deletedSections: deletedSections.count
      };
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(
      req.user._id,
      'Force Delete Class',
      id,
      `Force deleted class: ${existingClass.name}. Detached students: ${result.detachedStudents}, deleted sections: ${result.deletedSections}, attendance sessions: ${result.deletedAttendances}, grades: ${result.deletedGrades}, assignments: ${result.deletedAssignments}, timetables: ${result.deletedTimetables}`
    );

    res.status(200).json({
      message: 'Class force deleted successfully. Students were kept and unassigned from the class.',
      summary: {
        classId: id,
        className: existingClass.name,
        detachedStudents: result.detachedStudents,
        deletedSections: result.deletedSections,
        deletedAttendances: result.deletedAttendances,
        deletedGrades: result.deletedGrades,
        deletedAssignments: result.deletedAssignments,
        deletedTimetables: result.deletedTimetables
      }
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const createSection = async (req, res) => {
  try {
    const { name, classId } = req.body;
    if (!classId) {
      return res.status(400).json({ message: 'classId is required.' });
    }

    const existingClass = await prisma.class.findUnique({
      where: { id: classId },
      include: {
        sections: {
          select: { name: true }
        }
      }
    });

    if (!existingClass) {
      return res.status(404).json({ message: 'Class not found.' });
    }

    if (!hasAdminBranchAccess(req, existingClass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    // Get the active academic year
    const activeYear = await prisma.academicYear.findFirst({
      where: { isActive: true, branchId: existingClass.branchId || undefined }
    }) || await prisma.academicYear.findFirst({
      where: { isActive: true }
    });

    if (!activeYear) {
      return res.status(400).json({ message: 'No active academic year found.' });
    }

    const normalizedSectionName = typeof name === 'string' && name.trim()
      ? name.trim().toUpperCase()
      : getNextSectionLetter(existingClass.sections.map((section) => section.name));

    const duplicateSection = existingClass.sections.find(
      (section) => String(section.name || '').trim().toUpperCase() === normalizedSectionName
    );

    if (duplicateSection) {
      return res.status(400).json({ message: `Section "${normalizedSectionName}" already exists for ${existingClass.name}.` });
    }

    const section = await prisma.section.create({
      data: {
        name: normalizedSectionName,
        class: {
          connect: { id: classId }
        },
        academicYear: {
          connect: { id: activeYear.id }
        }
      },
      include: {
        homeroomTeacher: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        }
      }
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(
      req.user._id,
      'Create Section',
      section.id,
      `Created section: ${normalizedSectionName} for class ${existingClass.name}`
    );

    res.status(201).json(section);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getSectionsByClass = async (req, res) => {
  try {
    if (!shouldBypassCache(req)) {
      const cacheKey = sectionsByClassKey(req.params?.classId, req.branchFilter || {});
      const cached = await getCachedJson(cacheKey);
      if (cached) return res.status(200).json(cached);
    }

    const { classId } = req.params;
    const resolvedTeacherId = await resolveClassHomeroomTeacherId(prisma, classId, { fallbackToClass: false });
    const resolvedTeacher = resolvedTeacherId
      ? await prisma.teacher.findUnique({
        where: { id: resolvedTeacherId },
        include: { user: { select: { id: true, name: true, email: true } } }
      })
      : null;

    const sections = await prisma.section.findMany({
      where: { classId },
      include: {
        homeroomTeacher: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        }
      },
      orderBy: { name: 'asc' }
    });

    const responseSections = sections.map((section) => ({
      ...section,
      _id: section.id,
      classHomeroomTeacher: resolvedTeacher ? {
        ...resolvedTeacher,
        _id: resolvedTeacher.id,
        user: resolvedTeacher.user ? { ...resolvedTeacher.user, _id: resolvedTeacher.user.id } : null
      } : null,
      homeroomTeacher: section.homeroomTeacher ? {
        ...section.homeroomTeacher,
        _id: section.homeroomTeacher.id,
        user: section.homeroomTeacher.user ? { ...section.homeroomTeacher.user, _id: section.homeroomTeacher.user.id } : null
      } : null
    }));

    if (!shouldBypassCache(req)) {
      const cacheKey = sectionsByClassKey(req.params?.classId, req.branchFilter || {});
      await setCachedJson(cacheKey, responseSections, 60);
    }

    res.status(200).json(responseSections);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getSectionById = async (req, res) => {
  try {
    const { sectionId } = req.params;
    const section = await prisma.section.findUnique({
      where: { id: sectionId },
      include: {
        class: { select: { id: true, name: true, stream: true } },
        homeroomTeacher: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        }
      }
    });

    if (!section) {
      return res.status(404).json({ message: 'Section not found.' });
    }

    const resolvedTeacherId = await resolveClassHomeroomTeacherId(prisma, section.classId, { fallbackToClass: false });
    const resolvedTeacher = resolvedTeacherId
      ? await prisma.teacher.findUnique({
        where: { id: resolvedTeacherId },
        include: { user: { select: { id: true, name: true, email: true } } }
      })
      : null;

    res.status(200).json({
      ...section,
      _id: section.id,
      classHomeroomTeacher: resolvedTeacher ? {
        ...resolvedTeacher,
        _id: resolvedTeacher.id,
        user: resolvedTeacher.user ? { ...resolvedTeacher.user, _id: resolvedTeacher.user.id } : null
      } : null
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const updateSection = async (req, res) => {
  try {
    const { sectionId } = req.params;
    const { name, homeroomTeacherId } = req.body;

    const section = await prisma.section.findUnique({
      where: { id: sectionId },
      include: {
        class: { select: { id: true, branchId: true } }
      }
    });

    if (!section) {
      return res.status(404).json({ message: 'Section not found.' });
    }

    if (!hasAdminBranchAccess(req, section.class?.branchId)) {
      return res.status(403).json({ message: 'Access denied. Section does not belong to your branch.' });
    }

    const normalizedSectionName = typeof name === 'string' && name.trim()
      ? name.trim().toUpperCase()
      : section.name;

    if (normalizedSectionName !== section.name) {
      const duplicate = await prisma.section.findFirst({
        where: {
          classId: section.classId,
          name: normalizedSectionName,
          id: { not: sectionId }
        }
      });

      if (duplicate) {
        return res.status(400).json({ message: `Section "${normalizedSectionName}" already exists for this class.` });
      }
    }

    if (homeroomTeacherId) {
      const teacherExists = await prisma.teacher.findUnique({
        where: { id: homeroomTeacherId }
      });

      if (!teacherExists) {
        return res.status(404).json({ message: 'Selected homeroom teacher was not found.' });
      }

      if (!hasAdminBranchAccess(req, teacherExists.branchId)) {
        return res.status(403).json({ message: 'Access denied. Homeroom teacher belongs to another branch.' });
      }

      if (section.class?.branchId && teacherExists.branchId && teacherExists.branchId !== section.class.branchId) {
        return res.status(400).json({ message: 'Selected homeroom teacher belongs to a different branch than the class.' });
      }

      const homeroomCheck = await ensureHomeroomAssignmentAllowed(prisma, {
        teacherId: homeroomTeacherId,
        classId: section.classId,
        excludeSectionId: sectionId
      });

      if (!homeroomCheck.ok) {
        return res.status(400).json({ message: homeroomCheck.message });
      }
    }

    const nextHomeroomTeacherId = homeroomTeacherId === null || homeroomTeacherId === ''
      ? null
      : homeroomTeacherId;

    // Fetch active academic year (needed for teacherAssignment.create)
    let activeAcademicYear = null;
    if (nextHomeroomTeacherId) {
      const teacherForYear = await prisma.teacher.findUnique({ where: { id: nextHomeroomTeacherId } });
      activeAcademicYear = await prisma.academicYear.findFirst({
        where: { isActive: true, branchId: teacherForYear?.branchId || undefined }
      }) || await prisma.academicYear.findFirst({ where: { isActive: true } });

      if (!activeAcademicYear) {
        return res.status(400).json({ message: 'No active academic year found. Cannot assign homeroom teacher.' });
      }
    }

    // Pre-fetch read-only data before opening the transaction to reduce its duration
    const previousTeacherId = section.homeroomTeacherId;

    let existingAssignment = null;
    if (nextHomeroomTeacherId && previousTeacherId !== nextHomeroomTeacherId) {
      existingAssignment = await prisma.teacherAssignment.findFirst({
        where: { teacherId: nextHomeroomTeacherId, classId: section.classId, assignmentType: 'HomeRoomTeacher' }
      });
    }

    let otherSectionsCount = 0;
    if (previousTeacherId && previousTeacherId !== nextHomeroomTeacherId) {
      otherSectionsCount = await prisma.section.count({
        where: { classId: section.classId, homeroomTeacherId: previousTeacherId }
      });
    }

    const updatedSection = await prisma.$transaction(async (tx) => {
      const savedSection = await tx.section.update({
        where: { id: sectionId },
        data: {
          name: normalizedSectionName,
          homeroomTeacher: nextHomeroomTeacherId === null
            ? { disconnect: true }
            : { connect: { id: nextHomeroomTeacherId } }
        },
        include: {
          class: { select: { id: true, name: true } },
          homeroomTeacher: {
            include: {
              user: { select: { id: true, name: true, email: true } }
            }
          }
        }
      });

      // Remove old homeroom assignment if this teacher no longer covers any section in the class
      if (previousTeacherId && previousTeacherId !== nextHomeroomTeacherId && otherSectionsCount === 0) {
        await tx.teacherAssignment.deleteMany({
          where: { teacherId: previousTeacherId, classId: section.classId, assignmentType: 'HomeRoomTeacher' }
        });
      }

      // Create new homeroom assignment if one doesn't already exist
      if (nextHomeroomTeacherId && previousTeacherId !== nextHomeroomTeacherId && !existingAssignment) {
        await tx.teacherAssignment.create({
          data: {
            teacher:     { connect: { id: nextHomeroomTeacherId } },
            class:       { connect: { id: section.classId } },
            assignmentType: 'HomeRoomTeacher',
            assignedBy:  { connect: { id: req.user._id } },
            academicYear: { connect: { id: activeAcademicYear.id } }
          }
        });
      }

      return savedSection;
    }, { timeout: 15000 });

    const resolvedTeacherId = await resolveClassHomeroomTeacherId(prisma, section.classId, { fallbackToClass: false });

    await prisma.class.update({
      where: { id: section.classId },
      data: {
        teacher: resolvedTeacherId ? { connect: { id: resolvedTeacherId } } : { disconnect: true }
      }
    });

    res.status(200).json(updatedSection);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const deleteSection = async (req, res) => {
  try {
    const { sectionId } = req.params;

    const section = await prisma.section.findUnique({
      where: { id: sectionId },
      include: {
        class: {
          select: { id: true, branchId: true }
        },
        enrollments: {
          where: { status: { in: ['Enrolled', 'Promoted', 'Repeated'] } },
          select: { id: true }
        }
      }
    });

    if (!section) {
      return res.status(404).json({ message: 'Section not found.' });
    }

    if (!hasAdminBranchAccess(req, section.class?.branchId)) {
      return res.status(403).json({ message: 'Access denied. Section does not belong to your branch.' });
    }

    if (section.enrollments.length > 0) {
      return res.status(400).json({ message: 'Cannot delete section with assigned students.' });
    }

    await prisma.section.delete({
      where: { id: sectionId }
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(
      req.user._id,
      'Delete Section',
      section.id,
      `Deleted empty section: ${section.name} from class ${section.classId}`
    );

    res.status(200).json({ message: 'Section deleted successfully.' });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getSectionStudents = async (req, res) => {
  try {
    const { sectionId } = req.params;

    const section = await prisma.section.findUnique({
      where: { id: sectionId },
      include: {
        class: {
          select: { id: true, name: true, stream: true, branchId: true }
        },
        homeroomTeacher: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        },
        enrollments: {
          where: { status: { in: ['Enrolled', 'Promoted', 'Repeated'] } },
          include: {
            student: {
              include: {
                user: { select: { id: true, name: true, email: true, isActive: true } }
              }
            }
          },
          orderBy: { createdAt: 'desc' }
        }
      }
    });

    if (!section) {
      return res.status(404).json({ message: 'Section not found.' });
    }

    const activeYear = await getSelectedYear(req, section.class?.branchId);

    const classClean = cleanGradeName(section.class?.name);
    const allStudents = await prisma.student.findMany({
      where: { ...(req.branchFilter || {}) },
      include: {
        user: { select: { id: true, name: true, email: true, isActive: true } },
        enrollments: {
          include: {
            section: { select: { id: true, name: true } },
            academicYear: { select: { id: true, year: true, isActive: true } }
          },
          orderBy: { createdAt: 'desc' }
        }
      },
      orderBy: {
        enrollmentDate: 'desc'
      }
    });

    const getCurrentEnrollment = (student) => {
      return activeYear
        ? student.enrollments?.find((enrollment) => enrollment.academicYearId === activeYear.id)
        : student.enrollments?.find((enrollment) => ['Enrolled', 'Promoted', 'Repeated'].includes(enrollment.status));
    };

    const eligibleStudents = allStudents.filter((student) => {
      const studentClean = cleanGradeName(student.grade);
      const currentEnrollment = getCurrentEnrollment(student);
      const assignedToAnotherSection = currentEnrollment?.sectionId && currentEnrollment.sectionId !== sectionId;
      return classClean && studentClean === classClean && !assignedToAnotherSection;
    });

    const assignedIds = new Set(
      (section.enrollments || [])
        .filter((enrollment) => !activeYear || enrollment.academicYearId === activeYear.id)
        .map((enrollment) => enrollment.studentId)
        .filter(Boolean)
    );

    res.status(200).json({
      section: {
        id: section.id,
        name: section.name,
        classId: section.class?.id,
        className: section.class?.name || '',
        classStream: section.class?.stream || ''
      },
      students: eligibleStudents.map((student) => {
        const currentEnrollment = getCurrentEnrollment(student);
        return {
          ...student,
          _id: student.id,
          user: student.user ? { ...student.user, _id: student.user.id } : null,
          isAssignedToSection: assignedIds.has(student.id),
          currentSectionId: currentEnrollment?.sectionId || null,
          currentSectionName: currentEnrollment?.section?.name || null
        };
      })
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const assignStudentsToSection = async (req, res) => {
  try {
    const { sectionId } = req.params;
    const { studentIds } = req.body;

    if (!Array.isArray(studentIds)) {
      return res.status(400).json({ message: 'studentIds must be an array.' });
    }

    const uniqueStudentIds = [...new Set(studentIds.filter(Boolean))];

    const section = await prisma.section.findUnique({
      where: { id: sectionId },
      include: {
        class: { select: { id: true, name: true, grade: true, stream: true, branchId: true, academicYearId: true } }
      }
    });

    if (!section) {
      return res.status(404).json({ message: 'Section not found.' });
    }

    if (!hasAdminBranchAccess(req, section.class?.branchId)) {
      return res.status(403).json({ message: 'Access denied. Section does not belong to your branch.' });
    }

    const activeYear = await getSelectedYear(req, section.class?.branchId);

    if (!activeYear) {
      return res.status(400).json({ message: 'No active academic year found.' });
    }

    const classClean = cleanGradeName(section.class?.name);
    const students = uniqueStudentIds.length
      ? await prisma.student.findMany({
        where: { id: { in: uniqueStudentIds } },
        select: {
          id: true,
          grade: true,
          branchId: true,
          classes: {
            where: { id: section.class.id },
            select: { id: true }
          },
          enrollments: {
            where: { academicYearId: activeYear.id },
            select: {
              id: true,
              sectionId: true,
              section: { select: { classId: true } }
            }
          }
        }
      })
      : [];

    if (students.length !== uniqueStudentIds.length) {
      return res.status(404).json({ message: 'One or more selected students were not found.' });
    }

    const scopedAdmin = isBranchScopedAdmin(req);
    for (const student of students) {
      const enrolledInSameClass = (student.enrollments || []).some(
        (e) => e.section?.classId === section.class.id
      );
      const inSameDirectClass = (student.classes || []).some((c) => c.id === section.class.id);

      if (!enrolledInSameClass && !inSameDirectClass) {
        if (scopedAdmin && !hasAdminBranchAccess(req, student.branchId)) {
          return res.status(403).json({ message: 'Access denied. One or more selected students belong to another branch.' });
        }
        if (section.class?.branchId && student.branchId && student.branchId !== section.class.branchId) {
          return res.status(400).json({ message: 'One or more selected students belong to another branch.' });
        }
      }
    }

    const invalidStudent = students.find((student) => {
      const studentClean = cleanGradeName(student.grade);
      return !classClean || studentClean !== classClean;
    });

    if (invalidStudent) {
      return res.status(400).json({ message: 'Selected students must belong to the same class grade as this section.' });
    }

    await prisma.$transaction(async (tx) => {
      await tx.enrollment.updateMany({
        where: {
          academicYearId: activeYear.id,
          sectionId,
          ...(uniqueStudentIds.length ? { studentId: { notIn: uniqueStudentIds } } : {})
        },
        data: {
          sectionId: null
        }
      });

      await Promise.all(students.map((student) => tx.enrollment.upsert({
        where: {
          studentId_academicYearId: {
            studentId: student.id,
            academicYearId: activeYear.id
          }
        },
        update: {
          grade: student.grade,
          sectionId
        },
        create: {
          studentId: student.id,
          academicYearId: activeYear.id,
          grade: student.grade,
          sectionId,
          status: 'Enrolled'
        }
      })));
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(
      req.user._id,
      'Assign Students To Section',
      sectionId,
      `Assigned ${uniqueStudentIds.length} students to section ${section.class?.name || ''}${section.name}`
    );

    res.status(200).json({
      message: 'Students assigned to section successfully.',
      assignedCount: uniqueStudentIds.length
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// ─── Class Subject Management ─────────────────────────────────────────────────

const addSubjectToClass = async (req, res) => {
  try {
    const { classId, subjectId, teacherId } = req.body;

    if (!classId || !subjectId) {
      return res.status(400).json({ message: 'Class ID and Subject ID are required.' });
    }

    const classExists = await prisma.class.findUnique({ where: { id: classId } });
    if (!classExists) {
      return res.status(404).json({ message: 'Class not found.' });
    }

    if (!hasAdminBranchAccess(req, classExists.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    const subjectExists = await prisma.subject.findUnique({ where: { id: subjectId } });
    if (!subjectExists) {
      return res.status(404).json({ message: 'Subject not found.' });
    }

    if (subjectExists.branchId && !hasAdminBranchAccess(req, subjectExists.branchId)) {
      return res.status(403).json({ message: 'Access denied. Subject belongs to another branch.' });
    }

    if (classExists.branchId && subjectExists.branchId && subjectExists.branchId !== classExists.branchId) {
      return res.status(400).json({ message: 'Subject belongs to a different branch than the target class.' });
    }

    if (teacherId) {
      const teacherExists = await prisma.teacher.findUnique({
        where: { id: teacherId },
        select: { id: true, branchId: true }
      });
      if (!teacherExists) {
        return res.status(404).json({ message: 'Teacher not found.' });
      }
      if (!hasAdminBranchAccess(req, teacherExists.branchId)) {
        return res.status(403).json({ message: 'Access denied. Teacher belongs to another branch.' });
      }
      if (classExists.branchId && teacherExists.branchId && teacherExists.branchId !== classExists.branchId) {
        return res.status(400).json({ message: 'Teacher belongs to a different branch than the target class.' });
      }
    }

    const existing = await prisma.classSubject.findUnique({
      where: {
        classId_subjectId: {
          classId,
          subjectId
        }
      }
    });

    if (existing) {
      return res.status(400).json({ message: 'Subject already added to this class.' });
    }

    const classSubject = await prisma.classSubject.create({
      data: {
        classId,
        subjectId,
        teacherId: teacherId || null
      },
      include: {
        subject: true,
        teacher: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        }
      }
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(req.user._id, 'Add Subject to Class', classId, `Added subject ${subjectExists.name} to class ${classExists.name}`);

    res.status(201).json(classSubject);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const removeSubjectFromClass = async (req, res) => {
  try {
    const { classId, subjectId } = req.params;

    const targetClass = await prisma.class.findUnique({
      where: { id: classId },
      select: { id: true, branchId: true }
    });
    if (!targetClass) {
      return res.status(404).json({ message: 'Class not found.' });
    }
    if (!hasAdminBranchAccess(req, targetClass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    const classSubject = await prisma.classSubject.findUnique({
      where: {
        classId_subjectId: {
          classId,
          subjectId
        }
      }
    });

    if (!classSubject) {
      return res.status(404).json({ message: 'Subject not found in this class.' });
    }

    await prisma.classSubject.delete({
      where: {
        classId_subjectId: {
          classId,
          subjectId
        }
      }
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(req.user._id, 'Remove Subject from Class', classId, `Removed subject from class`);

    res.status(200).json({ message: 'Subject removed from class successfully.' });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getClassSubjects = async (req, res) => {
  try {
    const { classId } = req.params;

    const classSubjects = await prisma.classSubject.findMany({
      where: { classId },
      include: {
        subject: true,
        teacher: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        }
      }
    });

    res.status(200).json(classSubjects);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const updateClassSubjectTeacher = async (req, res) => {
  try {
    const { classId, subjectId } = req.params;
    const { teacherId } = req.body;

    const targetClass = await prisma.class.findUnique({
      where: { id: classId },
      select: { id: true, branchId: true }
    });
    if (!targetClass) {
      return res.status(404).json({ message: 'Class not found.' });
    }
    if (!hasAdminBranchAccess(req, targetClass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    const classSubject = await prisma.classSubject.findUnique({
      where: {
        classId_subjectId: {
          classId,
          subjectId
        }
      },
      include: {
        subject: { select: { id: true, branchId: true } }
      }
    });

    if (!classSubject) {
      return res.status(404).json({ message: 'Subject not found in this class.' });
    }

    if (classSubject.subject?.branchId && !hasAdminBranchAccess(req, classSubject.subject.branchId)) {
      return res.status(403).json({ message: 'Access denied. Subject belongs to another branch.' });
    }

    if (targetClass.branchId && classSubject.subject?.branchId && classSubject.subject.branchId !== targetClass.branchId) {
      return res.status(400).json({ message: 'Subject belongs to a different branch than the target class.' });
    }

    if (teacherId) {
      const teacherExists = await prisma.teacher.findUnique({ where: { id: teacherId } });
      if (!teacherExists) {
        return res.status(404).json({ message: 'Teacher not found.' });
      }
      if (!hasAdminBranchAccess(req, teacherExists.branchId)) {
        return res.status(403).json({ message: 'Access denied. Teacher belongs to another branch.' });
      }
      if (targetClass.branchId && teacherExists.branchId && teacherExists.branchId !== targetClass.branchId) {
        return res.status(400).json({ message: 'Teacher belongs to a different branch than the target class.' });
      }
    }

    const updated = await prisma.classSubject.update({
      where: {
        classId_subjectId: {
          classId,
          subjectId
        }
      },
      data: { teacherId },
      include: {
        subject: true,
        teacher: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        }
      }
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(req.user._id, 'Update Class Subject Teacher', classId, `Updated teacher for subject`);

    res.status(200).json(updated);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

module.exports = {
  recordAttendance,
  getAttendanceRegister,
  getAttendanceSessions,
  unlockAttendance,
  saveGrades,
  getGrades,
  getClassGradeSummary,
  getStudentGrades,
  getClassroomOptions,
  createClass,
  getClasses,
  deleteClass,
  updateClass,
  deleteSection,
  forceDeleteClass,
  createSection,
  getSectionsByClass,
  getSectionById,
  updateSection,
  getSectionStudents,
  assignStudentsToSection,
  addSubjectToClass,
  removeSubjectFromClass,
  getClassSubjects,
  updateClassSubjectTeacher,
  getSubmittedGradesForHomeroom,
  approveGrades,
  recallGrades,
  setGradingStructure,
  getGradingStructure,
  resetBranchGradingStructure,
};

