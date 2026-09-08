/**
 * Shared grade progression order — single source of truth for the backend.
 * Mirrors frontend/src/constants/school.js GRADES array exactly.
 *
 * Import this in any controller that needs to advance a student to the next grade
 * so that class names, promotion logic, and student grades all stay in sync.
 */

const GRADE_ORDER = [
  'Nursery',
  'LKG',
  'UKG',
  'Grade 1',
  'Grade 2',
  'Grade 3',
  'Grade 4',
  'Grade 5',
  'Grade 6',
  'Grade 7',
  'Grade 8',
  'Grade 9',
  'Grade 10',
  'Grade 11',
  'Grade 12',
];

/**
 * Returns the next grade after `currentGrade`, or null if it is the terminal grade.
 * @param {string} currentGrade
 * @returns {string|null}
 */
function getNextGrade(currentGrade) {
  const idx = GRADE_ORDER.indexOf(currentGrade);
  if (idx === -1 || idx === GRADE_ORDER.length - 1) return null;
  return GRADE_ORDER[idx + 1];
}

/**
 * Returns true if the student is in the final grade and will graduate.
 * @param {string} grade
 * @returns {boolean}
 */
function isTerminalGrade(grade) {
  return grade === GRADE_ORDER[GRADE_ORDER.length - 1];
}

module.exports = { GRADE_ORDER, getNextGrade, isTerminalGrade };
