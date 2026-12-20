const prisma = require('../prisma');
const { getActiveAcademicYear, resolveYearFromRequest } = require('../utils/academicYear');
const { sendSafeError } = require('../utils/errorHandler');
const { resolveGradingStructure, isGradeComplete, resolveEnrolledSubjectsForStudent } = require('../utils/gradingStructure');

const hasTeacherAssignmentSectionId = (() => {
  try {
    const { Prisma } = require('@prisma/client');
    const ta = Prisma?.dmmf?.datamodel?.models?.find((m) => m.name === 'TeacherAssignment');
    return Boolean(ta?.fields?.some((f) => f.name === 'sectionId'));
  } catch {
    return false;
  }
})();

const buildChildSubjectsSummary = (enrolledSubjects, mappedGrades) => {
  const gradeByNormName = new Map();
  const gradeBySubjectId = new Map();

  (mappedGrades || []).forEach((g) => {
    const norm = String(g.subject || g.subjectRef?.name || g.classRef?.subject || '').trim().toLowerCase();
    if (norm && !gradeByNormName.has(norm)) gradeByNormName.set(norm, g);
    const sid = g.subjectId || g.subjectRef?.id;
    if (sid && !gradeBySubjectId.has(String(sid))) gradeBySubjectId.set(String(sid), g);
  });

  const merged = new Map();

  (enrolledSubjects || []).forEach((sub) => {
    const norm = sub.subjectName.trim().toLowerCase();
    const matched = (sub.subjectId && gradeBySubjectId.get(String(sub.subjectId))) || gradeByNormName.get(norm) || null;
    merged.set(norm, {
      subjectKey: matched ? String(matched.subjectId || matched.subjectRef?.id || sub.subjectName) : sub.subjectKey,
      subjectId: matched?.subjectId || sub.subjectId || null,
      subjectName: sub.subjectName,
      courseCode: matched?.classRef?.subject || 'General',
      percentage: matched ? matched.percentage : null,
      isComplete: matched ? matched.isComplete : false,
      marks: matched ? matched.marks : null,
      gradeId: matched?._id || null,
    });
  });

  (mappedGrades || []).forEach((g) => {
    const subjectName = String(g.subject || g.subjectRef?.name || g.classRef?.subject || '').trim();
    if (!subjectName) return;
    const norm = subjectName.toLowerCase();
    if (!merged.has(norm)) {
      merged.set(norm, {
        subjectKey: String(g.subjectId || g.subjectRef?.id || subjectName),
        subjectId: g.subjectId || g.subjectRef?.id || null,
        subjectName,
        courseCode: g.classRef?.subject || 'General',
        percentage: g.percentage,
        isComplete: g.isComplete,
        marks: g.marks || null,
        gradeId: g._id || null,
      });
    }
  });

  return Array.from(merged.values());
};

const normalizePortalMarks = (grade) => {
  const source = grade.componentScores && typeof grade.componentScores === 'object'
    ? grade.componentScores
    : {
        quiz: grade.quiz,
        assignment: grade.assignment,
        test: grade.test,
        midterm: grade.midterm,
        final: grade.final,
      };
  return Object.fromEntries(
    Object.entries(source).map(([k, v]) => {
      if (v === null || v === undefined || v === '') return [k, null];
      const n = Number(v);
      return [k, !Number.isFinite(n) || n < 0 ? null : n];
    }),
  );
};

