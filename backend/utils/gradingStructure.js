/**
 * Shared helpers for resolving per-branch and school-wide grading structures.
 */

const normalizeBranchId = (value) => {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (!trimmed || trimmed === 'all' || trimmed === '__none__' || trimmed === 'null' || trimmed === 'undefined') {
    return null;
  }
  return trimmed;
};

const canManageAllBranches = (user) =>
  user?.role === 'SuperAdmin' || user?.scopeType === 'SchoolAdmin';

/**
 * Resolves the target branchId for grading-structure requests.
 * - SuperAdmin / SchoolAdmin can explicitly choose a branchId (or null for school-wide default).
 * - Branch-scoped users (BranchAdmin, LevelAdmin, Teacher, Student) are locked to their own branchId.
 * - Parent users resolve against their linked children's branches.
 */
async function resolveRequestedBranchId(prisma, req, { allowBody = false } = {}) {
  const user = req.user || {};

  if (canManageAllBranches(user)) {
    let raw = null;
    if (allowBody && req.body && Object.prototype.hasOwnProperty.call(req.body, 'branchId')) {
      raw = req.body.branchId;
    } else if (req.query && Object.prototype.hasOwnProperty.call(req.query, 'branchId')) {
      raw = req.query.branchId;
    } else if (req.headers?.['x-branch-id']) {
      raw = req.headers['x-branch-id'];
    } else if (req.branchFilter?.branchId) {
      raw = req.branchFilter.branchId;
    }
    return normalizeBranchId(raw);
  }

  if (user.role === 'Parent') {
    const requested = normalizeBranchId(req.query?.branchId || req.headers?.['x-branch-id']);
    const parent = await prisma.parent.findUnique({
      where: { userId: user._id },
      include: { children: { select: { branchId: true } } },
    });
    const childBranchIds = [...new Set((parent?.children || []).map((c) => c.branchId).filter(Boolean))];
    if (requested && childBranchIds.includes(requested)) {
      return requested;
    }
    return childBranchIds[0] || null;
  }

  // On read-only queries, teachers may request the branch of the class they are viewing.
  if (!allowBody && user.role === 'Teacher' && req.query && Object.prototype.hasOwnProperty.call(req.query, 'branchId')) {
    return normalizeBranchId(req.query.branchId);
  }

  return normalizeBranchId(user.branchId || req.branchFilter?.branchId);
}

/**
 * Validates that a non-null target branch exists and belongs to the SchoolAdmin's school (when scoped).
 */
async function validateTargetBranchAccess(prisma, req, targetBranchId) {
  if (!targetBranchId) {
    return { ok: true, branch: null };
  }

  const branch = await prisma.branch.findUnique({
    where: { id: targetBranchId },
    select: { id: true, name: true, schoolId: true },
  });

  if (!branch) {
    return { ok: false, status: 404, message: 'Branch not found.' };
  }

  if (req.user?.role !== 'SuperAdmin' && req.user?.schoolId && branch.schoolId !== req.user.schoolId) {
    return { ok: false, status: 403, message: 'Access Denied. Branch does not belong to your school.' };
  }

  return { ok: true, branch };
}

/**
 * Resolves the active GradingStructure for (academicYearId, branchId), falling back to
 * the school-wide default (branchId = null) for the same academic year.
 */
