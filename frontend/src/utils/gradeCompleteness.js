/**
 * Returns true when all assessment components for a grade item are filled.
 */
export function isPortalGradeComplete(grade) {
  if (typeof grade?.isComplete === 'boolean') return grade.isComplete;
  if (grade?.marks && typeof grade.marks === 'object' && Object.keys(grade.marks).length > 0) {
    return Object.values(grade.marks).every(
      (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0
    );
  }
  return grade?.percentage != null && Number.isFinite(Number(grade.percentage));
}

/**
 * Computes overall grade completeness and average for a parent child record.
 */
export function summarizeChildGrades(child) {
  const grades = child?.grades || [];
  const subjects = child?.subjects || [];
  const assignedCount = child?.assignedSubjectsCount || subjects.length || grades.length;
  const completedCount = (subjects.length > 0 ? subjects : grades).filter(isPortalGradeComplete).length;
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

/**
 * Returns the full subject list for a child, falling back to recorded grades
 * when `subjects` is absent.
 */
export function getChildSubjectRows(child) {
  const subjects = child?.subjects || [];
  if (subjects.length > 0) {
    return subjects.map((sub, idx) => ({
      id: sub.subjectKey || sub.subjectId || sub.gradeId || sub.subjectName || idx,
      subjectName: sub.subjectName || 'Subject',
      courseCode: sub.courseCode || null,
      percentage: sub.percentage,
      isComplete: Boolean(sub.isComplete),
      marks: sub.marks || null,
    }));
  }
  return (child?.grades || []).map((g, idx) => ({
    id: g._id || g.id || g.subject || idx,
    subjectName: g.subject || 'Subject',
    courseCode: g.classRef?.subject || null,
    percentage: g.percentage,
    isComplete: isPortalGradeComplete(g),
    marks: g.marks || null,
  }));
}
