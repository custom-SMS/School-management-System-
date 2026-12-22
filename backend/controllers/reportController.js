const prisma = require('../prisma');
const { sendSafeError } = require('../utils/errorHandler');
const { hasAdminBranchAccess } = require('../utils/branchAuth');

const normalizeLabel = (value) => {
  const label = String(value ?? '').trim();
  return label || 'Unassigned';
};

const classSortWeight = (value) => {
  const match = normalizeLabel(value).match(/\d+/);
  return match ? Number(match[0]) : Number.MAX_SAFE_INTEGER;
};

const compareLabels = (left, right) => {
  const lw = classSortWeight(left);
  const rw = classSortWeight(right);
  if (lw !== rw) return lw - rw;
  return normalizeLabel(left).localeCompare(normalizeLabel(right));
};

const round = (value) => Number(Number(value || 0).toFixed(2));

const toMonthKey = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

const getMonthRange = (monthKey) => {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(monthKey || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return {
    start: new Date(Date.UTC(year, month - 1, 1)),
    end: new Date(Date.UTC(year, month, 1)),
  };
};

// @desc    Academic report — grade performance & top performers per grade
// @route   GET /api/reports/academic
// @access  Private (Admin/SuperAdmin)
const getAcademicReport = async (req, res) => {
  try {
    const where = {};
    if (req.branchFilter && Object.keys(req.branchFilter).length > 0) {
      where.class = { ...(req.branchFilter || {}) };
    }
    if (req.academicYearFilter && Object.keys(req.academicYearFilter).length > 0) {
      Object.assign(where, req.academicYearFilter);
    }
    const grades = await prisma.grade.findMany({
      where,
      include: {
        student: {
          select: {
            id: true,
            grade: true,
            user: { select: { name: true } },
          },
        },
        class: { select: { name: true } },
      },
    });

    // Count unique subjects assessed
    const subjectSet = new Set();
    grades.forEach((g) => subjectSet.add(normalizeLabel(g.subject)));

    const overallAverage = grades.length
      ? round(grades.reduce((sum, g) => sum + Number(g.percentage || 0), 0) / grades.length)
      : 0;

    // Grade performance: group grade entries by the student's grade level (e.g. "Grade 10")
    // Then compute per-student averages and pick top 5 per grade level.
    // Only grade levels that have at least one mark entry are included.
    const gradeLevelMap = new Map(); // gradeName -> Map<studentId, { name, total, count }>

    grades.forEach((g) => {
      const gradeLevel = normalizeLabel(g.student?.grade);
      const studentId = g.studentId;
      const studentName = g.student?.user?.name || 'Student';

      if (!gradeLevelMap.has(gradeLevel)) gradeLevelMap.set(gradeLevel, new Map());
      const studentMap = gradeLevelMap.get(gradeLevel);

      if (!studentMap.has(studentId)) studentMap.set(studentId, { name: studentName, total: 0, count: 0 });
      const bucket = studentMap.get(studentId);
      bucket.total += Number(g.percentage || 0);
      bucket.count += 1;
    });

    // Build gradePerformance array — each entry is one grade level with its top 5 students
    const gradePerformance = Array.from(gradeLevelMap.entries())
      .sort((a, b) => compareLabels(a[0], b[0]))
      .map(([gradeLevel, studentMap]) => {
        const topStudents = Array.from(studentMap.values())
          .map((b) => ({
            name: b.name,
            averageScore: b.count ? round(b.total / b.count) : 0,
            entries: b.count,
          }))
          .sort((a, b) => b.averageScore - a.averageScore)
          .slice(0, 5);

        return {
          gradeLevel,
          topStudents,
        };
      });

    res.status(200).json({
      summary: {
        totalEntries: grades.length,
        overallAverage,
        subjectsAssessed: subjectSet.size,
        passRate: grades.length
          ? round((grades.filter((g) => Number(g.percentage || 0) >= 50).length / grades.length) * 100)
          : 0,
      },
      gradePerformance,
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Attendance report — school-wide attendance & tardiness
// @route   GET /api/reports/attendance
// @access  Private (Admin/SuperAdmin)
const getAttendanceReport = async (req, res) => {
  try {
    const where = {};
    const targetBranchId =
      req.branchFilter?.branchId ||
      (req.query.branchId && req.query.branchId !== 'all' ? req.query.branchId : null) ||
      (req.headers['x-branch-id'] && req.headers['x-branch-id'] !== 'all' ? req.headers['x-branch-id'] : null);

    if (targetBranchId) {
      where.class = { branchId: targetBranchId };
    }

    if (req.academicYearFilter?.academicYearId) {
      const yearId = req.academicYearFilter.academicYearId;
      where.OR = [
        { academicYearId: yearId },
        {
          academicYearId: null,
          class: {
            academicYearId: yearId,
            ...(targetBranchId ? { branchId: targetBranchId } : {}),
          },
        },
      ];
    }

    const attendances = await prisma.attendance.findMany({
      where,
      include: {
        class: {
          select: {
            id: true,
            name: true,
            subject: true,
            branch: { select: { id: true, name: true } },
          },
        },
        records: true,
      },
    });

    let present = 0;
    let absent = 0;
    let late = 0;

    const classMap = new Map();

    attendances.forEach((att) => {
      const classId = att.classId;
      if (!classMap.has(classId)) {
        classMap.set(classId, {
          classId,
          className: att.class?.name || 'Unknown class',
          subject: att.class?.subject || '',
          branchName: att.class?.branch?.name || null,
          sessions: 0, present: 0, absent: 0, late: 0, total: 0,
        });
      }
      const bucket = classMap.get(classId);
      bucket.sessions += 1;
      (att.records || []).forEach((r) => {
        bucket.total += 1;
        if (r.status === 'Present') { present += 1; bucket.present += 1; }
        else if (r.status === 'Late') { late += 1; bucket.late += 1; }
        else if (r.status === 'Absent') { absent += 1; bucket.absent += 1; }
      });
    });

    const totalRecords = present + absent + late;

    const byClass = Array.from(classMap.values())
      .map((b) => ({
        ...b,
        attendanceRate: b.total ? round(((b.present + b.late) / b.total) * 100) : 0,
        tardinessRate: b.total ? round((b.late / b.total) * 100) : 0,
      }))
      .sort((a, b) => compareLabels(a.className, b.className));

    res.status(200).json({
      summary: {
        totalSessions: attendances.length,
        totalRecords,
        present, absent, late,
        attendanceRate: totalRecords ? round(((present + late) / totalRecords) * 100) : 0,
        absenteeismRate: totalRecords ? round((absent / totalRecords) * 100) : 0,
        tardinessRate: totalRecords ? round((late / totalRecords) * 100) : 0,
      },
      byClass,
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Detailed attendance sessions & student records for a single class
// @route   GET /api/reports/attendance/:classId
// @access  Private (Admin/SuperAdmin)
const getAttendanceClassDetails = async (req, res) => {
  try {
    const { classId } = req.params;
    const klass = await prisma.class.findUnique({
      where: { id: classId },
      select: {
        id: true,
        name: true,
        subject: true,
        grade: true,
        stream: true,
        branchId: true,
        academicYearId: true,
        branch: { select: { id: true, name: true } },
      },
    });

    if (!klass) {
      return res.status(404).json({ message: 'Class not found.' });
    }

    if (!hasAdminBranchAccess(req, klass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    const where = { classId };
    if (req.academicYearFilter?.academicYearId) {
      const yearId = req.academicYearFilter.academicYearId;
      where.OR = [
        { academicYearId: yearId },
        { academicYearId: null, class: { academicYearId: yearId } },
      ];
    }

    const requestedMonth = typeof req.query?.month === 'string' ? req.query.month.trim() : '';
    let availableMonths = [];
    let selectedMonth = null;
    let attendanceWhere = where;

    if (requestedMonth) {
      const dateRows = await prisma.attendance.findMany({
        where,
        orderBy: { date: 'desc' },
        select: { date: true },
      });
      const seenMonths = new Set();
      dateRows.forEach((row) => {
        const mk = toMonthKey(row.date);
        if (mk && !seenMonths.has(mk)) {
          seenMonths.add(mk);
          availableMonths.push(mk);
        }
      });

      if (availableMonths.length > 0) {
        if (requestedMonth === 'latest' || !getMonthRange(requestedMonth)) {
          selectedMonth = availableMonths[0];
        } else {
          selectedMonth = requestedMonth;
        }
        const range = getMonthRange(selectedMonth);
        if (range) {
          attendanceWhere = {
            ...where,
            date: { gte: range.start, lt: range.end },
          };
        }
      }
    }

    const [attendances, classSections, enrollments] = await Promise.all([
      requestedMonth && !selectedMonth
        ? Promise.resolve([])
        : prisma.attendance.findMany({
            where: attendanceWhere,
            orderBy: { date: 'desc' },
            include: {
              recordedBy: { select: { id: true, name: true, role: true } },
              records: {
                include: {
                  student: {
                    select: {
                      id: true,
                      studentId: true,
                      grade: true,
                      user: { select: { name: true } },
                    },
                  },
                },
              },
            },
          }),
      prisma.section.findMany({
        where: { classId },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      prisma.enrollment.findMany({
        where: {
          section: { classId },
          ...(req.academicYearFilter?.academicYearId
            ? { academicYearId: req.academicYearFilter.academicYearId }
            : klass.academicYearId
            ? { academicYearId: klass.academicYearId }
            : {}),
        },
        select: {
          studentId: true,
          sectionId: true,
          section: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const studentSectionMap = new Map();
    (enrollments || []).forEach((e) => {
      if (e.studentId && e.section && !studentSectionMap.has(e.studentId)) {
        studentSectionMap.set(e.studentId, {
          sectionId: e.section.id,
          sectionName: e.section.name,
        });
      }
    });

    const hasSections = (classSections || []).length > 0 || studentSectionMap.size > 0;
    const sectionStatsMap = new Map();
    (classSections || []).forEach((sec) => {
      sectionStatsMap.set(sec.id, {
        id: sec.id,
        name: sec.name,
        present: 0,
        absent: 0,
        late: 0,
        total: 0,
      });
    });

    const statusOrder = { Absent: 0, Late: 1, Present: 2 };
    let totalPresent = 0;
    let totalAbsent = 0;
    let totalLate = 0;

    const sessions = attendances.map((att) => {
      let present = 0;
      let absent = 0;
      let late = 0;
      const records = (att.records || [])
        .map((r) => {
          if (r.status === 'Present') present += 1;
          else if (r.status === 'Absent') absent += 1;
          else if (r.status === 'Late') late += 1;
          const secInfo = studentSectionMap.get(r.studentId) || null;
          if (hasSections) {
            const secKey = secInfo?.sectionId || '__unassigned__';
            const secName = secInfo?.sectionName || 'Unassigned';
            if (!sectionStatsMap.has(secKey)) {
              sectionStatsMap.set(secKey, {
                id: secKey,
                name: secName,
                present: 0,
                absent: 0,
                late: 0,
                total: 0,
              });
            }
            const sb = sectionStatsMap.get(secKey);
            sb.total += 1;
            if (r.status === 'Present') sb.present += 1;
            else if (r.status === 'Absent') sb.absent += 1;
            else if (r.status === 'Late') sb.late += 1;
          }
          return {
            id: r.id,
            studentId: r.studentId,
            studentCode: r.student?.studentId || '—',
            studentName: r.student?.user?.name || 'Unknown Student',
            grade: r.student?.grade || klass.grade || '—',
            sectionId: secInfo?.sectionId || null,
            sectionName: secInfo?.sectionName || (hasSections ? 'Unassigned' : null),
            status: r.status,
          };
        })
        .sort((a, b) => {
          if (hasSections) {
            const secCmp = String(a.sectionName || '').localeCompare(String(b.sectionName || ''));
            if (secCmp !== 0) return secCmp;
          }
          const sa = statusOrder[a.status] ?? 3;
          const sb = statusOrder[b.status] ?? 3;
          if (sa !== sb) return sa - sb;
          return a.studentName.localeCompare(b.studentName);
        });

      totalPresent += present;
      totalAbsent += absent;
      totalLate += late;
      const total = records.length;

      return {
        id: att.id,
        date: att.date,
        locked: att.locked,
        unlocked: att.unlocked,
        recordedByName: att.recordedBy?.name || 'Staff',
        present,
        absent,
        late,
        total,
        attendanceRate: total ? round(((present + late) / total) * 100) : 0,
        tardinessRate: total ? round((late / total) * 100) : 0,
        records,
      };
    });

    const totalRecords = totalPresent + totalAbsent + totalLate;

    const sections = hasSections
      ? Array.from(sectionStatsMap.values())
          .map((s) => ({
            ...s,
            attendanceRate: s.total ? round(((s.present + s.late) / s.total) * 100) : 0,
          }))
          .sort((a, b) => compareLabels(a.name, b.name))
      : [];

    if (!requestedMonth) {
      const seenMonths = new Set();
      attendances.forEach((att) => {
        const mk = toMonthKey(att.date);
        if (mk && !seenMonths.has(mk)) {
          seenMonths.add(mk);
          availableMonths.push(mk);
        }
      });
    }

    res.status(200).json({
      class: {
        id: klass.id,
        name: klass.name,
        subject: klass.subject || 'General',
        grade: klass.grade || '',
        stream: klass.stream || '',
        branchName: klass.branch?.name || null,
      },
      selectedMonth,
      availableMonths,
      hasSections,
      sections,
      summary: {
        totalSessions: sessions.length,
        totalRecords,
        present: totalPresent,
        absent: totalAbsent,
        late: totalLate,
        attendanceRate: totalRecords ? round(((totalPresent + totalLate) / totalRecords) * 100) : 0,
        absenteeismRate: totalRecords ? round((totalAbsent / totalRecords) * 100) : 0,
        tardinessRate: totalRecords ? round((totalLate / totalRecords) * 100) : 0,
      },
      sessions,
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Enrollment report — demographics & new student stats
// @route   GET /api/reports/enrollment
// @access  Private (Admin/SuperAdmin)
const getEnrollmentReport = async (req, res) => {
  try {
    const where = {
      user: {
        isActive: true,
      },
      ...(req.branchFilter || {})
    };
    const students = await prisma.student.findMany({
      where,
      select: { id: true, grade: true, personalDetails: true, enrollmentDate: true }
    });

    const totalStudents = students.length;

    // By grade
    const gradeMap = new Map();
    students.forEach((s) => {
      const grade = normalizeLabel(s.grade);
      gradeMap.set(grade, (gradeMap.get(grade) || 0) + 1);
    });
    const byGrade = Array.from(gradeMap.entries())
      .map(([grade, count]) => ({
        grade,
        count,
        percentage: totalStudents ? round((count / totalStudents) * 100) : 0,
      }))
      .sort((a, b) => compareLabels(a.grade, b.grade));

    // By gender (read from personalDetails JSON)
    const genderMap = new Map();
    students.forEach((s) => {
      const raw = s.personalDetails && typeof s.personalDetails === 'object' ? s.personalDetails.gender : null;
      const gender = normalizeLabel(raw) === 'Unassigned' ? 'Unspecified' : normalizeLabel(raw);
      genderMap.set(gender, (genderMap.get(gender) || 0) + 1);
    });
    const byGender = Array.from(genderMap.entries())
      .map(([gender, count]) => ({
        gender,
        count,
        percentage: totalStudents ? round((count / totalStudents) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    // New students (last 30 days)
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const newLast30Days = students.filter((s) => s.enrollmentDate && new Date(s.enrollmentDate) >= thirtyDaysAgo).length;

    const activeYear = await prisma.academicYear.findFirst({ where: { isActive: true } });
    const enrollmentsThisYear = activeYear
      ? await prisma.enrollment.count({
        where: {
          academicYearId: activeYear.id,
          student: {
            user: {
              isActive: true,
            },
            ...(req.branchFilter || {})
          },
        },
      })
      : 0;

    res.status(200).json({
      summary: {
        totalStudents,
        gradeLevels: gradeMap.size,
        newLast30Days,
        activeYear: activeYear?.year || 'None',
        enrollmentsThisYear,
      },
      byGrade,
      byGender,
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Financial summary report — fee collections
// @route   GET /api/reports/financial
// @access  Private (Admin/SuperAdmin)
const getFinancialReport = async (req, res) => {
  try {
    const where = {};
    const targetBranchId = req.branchFilter?.branchId || 
      (req.query.branchId && req.query.branchId !== 'all' ? req.query.branchId : null) ||
      (req.headers['x-branch-id'] && req.headers['x-branch-id'] !== 'all' ? req.headers['x-branch-id'] : null);
      
    if (targetBranchId) {
      where.student = { branchId: targetBranchId };
    }
    if (req.academicYearFilter && Object.keys(req.academicYearFilter).length > 0) {
      Object.assign(where, req.academicYearFilter);
    }
    const fees = await prisma.fee.findMany({
      where,
      include: { student: { select: { grade: true } } }
    });

    let totalBilled = 0;
    let totalCollected = 0;
    let totalPending = 0;

    const monthMap = new Map();
    const gradeMap = new Map();

    fees.forEach((fee) => {
      const amount = Number(fee.amount || 0);
      totalBilled += amount;
      if (fee.paid) totalCollected += amount; else totalPending += amount;

      const month = normalizeLabel(fee.month);
      if (!monthMap.has(month)) monthMap.set(month, { month, billed: 0, collected: 0, pending: 0 });
      const mBucket = monthMap.get(month);
      mBucket.billed += amount;
      if (fee.paid) mBucket.collected += amount; else mBucket.pending += amount;

      const grade = normalizeLabel(fee.student?.grade);
      if (!gradeMap.has(grade)) gradeMap.set(grade, { grade, billed: 0, collected: 0, pending: 0 });
      const gBucket = gradeMap.get(grade);
      gBucket.billed += amount;
      if (fee.paid) gBucket.collected += amount; else gBucket.pending += amount;
    });

    const byMonth = Array.from(monthMap.values()).map((b) => ({
      ...b,
      billed: round(b.billed), collected: round(b.collected), pending: round(b.pending),
    }));

    const byGrade = Array.from(gradeMap.values())
      .map((b) => ({
        ...b,
        billed: round(b.billed), collected: round(b.collected), pending: round(b.pending),
        collectionRate: b.billed ? round((b.collected / b.billed) * 100) : 0,
      }))
      .sort((a, b) => compareLabels(a.grade, b.grade));

    res.status(200).json({
      summary: {
        totalBilled: round(totalBilled),
        totalCollected: round(totalCollected),
        totalPending: round(totalPending),
        collectionRate: totalBilled ? round((totalCollected / totalBilled) * 100) : 0,
        invoices: fees.length,
      },
      byMonth,
      byGrade,
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

module.exports = {
  getAcademicReport,
  getAttendanceReport,
  getAttendanceClassDetails,
  getEnrollmentReport,
  getFinancialReport,
};
