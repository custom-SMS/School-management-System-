/**
 * Shared branch-level authorization and student-class relationship helpers.
 *
 * Preserves existing role & scope semantics:
 * - SuperAdmin: unrestricted across all branches (even when X-Branch-Id is set).
 * - SchoolAdmin: school-wide across all branches unless an explicit X-Branch-Id filter is active.
 * - BranchAdmin / LevelAdmin / unscoped Admin: locked to their assigned branch; missing branch fails closed.
 * - Teacher / other roles: not treated as branch-scoped admins (handled by role/assignment checks).
 */

const cleanGradeName = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/grade|class/g, '');

/**
 * Resolve the effective branch restriction for a staff request (Admin or Cashier).
 * Returns { scoped: boolean, branchId: string | null }.
 * When scoped is true and branchId is '__none__' or falsy, access must fail closed.
 */
function getAdminBranchScope(req) {
  const user = req?.user;
  if (!user) {
    return { scoped: true, branchId: '__none__' };
  }

  if (user.role === 'SuperAdmin') {
    return { scoped: false, branchId: null };
  }

  if (user.role === 'Cashier') {
    const assignedBranchId = req.branchFilter?.branchId || user.branchId || '__none__';
    return { scoped: true, branchId: assignedBranchId };
  }

  if (user.role !== 'Admin') {
    return { scoped: false, branchId: null };
  }

  if (user.scopeType === 'SchoolAdmin') {
    const selectedBranchId = req.branchFilter?.branchId || null;
    if (selectedBranchId) {
      return { scoped: true, branchId: selectedBranchId };
    }
    return { scoped: false, branchId: null };
  }

  // BranchAdmin, LevelAdmin, or Admin without a SchoolAdmin scope:
  // Always enforce branch scoping and fail closed when branchId is missing.
  const assignedBranchId = req.branchFilter?.branchId || user.branchId || '__none__';
  return { scoped: true, branchId: assignedBranchId };
}

function isBranchScopedAdmin(req) {
  return getAdminBranchScope(req).scoped;
}

/**
 * Verify whether the requesting admin is allowed to mutate a resource owned by resourceBranchId.
 * Returns true for SuperAdmin, unscoped SchoolAdmin, and non-Admin roles (handled elsewhere).
 * For scoped Admins, requires a valid assigned branchId matching resourceBranchId.
 */
function hasAdminBranchAccess(req, resourceBranchId) {
  const { scoped, branchId } = getAdminBranchScope(req);
  if (!scoped) return true;
  if (!branchId || branchId === '__none__') return false;
  return Boolean(resourceBranchId) && resourceBranchId === branchId;
}

/**
 * Validate that every submitted student legitimately belongs to targetClass
 * in targetYearId, respecting historical/transferred enrollments while rejecting
 * cross-branch or mismatched class/student combinations.
 */
async function validateStudentsForClass(
  prismaClient,
  { targetClass, targetYearId, studentIds = [], req, isHistoricalEdit = false }
) {
  const uniqueStudentIds = [...new Set((studentIds || []).filter(Boolean))];
  if (uniqueStudentIds.length === 0) {
    return { ok: true, students: [] };
  }

  const students = await prismaClient.student.findMany({
    where: { id: { in: uniqueStudentIds } },
    select: {
      id: true,
      branchId: true,
      grade: true,
      classes: {
        where: { id: targetClass.id },
        select: { id: true },
      },
      enrollments: {
        where: targetYearId ? { academicYearId: targetYearId } : undefined,
        select: {
          id: true,
          academicYearId: true,
          grade: true,
          stream: true,
          sectionId: true,
          status: true,
          section: {
            select: {
              id: true,
              classId: true,
            },
          },
        },
      },
    },
  });

  if (students.length !== uniqueStudentIds.length) {
    return {
      ok: false,
      status: 404,
      message: 'One or more selected students were not found.',
    };
  }

  const scopedAdmin = isBranchScopedAdmin(req);
  const classBranchId = targetClass.branchId || null;
  const classGradeClean = cleanGradeName(targetClass.grade || targetClass.name);

  for (const student of students) {
    const yearEnrollment = targetYearId
      ? (student.enrollments || []).find((e) => e.academicYearId === targetYearId)
      : (student.enrollments || [])[0];

    const enrolledClassId = yearEnrollment?.section?.classId || null;

    // 1. Enrolled in a section belonging to targetClass for the target academic year:
    //    Valid even if Student.branchId later changed after a transfer.
    if (enrolledClassId && enrolledClassId === targetClass.id) {
      continue;
    }

    // 2. Enrolled in a section of a DIFFERENT class in the target academic year:
    if (enrolledClassId && enrolledClassId !== targetClass.id) {
      if (scopedAdmin && !hasAdminBranchAccess(req, student.branchId)) {
        return {
          ok: false,
          status: 403,
          message: 'Access denied. One or more students belong to another branch.',
        };
      }
      return {
        ok: false,
        status: 400,
        message: 'One or more students are not enrolled in the target class.',
      };
    }

    // 3. No section assignment yet in targetYearId (e.g. newly registered or repeated):
    //    Check direct class membership (Class.students) or same-branch/same-grade enrollment.
    const isDirectClassMember =
      Array.isArray(student.classes) && student.classes.some((c) => c.id === targetClass.id);

    const enrollmentGradeClean = yearEnrollment ? cleanGradeName(yearEnrollment.grade) : '';
    const hasSameGradeUnsectionedEnrollment =
      Boolean(yearEnrollment && !yearEnrollment.sectionId) &&
      Boolean(classGradeClean && enrollmentGradeClean && classGradeClean === enrollmentGradeClean) &&
      (!targetClass.stream || !yearEnrollment.stream || targetClass.stream === yearEnrollment.stream);

    if (scopedAdmin && !hasAdminBranchAccess(req, student.branchId)) {
      return {
        ok: false,
        status: 403,
        message: 'Access denied. One or more students belong to another branch.',
      };
    }

    if (classBranchId && student.branchId && student.branchId !== classBranchId) {
      // Allow historical SuperAdmin corrections if the student is directly attached to that archived class
      if (!(isHistoricalEdit && isDirectClassMember)) {
        return {
          ok: false,
          status: scopedAdmin ? 403 : 400,
          message: scopedAdmin
            ? 'Access denied. One or more students belong to another branch.'
            : 'One or more students belong to another branch and are not enrolled in this class.',
        };
      }
    }

    if (!isDirectClassMember && !hasSameGradeUnsectionedEnrollment) {
      return {
        ok: false,
        status: 400,
        message: 'One or more students do not belong to the target class.',
      };
    }
  }

  return { ok: true, students };
}

module.exports = {
  getAdminBranchScope,
  isBranchScopedAdmin,
  hasAdminBranchAccess,
  validateStudentsForClass,
};