async function resolveGradingStructure(prisma, { academicYearId, branchId = null } = {}) {
  if (!academicYearId) return null;
  const normalizedBranchId = normalizeBranchId(branchId);

  if (normalizedBranchId) {
    const branchStructure = await prisma.gradingStructure.findFirst({
      where: {
        isActive: true,
        academicYearId,
        branchId: normalizedBranchId,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (branchStructure) return branchStructure;
  }

  return prisma.gradingStructure.findFirst({
    where: {
      isActive: true,
      academicYearId,
      branchId: null,
    },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Resolves the effective pass mark for a branch/academicYear, falling back to
 * global SystemSetting('grading').passMark and finally 50.
 */
async function resolveGradingPassMark(prisma, { academicYearId, branchId = null } = {}) {
  const structure = await resolveGradingStructure(prisma, { academicYearId, branchId });
  if (structure && structure.passMark !== null && structure.passMark !== undefined) {
    return Number(structure.passMark);
  }

  const gradingSetting = await prisma.systemSetting.findUnique({
    where: { key: 'grading' },
    select: { value: true },
  });
  let parsed = {};
  if (gradingSetting?.value && typeof gradingSetting.value === 'object') {
    parsed = gradingSetting.value;
  } else if (typeof gradingSetting?.value === 'string') {
    try {
      parsed = JSON.parse(gradingSetting.value);
    } catch {
      parsed = {};
    }
  }
  return Number(parsed.passMark || 50);
}

const isFilledComponentScore = (value) => {
  if (value === null || value === undefined || value === '') return false;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0;
};

/**
 * Returns true only when every required assessment component for the grade
 * has a non-empty, positive score (consistent with 0/null treated as ungraded "-").
 */
function isGradeComplete(grade, gradingStructure = null) {
  if (!grade) return false;
  const componentScores =
    grade.componentScores && typeof grade.componentScores === 'object' ? grade.componentScores : null;
  const marks = grade.marks && typeof grade.marks === 'object' ? grade.marks : null;

  const hasFilledField = (field) => {
    if (componentScores && Object.prototype.hasOwnProperty.call(componentScores, field)) {
      return isFilledComponentScore(componentScores[field]);
    }
    if (marks && Object.prototype.hasOwnProperty.call(marks, field)) {
      return isFilledComponentScore(marks[field]);
    }
    const lower = String(field || '').toLowerCase();
    return isFilledComponentScore(grade[field] ?? grade[lower]);
  };

  if (Array.isArray(gradingStructure?.components) && gradingStructure.components.length > 0) {
    return gradingStructure.components.every((c) => hasFilledField(c.name));
  }

  if (componentScores && Object.keys(componentScores).length > 0) {
    return Object.keys(componentScores).every((key) => hasFilledField(key));
  }

  return ['quiz', 'assignment', 'midterm', 'final'].every((key) => hasFilledField(key));
}

const cleanGradeName = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/grade|class/g, '');

/**
 * Checks whether a grade row has at least one filled assessment mark (explicit 0 counts as filled).
 */
function hasAnyFilledMark(grade) {
  if (!grade || typeof grade !== 'object') return false;
  const componentScores =
    grade.componentScores && typeof grade.componentScores === 'object' ? grade.componentScores : null;
  if (componentScores && Object.keys(componentScores).length > 0) {
    return Object.values(componentScores).some((v) => isFilledComponentScore(v));
  }
  const marks = grade.marks && typeof grade.marks === 'object' ? grade.marks : null;
  if (marks && Object.keys(marks).length > 0) {
    return Object.values(marks).some((v) => isFilledComponentScore(v));
  }
  return ['quiz', 'assignment', 'test', 'midterm', 'final'].some((k) => isFilledComponentScore(grade[k]));
}

/**
 * Resolves all distinct subjects registered for a class/grade/timetable
 * in the target academic year (deduplicated by normalized lowercase subject name).
 */
async function resolveClassRegisteredSubjects(
  prisma,
  { classId = null, branchId = null, gradeLevel = '', className = null, academicYearId = null } = {},
) {
  const cleanStudentGrade = cleanGradeName(gradeLevel || className || '');
  const resolvedClassName = className || gradeLevel || null;

  const [classSubjects, branchSubjects, timetableRows] = await Promise.all([
    classId && prisma.classSubject?.findMany
      ? Promise.resolve(prisma.classSubject.findMany({
          where: { classId },
          include: { subject: { select: { id: true, name: true } } },
        })).catch(() => [])
      : Promise.resolve([]),
    cleanStudentGrade && prisma.subject?.findMany
      ? Promise.resolve(prisma.subject.findMany({
          where: branchId
            ? { OR: [{ branchId }, { branchId: null }] }
            : {},
          select: { id: true, name: true, gradesOffered: true },
        })).catch(() => [])
      : Promise.resolve([]),
    classId && academicYearId && prisma.timetable?.findMany
      ? Promise.resolve(prisma.timetable.findMany({
          where: {
            classId,
            academicYearId,
            subjectId: { not: null },
          },
          include: { subject: { select: { id: true, name: true } } },
        })).catch(() => [])
      : Promise.resolve([]),
  ]);

  const byKey = new Map();
  const addSubject = (subj) => {
    if (!subj?.name) return;
    const norm = subj.name.trim().toLowerCase();
    if (!norm) return;
    if (!byKey.has(norm)) {
      byKey.set(norm, {
        subjectKey: String(subj.id || subj.name.trim()),
        subjectId: subj.id || null,
        subjectName: subj.name.trim(),
        classId,
        className: resolvedClassName,
      });
    }
  };

  (classSubjects || []).forEach((cs) => addSubject(cs.subject));
  (branchSubjects || []).forEach((s) => {
    const offered = Array.isArray(s.gradesOffered) ? s.gradesOffered : [];
    const matchesGrade = offered.some((g) => {
      const cleanOffered = cleanGradeName(g);
      return cleanOffered && cleanOffered === cleanStudentGrade;
    });
    if (matchesGrade) addSubject(s);
  });
  (timetableRows || []).forEach((t) => addSubject(t.subject));

  return Array.from(byKey.values());
}

/**
 * Resolves all distinct subjects registered for a student's grade/class/timetable
 * in the target academic year (deduplicated by normalized lowercase subject name).
 */
async function resolveEnrolledSubjectsForStudent(prisma, student, academicYearId) {
  if (!student) return [];
  const activeEnrollment = (student.enrollments || []).find((entry) => entry.academicYearId === academicYearId) || null;
  const gradeLevel = activeEnrollment?.grade || student.grade || '';
  const classId = activeEnrollment?.section?.classId || null;
  const className = activeEnrollment?.section?.class?.name || gradeLevel || null;

  return resolveClassRegisteredSubjects(prisma, {
    classId,
    branchId: student.branchId || null,
    gradeLevel,
    className,
    academicYearId,
  });
}

/**
 * Checks whether a SuperAdmin-controlled submission window flag inside
 * SystemSetting('grading') is currently open. Fails closed (false) on error.
 */
async function isSubmissionWindowOpen(prisma, flagName) {
  try {
    const row = await prisma.systemSetting.findUnique({ where: { key: 'grading' } });
    return Boolean(row?.value?.[flagName]);
  } catch {
    return false;
  }
}

module.exports = {
  normalizeBranchId,
  canManageAllBranches,
  resolveRequestedBranchId,
  validateTargetBranchAccess,
  resolveGradingStructure,
  resolveGradingPassMark,
  isGradeComplete,
  hasAnyFilledMark,
  cleanGradeName,
  resolveClassRegisteredSubjects,
  resolveEnrolledSubjectsForStudent,
  isSubmissionWindowOpen,
};