const hasAnyFilledPortalMark = (marks) =>
  Object.values(marks || {}).some(
    (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0,
  );

const normalizeClassLabel = (value) => {
  const label = String(value ?? '').trim();
  if (!label) return 'Unassigned';
  // Canonicalize: "grade 10" -> "Grade 10", "GRADE 10" -> "Grade 10"
  return label.replace(/^(\w)/u, (c) => c.toUpperCase())
    .replace(/\b(grade|class|lkg|ukg|nursery)\b/gi, (w) =>
      w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
    );
};

const classSortWeight = (value) => {
  const label = normalizeClassLabel(value);
  const match = label.match(/\d+/);
  return match ? Number(match[0]) : Number.MAX_SAFE_INTEGER;
};

const compareClassLabels = (left, right) => {
  const leftWeight = classSortWeight(left);
  const rightWeight = classSortWeight(right);

  if (leftWeight !== rightWeight) {
    return leftWeight - rightWeight;
  }

  return normalizeClassLabel(left).localeCompare(normalizeClassLabel(right));
};

// @desc    Get Admin Dashboard Stats
// @route   GET /api/stats/admin
// @access  Private (Admin)
const getAdminStats = async (req, res) => {
  try {
    const targetBranchId = req.branchFilter?.branchId || 
      (req.query.branchId && req.query.branchId !== 'all' ? req.query.branchId : null) ||
      (req.headers['x-branch-id'] && req.headers['x-branch-id'] !== 'all' ? req.headers['x-branch-id'] : null);
    const bf = targetBranchId ? { branchId: targetBranchId } : {};

    // Resolve the year this request is scoped to (honours historical view header).
    // For SuperAdmin historical view this will be the selected past year;
    // for everyone else it falls back to the globally active year.
    const activeYear = await resolveYearFromRequest(req);
    const yearId = activeYear?.id;
    const feeYearFilter = yearId ? { academicYearId: yearId } : {};

    // 1. Total Students — count via Enrollment for strict year isolation
    const totalStudents = yearId
      ? await prisma.enrollment.count({
          where: {
            academicYearId: yearId,
            ...(bf.branchId ? { student: { branchId: bf.branchId } } : {})
          }
        })
      : await prisma.student.count({ where: { ...bf } });

    // 1.5. Total Subjects — not year-scoped (subjects are shared across years)
    const totalSubjects = await prisma.subject.count({ where: { ...bf } });

    // Students by grade — derived from Enrollment for the selected year
    const studentsByClassRaw = yearId
      ? await prisma.enrollment.groupBy({
          by: ['grade'],
          where: {
            academicYearId: yearId,
            ...(bf.branchId ? { student: { branchId: bf.branchId } } : {})
          },
          _count: { _all: true }
        })
      : await prisma.student.groupBy({
          by: ['grade'],
          where: { ...bf },
          _count: { _all: true }
        });

    const studentsByClass = studentsByClassRaw
      .map((entry) => ({
        className: normalizeClassLabel(entry.grade),
        studentCount: entry._count._all,
        classId: `${normalizeClassLabel(entry.grade)}-${Math.random().toString(36).slice(2, 6)}`,
      }))
      .sort((left, right) => compareClassLabels(left.className, right.className));

    // 2. Total Revenue — scoped to the selected academic year
    const revenueStats = await prisma.fee.aggregate({
      where: { paid: true, ...feeYearFilter, student: { ...bf } },
      _sum: { amount: true }
    });
    const totalRevenue = revenueStats._sum.amount || 0;

    // 3. Today's Attendance (real-time — only meaningful for the active year)
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const attendancesToday = await prisma.attendance.findMany({
      where: {
        date: { gte: today },
        class: { ...bf }
      },
      include: {
        records: true
      }
    });

    let presentCount = 0;
    let totalCount = 0;
    attendancesToday.forEach(att => {
      (att.records || []).forEach(record => {
        totalCount++;
        if (record.status === 'Present') presentCount++;
      });
    });

    // Group attendance records by class in memory - only last 30 days
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const attendancesAll = await prisma.attendance.findMany({
      where: {
        date: { gte: thirtyDaysAgo },
        class: { ...bf }
      },
      include: {
        records: true
      },
      orderBy: { date: 'desc' },
      take: 500
    });

    const classAttendanceMap = new Map();
    attendancesAll.forEach(att => {
      const classId = att.classId;
      if (!classAttendanceMap.has(classId)) {
        classAttendanceMap.set(classId, { classId, sessions: 0, records: [] });
      }
      const group = classAttendanceMap.get(classId);
      group.sessions += 1;
      group.records.push(...(att.records || []));
    });

    const classAttendance = Array.from(classAttendanceMap.values());

    const attendanceSummary = classAttendance.map((entry) => {
      const records = entry.records;
      const checked = records.length;
      const present = records.filter((record) => record.status === 'Present').length;
      return {
        classId: entry.classId,
        className: 'Unknown class',
        sessions: entry.sessions,
        checked,
        present,
        attendanceRate: checked > 0 ? Number(((present / checked) * 100).toFixed(2)) : 0,
      };
    });

    // Classes scoped to the selected year
    const classes = await prisma.class.findMany({
      where: {
        ...bf,
        ...(yearId ? { academicYearId: yearId } : {})
      },
      select: { id: true, name: true }
    });
    const classNameById = new Map(
      classes.map((classDoc) => [classDoc.id, normalizeClassLabel(classDoc.name)]),
    );

    attendanceSummary.forEach((entry) => {
      const className = classNameById.get(entry.classId) || 'Unknown class';
      entry.className = className;
    });

    attendanceSummary.sort((left, right) => compareClassLabels(left.className, right.className));

    const feeRecords = await prisma.fee.findMany({
      where: { ...feeYearFilter, student: { ...bf } },
      include: {
        student: {
          select: { grade: true }
        }
      }
    });

    const feeSummaryMap = new Map();
    // Pre-populate with all grades present in the branch so every grade is visible
    (studentsByClass || []).forEach((c) => {
      const className = normalizeClassLabel(c.className);
      if (className && !feeSummaryMap.has(className)) {
        feeSummaryMap.set(className, {
          className,
          totalAmount: 0,
          paidAmount: 0,
          pendingAmount: 0,
          paidCount: 0,
          pendingCount: 0,
        });
      }
    });

    let totalPendingRevenue = 0;

    feeRecords.forEach((fee) => {
      const className = normalizeClassLabel(fee.student?.grade);
      const amount = Number(fee.amount || 0);

      if (!feeSummaryMap.has(className)) {
        feeSummaryMap.set(className, {
          className,
          totalAmount: 0,
          paidAmount: 0,
          pendingAmount: 0,
          paidCount: 0,
          pendingCount: 0,
        });
      }

      const bucket = feeSummaryMap.get(className);
      bucket.totalAmount += amount;

      if (fee.paid) {
        bucket.paidAmount += amount;
        bucket.paidCount += 1;
      } else {
        bucket.pendingAmount += amount;
        bucket.pendingCount += 1;
        totalPendingRevenue += amount;
      }
    });

    const feeSummaryByClass = Array.from(feeSummaryMap.values()).sort((left, right) =>
      compareClassLabels(left.className, right.className),
    );

    const avgAttendance = totalCount > 0 ? Number(((presentCount / totalCount) * 100).toFixed(2)) : 0;

    const recentAuditLogs = await prisma.auditLog.findMany({
      where: { ...bf },
      orderBy: { timestamp: 'desc' },
      take: 10,
      include: { user: { select: { name: true, role: true } } }
    });

    res.status(200).json({
      totalStudents,
      totalSubjects,
      totalRevenue,
      totalPendingRevenue,
      avgAttendance,
      // Expose which year the stats are for so the frontend can label it
      activeYear: activeYear ? { id: activeYear.id, year: activeYear.year } : null,
      isHistoricalView: req.isHistoricalAccess || false,
      attendance: {
        presentCount,
        totalChecked: totalCount,
      },
      attendanceSummary,
      studentsByClass,
      feeSummaryByClass,
      recentAuditLogs,
    });

  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Get Student Portal Stats
// @route   GET /api/stats/student/me
// @access  Private (Student)
const getStudentPortalStats = async (req, res) => {
  try {
    const student = await prisma.student.findUnique({
      where: { userId: req.user._id },
      select: {
        id: true,
        studentId: true,
        grade: true,
        branchId: true,
        user: { select: { id: true, name: true, email: true } }
      }
    });

    if (!student) {
      return res.status(404).json({ message: 'Student Profile not found' });
    }

    const requestedSemId = req.query.semesterId || null;
    let activeSemester = null;
    if (requestedSemId) {
      activeSemester = await prisma.semester.findUnique({
        where: { id: requestedSemId },
        select: { id: true, academicYearId: true }
      });
    }

    const selectedYear = await (async () => {
      if (req.user?.role === 'SuperAdmin' && req.headers?.['x-super-admin-year-view-id'] && req.selectedAcademicYear) {
        return req.selectedAcademicYear;
      }
      if (activeSemester?.academicYearId) {
        return prisma.academicYear.findUnique({
          where: { id: activeSemester.academicYearId },
          select: { id: true }
        });
      }
      return getActiveAcademicYear({
        branchId: student.branchId || null,
        selectedAcademicYear: student.branchId ? null : req.selectedAcademicYear
      });
    })();
    if (!selectedYear) return res.status(404).json({ message: 'No active academic year found.' });

    if (!activeSemester) {
      activeSemester = await prisma.semester.findFirst({
        where: { isActive: true, academicYearId: selectedYear.id },
        select: { id: true, academicYearId: true }
      });
    }

    // Use aggregation for attendance stats (much faster than fetching all records)
    const attendanceAgg = await prisma.attendanceRecord.groupBy({
      by: ['status'],
      where: {
        studentId: student.id,
        attendance: { academicYearId: selectedYear.id }
      },
      _count: true
    });

    const attendanceStats = {
      presentCount: attendanceAgg.find(a => a.status === 'Present')?._count || 0,
      lateCount: attendanceAgg.find(a => a.status === 'Late')?._count || 0,
      absentCount: attendanceAgg.find(a => a.status === 'Absent')?._count || 0,
    };
    const attendanceRecordedCount = Object.values(attendanceStats).reduce((a, b) => a + b, 0);
    const attendanceRate = attendanceRecordedCount > 0
      ? Number(((attendanceStats.presentCount / attendanceRecordedCount) * 100).toFixed(2))
      : 0;

    // Parallelize remaining queries
    const [gradingStructure, grades, fees, recentAttendanceRecords] = await Promise.all([
      prisma.gradingStructure?.findFirst
        ? resolveGradingStructure(prisma, { academicYearId: selectedYear.id, branchId: student.branchId || null }).catch(() => null)
        : Promise.resolve(null),
      prisma.grade.findMany({
        where: {
          studentId: student.id,
          academicYearId: selectedYear.id,
          ...(activeSemester ? { semesterId: activeSemester.id } : {})
        },
        select: {
          id: true,
          studentId: true,
          classId: true,
          teacherId: true,
          subject: true,
          subjectId: true,
          quiz: true,
          assignment: true,
          test: true,
          midterm: true,
          final: true,
          componentScores: true,
          total: true,
          percentage: true,
          updatedAt: true,
          createdAt: true,
          class: { select: { id: true, name: true, subject: true, stream: true } },
          subjectRef: { select: { id: true, name: true } }
        },
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }]
      }),
      prisma.fee.findMany({
        where: { studentId: student.id, academicYearId: selectedYear.id },
        select: {
          id: true,
          studentId: true,
          amount: true,
          description: true,
          month: true,
          dueDate: true,
          paid: true,
          paymentDate: true,
          createdAt: true
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.attendance.findMany({
        where: {
          academicYearId: selectedYear.id,
          records: {
            some: { studentId: student.id }
          }
        },
        select: {
          id: true,
          date: true,
          records: {
            select: {
              studentId: true,
              status: true
            }
          }
        },
        orderBy: { date: 'desc' },
        take: 30
      })
    ]);

    const recentAttendance = recentAttendanceRecords.map((record) => {
      const myRecord = record.records.find((r) => r.studentId === student.id);
      return {
        date: record.date,
        status: myRecord ? myRecord.status : 'Unknown',
      };
    });

    const pendingFees = fees.reduce((sum, fee) => {
      return fee.paid ? sum : sum + Number(fee.amount || 0);
    }, 0);

    const mappedGrades = grades.map(g => {
      const marks = normalizePortalMarks(g);
      return {
        ...g,
        _id: g.id,
        student: g.studentId,
        class: g.class?.name || '',
        teacher: g.teacherId,
        subject: g.subjectRef?.name || g.subject || '',
        examName: g.class?.subject || '',
        marks,
        percentage: hasAnyFilledPortalMark(marks) ? g.percentage : null,
        isComplete: isGradeComplete(g, gradingStructure),
        subjectRef: g.subjectRef || null,
        classRef: g.class || null,
      };
    });

    const mappedFees = fees.map(f => ({
      ...f,
      _id: f.id,
      student: f.studentId
    }));

    const responseStudent = {
      ...student,
      _id: student.id,
      user: student.user ? { ...student.user, _id: student.user.id } : null
    };

    res.status(200).json({
      profile: responseStudent,
      studentId: student.studentId,
      grade: student.grade,
      grades: mappedGrades,
      gradesCount: grades.length,
      fees: mappedFees,
      totalFees: pendingFees,
      attendance: recentAttendance,
      attendanceCount: recentAttendance.length,
      attendanceRate,
      attendanceBreakdown: {
        presentCount: attendanceStats.presentCount,
        lateCount: attendanceStats.lateCount,
        absentCount: attendanceStats.absentCount,
        recordedCount: attendanceRecordedCount,
        totalSessions: attendanceRecordedCount,
      },
    });

  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Get Teacher Dashboard Stats
// @route   GET /api/stats/teacher/me
// @access  Private (Teacher)
const getTeacherPortalStats = async (req, res) => {
  try {
    const teacher = await prisma.teacher.findUnique({
      where: { userId: req.user._id },
      select: {
        id: true,
        teacherId: true,
        subject: true,
        user: { select: { id: true, name: true, email: true, role: true } }
      }
    });

    if (!teacher) {
      return res.status(404).json({ message: 'Teacher profile not found' });
    }

    const activeSemester = await prisma.semester.findFirst({
      where: { isActive: true },
      select: { id: true }
    });

    // Parallelize initial queries for better performance
    // Parallelize initial queries for better performance
    const [assignedClassDocs, assignmentDocs, homeroomAssignments, homeroomSections, classSubjectDocs] = await Promise.all([
      prisma.class.findMany({
        where: { teacherId: teacher.id },
        select: {
          id: true,
          name: true,
          subject: true,
          stream: true,
          sections: {
            select: {
              id: true,
              enrollments: {
                select: {
                  studentId: true
                },
                where: { status: { in: ['Enrolled', 'Promoted', 'Repeated'] } }
              }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.teacherAssignment.findMany({
        where: { teacherId: teacher.id },
        select: {
          id: true,
          classId: true,
          ...(hasTeacherAssignmentSectionId ? { sectionId: true } : {}),
          subjectId: true,
          assignmentType: true,
          subject: {
            select: {
              id: true,
              name: true
            }
          },
          class: {
            select: {
              id: true,
              name: true,
              subject: true,
              stream: true,
              sections: {
                select: {
                  id: true,
                  enrollments: {
                    select: {
                      studentId: true
                    },
                    where: { status: { in: ['Enrolled', 'Promoted', 'Repeated'] } }
                  }
                }
              }
            }
          }
        }
      }),
      prisma.teacherAssignment.findMany({
        where: { teacherId: teacher.id, assignmentType: 'HomeRoomTeacher' },
        select: { classId: true }
      }),
      prisma.section.findMany({
        where: { homeroomTeacherId: teacher.id },
        select: { 
          id: true,
          name: true,
          classId: true,
          academicYearId: true
        }
      }),
      prisma.classSubject.findMany({
        where: { teacherId: teacher.id },
        select: {
          subject: {
            select: {
              id: true,
              name: true
            }
          },
          class: {
            select: {
              id: true,
              name: true,
              subject: true,
              stream: true,
              sections: {
                select: {
                  id: true,
                  enrollments: {
                    select: {
                      studentId: true
                    },
                    where: { status: { in: ['Enrolled', 'Promoted', 'Repeated'] } }
                  }
                }
              }
            }
          }
        }
      })
    ]);

    const homeroomSectionClassIds = [...new Set(homeroomSections.map((section) => section.classId).filter(Boolean))];
    
    // Only fetch homeroom classes if there are any
    const homeroomSectionClasses = homeroomSectionClassIds.length
      ? await prisma.class.findMany({
        where: { id: { in: homeroomSectionClassIds } },
        select: {
          id: true,
          name: true,
          subject: true,
          stream: true,
          sections: {
            select: {
              id: true,
              name: true,
              enrollments: {
                select: {
                  studentId: true
                },
                where: { status: { in: ['Enrolled', 'Promoted', 'Repeated'] } }
              }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      })
      : [];

    // Only use section-based homeroom assignments for more accurate section-specific data
    const homeroomClassIds = new Set(
      homeroomSections.map((section) => section.classId).filter(Boolean)
    );

    // Check ClassSubject mappings for assigned classes to filter out unassigned/stale assignments
    const assignmentClassIds = assignmentDocs.map((a) => a.classId).filter(Boolean);
    const classSubjectsInAssigned = assignmentClassIds.length
      ? await prisma.classSubject.findMany({
          where: { classId: { in: assignmentClassIds } },
          select: { classId: true, subjectId: true, teacherId: true }
        })
      : [];

    const csTeacherMap = new Map();
    classSubjectsInAssigned.forEach((cs) => {
      csTeacherMap.set(`${cs.classId}_${cs.subjectId}`, cs.teacherId);
    });

    const classMap = new Map();

    assignedClassDocs.forEach((klass) => {
      if (!classMap.has(klass.id)) {
        classMap.set(klass.id, klass);
      }
    });

    homeroomSectionClasses.forEach((klass) => {
      if (!classMap.has(klass.id)) {
        classMap.set(klass.id, klass);
      }
    });

    const assignedSubjectsByClass = new Map();
    const recordAssignedSubject = (classId, subjectName) => {
      const clean = String(subjectName || '').trim();
      if (!classId || !clean || clean.toLowerCase() === 'general') return;
      if (!assignedSubjectsByClass.has(classId)) assignedSubjectsByClass.set(classId, new Map());
      const map = assignedSubjectsByClass.get(classId);
      const norm = clean.toLowerCase();
      if (!map.has(norm)) map.set(norm, clean);
    };

    classSubjectDocs.forEach((cs) => {
      if (cs.class?.id && !classMap.has(cs.class.id)) {
        classMap.set(cs.class.id, cs.class);
      }
      if (cs.class?.id && cs.subject?.name) {
        recordAssignedSubject(cs.class.id, cs.subject.name);
      }
    });

    const assignedSectionIdsByClass = new Map();
    const hasClassWideAssignment = new Set();

    assignmentDocs.forEach((assignment) => {
      if (!assignment.class?.id) return;
      const cid = assignment.class.id;
      if (assignment.sectionId) {
        if (!assignedSectionIdsByClass.has(cid)) assignedSectionIdsByClass.set(cid, new Set());
        assignedSectionIdsByClass.get(cid).add(assignment.sectionId);
      } else {
        hasClassWideAssignment.add(cid);
      }
      if (assignment.assignmentType === 'HomeRoomTeacher') {
        if (!classMap.has(cid)) {
          classMap.set(cid, assignment.class);
        }
        return;
      }
      if (assignment.subjectId && !assignment.sectionId) {
        const key = `${cid}_${assignment.subjectId}`;
        const currentCS = csTeacherMap.get(key);
        if (currentCS !== undefined && currentCS !== teacher.id) {
          return; // Skip stale class-wide assignment if subject teacher was changed/cleared in ClassSubject
        }
      }
      if (assignment.subject?.name) {
        recordAssignedSubject(cid, assignment.subject.name);
      }
      if (!classMap.has(cid)) {
        classMap.set(cid, assignment.class);
      }
    });

    const resolveClassSubjectLabel = (klass, isHomeroomClass = false) => {
      const map = assignedSubjectsByClass.get(klass.id);
      const assigned = map ? Array.from(map.values()) : [];
      if (assigned.length > 0) return assigned.join(', ');
      const raw = String(klass.subject || '').trim();
      if (raw && raw.toLowerCase() !== 'general') return normalizeClassLabel(raw);
      return isHomeroomClass ? 'Homeroom' : normalizeClassLabel(raw);
    };

    // Deduplicate classes by ID to prevent duplicates from multiple sources
    const uniqueClasses = new Map();
    Array.from(classMap.values()).forEach((klass) => {
      if (!uniqueClasses.has(klass.id)) {
        uniqueClasses.set(klass.id, klass);
      }
    });
    const classes = Array.from(uniqueClasses.values()).sort((left, right) =>
      compareClassLabels(left.name, right.name),
    );

    // Optimize class summaries by reducing queries per class
    const classSummaries = await Promise.all(classes.map(async (klass) => {
      try {
        // Get student count from enrollments (scoped to assigned sections when section-scoped)
        const assignedSecIds = assignedSectionIdsByClass.get(klass.id);
        const sectionsToCount = (!hasClassWideAssignment.has(klass.id) && assignedSecIds && assignedSecIds.size > 0)
          ? (klass.sections || []).filter((section) => assignedSecIds.has(section.id))
          : (klass.sections || []);

        const studentIds = new Set();
        sectionsToCount.forEach(section => {
          (section.enrollments || []).forEach(enrollment => {
            studentIds.add(enrollment.studentId);
          });
        });
        let studentCount = studentIds.size;

        // Check if this teacher is homeroom for a specific section of this class
        const homeroomSection = homeroomSections.find(section => section.classId === klass.id);
        const isHomeroom = homeroomClassIds.has(klass.id);
        
        // For homeroom teachers, filter to only their specific section's students
        let sectionName = null;
        let sectionId = null;
        if (homeroomSection) {
          sectionName = homeroomSection.name;
          sectionId = homeroomSection.id;
          // Recalculate student count for just this section
          const sectionEnrollments = await prisma.enrollment.count({
            where: {
              sectionId: homeroomSection.id,
              status: { in: ['Enrolled', 'Promoted', 'Repeated'] }
            }
          });
          studentCount = sectionEnrollments;
        }

        // Combine attendance queries into single aggregation
        const [attendanceAgg, gradesAgg, latestAttendance, attendanceCount] = await Promise.all([
          prisma.attendanceRecord.groupBy({
            by: ['status'],
            where: {
              attendance: { classId: klass.id }
            },
            _count: true
          }),
          prisma.grade.aggregate({
            where: {
              classId: klass.id,
              teacherId: req.user._id,
              ...(activeSemester ? { semesterId: activeSemester.id } : {})
            },
            _avg: { percentage: true },
            _count: true
          }),
          prisma.attendance.findFirst({
            where: { classId: klass.id },
            orderBy: { date: 'desc' },
            select: { date: true }
          }),
          prisma.attendance.count({ where: { classId: klass.id } })
        ]);

        const attendanceTotal = attendanceAgg.reduce((sum, item) => sum + item._count, 0);
        const attendancePresent = attendanceAgg.find(item => item.status === 'Present')?._count || 0;

        const averageGrade = gradesAgg._count > 0
          ? Math.round(gradesAgg._avg.percentage || 0)
          : 0;

        return {
          classId: klass.id,
          className: normalizeClassLabel(klass.name),
          subject: resolveClassSubjectLabel(klass, isHomeroom),
          stream: klass.stream || '',
          studentCount,
          attendanceSessions: attendanceCount,
          attendanceRate: attendanceTotal > 0 ? Number(((attendancePresent / attendanceTotal) * 100).toFixed(2)) : 0,
          gradesCount: gradesAgg._count,
          averageGrade,
          latestAttendanceDate: latestAttendance?.date || null,
          isHomeroom,
          sectionName,
          sectionId
        };
      } catch (error) {
        console.error('Error processing class summary for class', klass.id, error);
        // Return a safe default if there's an error
        return {
          classId: klass.id,
          className: normalizeClassLabel(klass.name),
          subject: resolveClassSubjectLabel(klass, homeroomClassIds.has(klass.id)),
          stream: klass.stream || '',
          studentCount: 0,
          attendanceSessions: 0,
          attendanceRate: 0,
          gradesCount: 0,
          averageGrade: 0,
          latestAttendanceDate: null,
          isHomeroom: false,
          sectionName: null,
          sectionId: null
        };
      }
    }));

    // Calculate unique student count from enrollment data
    const assignedStudentsCount = new Set(
      classes.flatMap((klass) => {
        return (klass.sections || [])
          .flatMap(section => (section.enrollments || []).map(e => e.studentId))
          .filter(Boolean);
      })
    ).size;

    // Parallelize recent data fetches
    const [grades, attendanceDocs] = await Promise.all([
      prisma.grade.findMany({
        where: {
          teacherId: req.user._id,
          ...(activeSemester ? { semesterId: activeSemester.id } : {})
        },
        select: {
          id: true,
          studentId: true,
          classId: true,
          subject: true,
          percentage: true,
          total: true,
          createdAt: true,
          student: {
            select: {
              studentId: true,
              user: { select: { name: true } }
            }
          },
          class: { select: { name: true } }
        },
        orderBy: { createdAt: 'desc' },
        take: 5
      }),
      prisma.attendance.findMany({
        where: {
          classId: { in: classes.map((klass) => klass.id) }
        },
        select: {
          id: true,
          classId: true,
          date: true,
          class: { select: { name: true } },
          records: {
            select: { status: true }
          }
        },
        orderBy: { date: 'desc' },
        take: 5
      })
    ]);

    const recentGrades = grades.map((grade) => ({
      gradeId: grade.id,
      studentName: grade.student?.user?.name || 'Student',
      studentId: grade.student?.studentId || '—',
      className: grade.class?.name || '—',
      subject: grade.subject,
      percentage: Number(grade.percentage || 0),
      total: Number(grade.total || 0),
      createdAt: grade.createdAt,
    }));

    const recentAttendance = attendanceDocs.map((attendance) => {
      const present = (attendance.records || []).filter((record) => record.status === 'Present').length;
      return {
        attendanceId: attendance.id,
        className: attendance.class?.name || '—',
        date: attendance.date,
        present,
        total: (attendance.records || []).length,
      };
    });

    const gradesRecordedCount = grades.length;
    const attendanceSessionsCount = classSummaries.reduce((sum, item) => sum + item.attendanceSessions, 0);
    const averageGrade = grades.length > 0
      ? Math.round(grades.reduce((sum, grade) => sum + Number(grade.percentage || 0), 0) / grades.length)
      : 0;

    res.status(200).json({
      teacher: teacher.user ? { ...teacher.user, _id: teacher.user.id } : null,
      teacherId: teacher.teacherId,
      subject: teacher.subject,
      assignedClassesCount: classes.length,
      assignedStudentsCount,
      gradesRecordedCount,
      attendanceSessionsCount,
      averageGrade,
      classSummaries,
      recentGrades,
      recentAttendance,
    });
  } catch (error) {
    return sendSafeError(res, error, { context: 'getTeacherPortalStats' });
  }
};

const getParentPortalStats = async (req, res) => {
  try {
    const parent = await prisma.parent.findUnique({
      where: { userId: req.user._id },
      select: {
        id: true,
        parentId: true,
        fullName: true,
        email: true,
        phone: true,
        relationship: true,
        address: true,
        children: {
          select: { id: true }
        }
      }
    });

    if (!parent) {
      return res.status(404).json({ message: 'Parent profile not found' });
    }

    // Parallelize all child queries for better performance
    const childrenData = await Promise.all(
      parent.children.map(async (child) => {
        const childStudent = await prisma.student.findUnique({
          where: { id: child.id },
          select: {
            id: true,
            studentId: true,
            grade: true,
            branchId: true,
            user: { select: { id: true, name: true, email: true } },
            enrollments: {
              select: {
                academicYearId: true,
                grade: true,
                section: { select: { classId: true, class: { select: { id: true, name: true } } } }
              },
              orderBy: { createdAt: 'desc' }
            }
          }
        });
        if (!childStudent) return null;

        const selectedYear = await getActiveAcademicYear({ branchId: childStudent.branchId || null });
        const childActiveSemester = await prisma.semester.findFirst({
          where: selectedYear ? { isActive: true, academicYearId: selectedYear.id } : { isActive: true },
          select: { id: true, academicYearId: true }
        });
        const effectiveYearId = selectedYear?.id || childActiveSemester?.academicYearId || null;

        // Use aggregation for fees (faster than fetching all)
        const feeAgg = await prisma.fee.aggregate({
          where: { studentId: childStudent.id },
          _sum: { amount: true },
          _count: true
        });

        const [gradingStructure, enrolledSubjects, grades, fees, attendanceRecords] = await Promise.all([
          effectiveYearId && prisma.gradingStructure?.findFirst
            ? resolveGradingStructure(prisma, { academicYearId: effectiveYearId, branchId: childStudent.branchId || null }).catch(() => null)
            : Promise.resolve(null),
          resolveEnrolledSubjectsForStudent(prisma, childStudent, effectiveYearId),
          prisma.grade.findMany({
            where: {
              studentId: childStudent.id,
              ...(effectiveYearId ? { academicYearId: effectiveYearId } : {}),
              ...(childActiveSemester ? { semesterId: childActiveSemester.id } : {})
            },
            select: {
              id: true,
              studentId: true,
              classId: true,
              teacherId: true,
              subject: true,
              quiz: true,
              assignment: true,
              test: true,
              midterm: true,
              final: true,
              componentScores: true,
              total: true,
              percentage: true,
              class: { select: { id: true, name: true, subject: true, stream: true } }
            },
            orderBy: { updatedAt: 'desc' },
            take: 100
          }),
          prisma.fee.findMany({
            where: { studentId: childStudent.id },
            select: {
              id: true,
              studentId: true,
              amount: true,
              description: true,
              month: true,
              dueDate: true,
              paid: true,
              paymentDate: true,
              payments: {
                select: {
                  id: true,
                  status: true,
                  transactionReference: true,
                  bankName: true,
                  paymentDate: true
                },
                orderBy: { paymentDate: 'desc' },
                take: 1
              }
            },
            orderBy: { createdAt: 'desc' },
            take: 10
          }),
          prisma.attendance.findMany({
            where: {
              records: {
                some: { studentId: childStudent.id }
              }
            },
            select: {
              id: true,
              date: true,
              records: {
                select: {
                  studentId: true,
                  status: true
                }
              }
            },
            orderBy: { date: 'desc' },
            take: 30
          })
        ]);

        const attendance = attendanceRecords.map((record) => {
          const myRecord = record.records.find((r) => r.studentId === childStudent.id);
          return { date: record.date, status: myRecord ? myRecord.status : 'Unknown' };
        });

        const mappedGrades = grades.map(g => {
          const marks = normalizePortalMarks(g);
          return {
            ...g,
            _id: g.id,
            student: g.studentId,
            class: g.classId,
            teacher: g.teacherId,
            marks,
            percentage: hasAnyFilledPortalMark(marks) ? g.percentage : null,
            isComplete: isGradeComplete(g, gradingStructure),
            classRef: g.class || null,
          };
        });

        const subjects = buildChildSubjectsSummary(enrolledSubjects, mappedGrades);
        const assignedSubjectsCount = enrolledSubjects.length;

        const allAssessmentsComplete =
          mappedGrades.length > 0 &&
          (assignedSubjectsCount > 0 ? mappedGrades.length >= assignedSubjectsCount : true) &&
          mappedGrades.every((g) => g.isComplete && g.percentage != null && Number.isFinite(Number(g.percentage)));

        const mappedFees = fees.map(f => ({
          ...f,
          _id: f.id,
          student: f.studentId,
          latestPayment: f.payments?.[0]
            ? {
              id: f.payments[0].id,
              status: f.payments[0].status,
              transactionReference: f.payments[0].transactionReference,
              bankName: f.payments[0].bankName
            }
            : null
        }));

        return {
          profile: {
            ...childStudent,
            _id: childStudent.id,
            user: childStudent.user ? { ...childStudent.user, _id: childStudent.user.id } : null
          },
          grades: mappedGrades,
          subjects,
          assignedSubjectsCount,
          allAssessmentsComplete,
          fees: mappedFees,
          attendance,
          totalFees: feeAgg._sum.amount || 0,
          pendingFees: fees.reduce((sum, fee) => fee.paid ? sum : sum + Number(fee.amount || 0), 0)
        };
      })
    );

    const children = childrenData.filter(Boolean);

    res.json({
      parent: {
        ...parent,
        _id: parent.id
      },
      children,
    });
  } catch (error) {
    return sendSafeError(res, error);
 }
};

const getSuperAdminStats = async (req, res) => {
  try {
    // Use branchFilter from middleware (respects X-Branch-Id header for SuperAdmin)
    // Fall back to query parameter for backward compatibility
    const { branchId } = req.query;
    const branchFilter = req.branchFilter?.branchId 
      ? { branchId: req.branchFilter.branchId } 
      : (branchId ? { branchId } : {});

    const totalStudents = await prisma.student.count({
      where: { user: { isActive: true }, ...branchFilter }
    });
    const totalTeachers = await prisma.teacher.count({
      where: { user: { isActive: true }, ...branchFilter }
    });
    const totalSubjects = await prisma.subject.count({
      where: { ...branchFilter }
    });
    const totalCashiers = await prisma.user.count({
      where: {
        role: 'Cashier',
        isActive: true,
        ...(branchId ? {
          userScope: {
            some: { branchId }
          }
        } : {})
      }
    });


    const activeYearDoc = await prisma.academicYear.findFirst({
      where: { isActive: true }
    });
    const activeYear = activeYearDoc ? activeYearDoc.year : 'None';
    // Scope all fee queries to the active academic year
    const feeYearFilter = activeYearDoc ? { academicYearId: activeYearDoc.id } : {};

    // Year-specific revenue (scoped to active academic year)
    const allTimeRevenueStats = await prisma.fee.aggregate({
      where: { paid: true, ...feeYearFilter, student: branchFilter },
      _sum: { amount: true }
    });
    const allTimeRevenue = allTimeRevenueStats._sum.amount || 0;

    // Active-year revenue
    const activeYearRevenueStats = await prisma.fee.aggregate({
      where: { paid: true, ...feeYearFilter, student: branchFilter },
      _sum: { amount: true }
    });
    const totalRevenue = activeYearRevenueStats._sum.amount || 0;

    // Derive a real system health indicator from active year and DB reachability
    // If we got this far, DB is reachable. Flag as Degraded only if no active year.
    const systemHealth = activeYearDoc ? 'Operational' : 'Degraded';

    const studentsByGrade = await prisma.student.findMany({
      where: { user: { isActive: true }, ...branchFilter },
      select: { grade: true }
    });
    let primaryCount = 0, middleCount = 0, highCount = 0;
    studentsByGrade.forEach(g => {
      const match = String(g.grade).match(/\d+/);
      if (match) {
        const gradeNum = parseInt(match[0], 10);
        if (gradeNum >= 1 && gradeNum <= 6) primaryCount += 1;
        else if (gradeNum >= 7 && gradeNum <= 8) middleCount += 1;
        else if (gradeNum >= 9 && gradeNum <= 12) highCount += 1;
      }
    });
    const studentDistribution = [
      { division: 'Primary', count: primaryCount },
      { division: 'Middle', count: middleCount },
      { division: 'High', count: highCount }
    ];

    const fees = await prisma.fee.findMany({
      where: { paid: true, ...feeYearFilter, student: branchFilter },
      include: { student: { select: { grade: true } } }
    });
    let primaryRev = 0, middleRev = 0, highRev = 0;
    fees.forEach(f => {
      const match = String(f.student?.grade || '').match(/\d+/);
      const amount = Number(f.amount || 0);
      if (match) {
        const gradeNum = parseInt(match[0], 10);
        if (gradeNum >= 1 && gradeNum <= 6) primaryRev += amount;
        else if (gradeNum >= 7 && gradeNum <= 8) middleRev += amount;
        else if (gradeNum >= 9 && gradeNum <= 12) highRev += amount;
      }
    });
    const revenueByDivision = [
      { division: 'Primary School', revenue: primaryRev },
      { division: 'Middle School', revenue: middleRev },
      { division: 'High School', revenue: highRev }
    ];

    const activeSemester = await prisma.semester.findFirst({
      where: { isActive: true }
    });

    const grades = await prisma.grade.findMany({
      where: {
        student: branchFilter,
        ...(activeSemester ? { semesterId: activeSemester.id } : {})
      },
      include: { student: { select: { grade: true } } }
    });
    let pScore = 0, pCount = 0, mScore = 0, mCount = 0, hScore = 0, hCount = 0;
    grades.forEach(g => {
      const match = String(g.student?.grade || '').match(/\d+/);
      const percentage = Number(g.percentage || 0);
      if (match && percentage > 0) {
        const gradeNum = parseInt(match[0], 10);
        if (gradeNum >= 1 && gradeNum <= 6) { pScore += percentage; pCount++; }
        else if (gradeNum >= 7 && gradeNum <= 8) { mScore += percentage; mCount++; }
        else if (gradeNum >= 9 && gradeNum <= 12) { hScore += percentage; hCount++; }
      }
    });
    const divisionPerformance = [
      { division: 'Primary School', score: pCount > 0 ? Math.round(pScore / pCount) : null },
      { division: 'Middle School', score: mCount > 0 ? Math.round(mScore / mCount) : null },
      { division: 'High School', score: hCount > 0 ? Math.round(hScore / hCount) : null }
    ];

    const recentAuditLogs = await prisma.auditLog.findMany({
      where: branchId ? { branchId } : {},
      orderBy: { timestamp: 'desc' },
      take: 5,
      include: { user: { select: { name: true } } }
    });

    const studentsByClass = await prisma.student.groupBy({
      by: ['grade'],
      where: { user: { isActive: true }, ...branchFilter },
      _count: { _all: true }
    });

    const normalizeClassLabel = (value) => {
      const label = String(value ?? '').trim();
      if (!label) return 'Unassigned';
      return label.replace(/^(\w)/u, (c) => c.toUpperCase())
        .replace(/\b(grade|class|lkg|ukg|nursery)\b/gi, (w) =>
          w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
        );
    };

    const classSortWeight = (value) => {
      const label = normalizeClassLabel(value);
      const match = label.match(/\d+/);
      return match ? Number(match[0]) : Number.MAX_SAFE_INTEGER;
    };

    const compareClassLabels = (left, right) => {
      const leftWeight = classSortWeight(left);
      const rightWeight = classSortWeight(right);
      if (leftWeight !== rightWeight) {
        return leftWeight - rightWeight;
      }
      return normalizeClassLabel(left).localeCompare(normalizeClassLabel(right));
    };

    const studentsByClassFormatted = studentsByClass
      .map((entry) => ({
        className: normalizeClassLabel(entry.grade),
        studentCount: entry._count._all,
      }))
      .sort((left, right) => compareClassLabels(left.className, right.className));

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const unlockRequestsCount = await prisma.attendance.count({
      where: {
        OR: [
          { locked: true },
          {
            date: { lt: sevenDaysAgo },
            unlocked: false
          }
        ]
      }
    });

    res.status(200).json({
      totalStudents,
      totalTeachers,
      totalSubjects,
      totalCashiers,
      totalRevenue,        // active year only
      allTimeRevenue,      // all academic years combined
      activeYear,
      systemHealth,
      divisionPerformance,
      revenueByDivision,
      studentDistribution,
      studentsByClass: studentsByClassFormatted,
      unlockRequestsCount,
      recentAuditLogs
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

module.exports = { getAdminStats, getSuperAdminStats, getStudentPortalStats, getParentPortalStats, getTeacherPortalStats };
