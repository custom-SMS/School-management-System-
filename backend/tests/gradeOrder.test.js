const { GRADE_ORDER, getNextGrade, isTerminalGrade } = require('../utils/gradeOrder');

describe('Grade Progression Utility (gradeOrder)', () => {
  test('GRADE_ORDER contains the expected 15 grades in sequence', () => {
    expect(GRADE_ORDER).toEqual([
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
    ]);
  });

  test('getNextGrade correctly transitions early education grades', () => {
    expect(getNextGrade('Nursery')).toBe('LKG');
    expect(getNextGrade('LKG')).toBe('UKG');
    expect(getNextGrade('UKG')).toBe('Grade 1');
  });

  test('getNextGrade advances numbered grades correctly', () => {
    expect(getNextGrade('Grade 1')).toBe('Grade 2');
    expect(getNextGrade('Grade 5')).toBe('Grade 6');
    expect(getNextGrade('Grade 11')).toBe('Grade 12');
  });

  test('getNextGrade returns null for Grade 12 (terminal grade)', () => {
    expect(getNextGrade('Grade 12')).toBeNull();
  });

  test('getNextGrade returns null for unknown grades', () => {
    expect(getNextGrade('Kindergarten')).toBeNull();
    expect(getNextGrade('Unknown Grade')).toBeNull();
  });

  test('isTerminalGrade identifies Grade 12 as terminal', () => {
    expect(isTerminalGrade('Grade 12')).toBe(true);
    expect(isTerminalGrade('Grade 11')).toBe(false);
    expect(isTerminalGrade('Nursery')).toBe(false);
  });
});
