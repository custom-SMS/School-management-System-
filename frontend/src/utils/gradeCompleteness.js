/**
 * Returns true when all assessment components for a grade item are filled.
 */
export function isPortalGradeComplete(grade) {
  if (typeof grade?.isComplete === 'boolean') return grade.isComplete;
  if (grade?.marks && typeof grade.marks === 'object' && Object.keys(grade.marks).length > 0) {
    return Object.values(grade.marks).every((v) => v !== null && v !== undefined && Number(v) > 0);
  }
  return grade?.percentage != null && Number.isFinite(Number(grade.percentage));
}

/**
 * Computes overall grade completeness and average for a parent child record.
 */
export function summarizeChildGrades(child) {
  const grades = child?.grades || [];
  const assignedCount = child?.assignedSubjectsCount || child?.subjects?.length || grades.length;
  const completedCount = grades.filter(isPortalGradeComplete).length;
  const allComplete =
    child?.allAssessmentsComplete !== undefined
      ? Boolean(child.allAssessmentsComplete)
      : grades.length > 0 && grades.length >= assignedCount && grades.every(isPortalGradeComplete);

  const avgExact = allComplete
    ? grades.reduce((sum, g) => sum + Number(g.percentage || 0), 0) / grades.length
    : null;

  return {
    grades,
    assignedCount,
    completedCount,
    allComplete,
    avgExact,
  };
}
