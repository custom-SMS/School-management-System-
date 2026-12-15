const prisma = require('../prisma');
const { logActivity } = require('../middleware/auditLogger');
const { isRegistrationOpen } = require('../utils/academicYear');
const { seedSemestersForYear } = require('./semesterController');
const { generateEditToken } = require('../middleware/historicalEditProtection');
const { getNextGrade, isTerminalGrade } = require('../utils/gradeOrder');
const { sendSafeError, isPrismaOrInternalError, containsSensitiveLeak } = require('../utils/errorHandler');

// Validate a registration window pair. Returns an error string or null.
const validateWindow = (start, end) => {
  if (start && end && new Date(end) < new Date(start)) {
    return 'Registration end date cannot be before the start date.';
  }
  return null;
};

// Create a new Academic Year
const createAcademicYear = async (req, res) => {
  try {
    const { year, registrationStart, registrationEnd } = req.body;
    if (!year) {
      return res.status(400).json({ message: 'Academic year string (e.g. 2025/2026) is required.' });
    }

    const windowError = validateWindow(registrationStart, registrationEnd);
    if (windowError) {
      return res.status(400).json({ message: windowError });
    }

    const existing = await prisma.academicYear.findFirst({
      where: { year, branchId: null }
    });
    if (existing) {
      return res.status(400).json({ message: 'Academic year already exists.' });
    }

    const newYear = await prisma.academicYear.create({
      data: {
        year,
        isActive: false,
        registrationOpen: false,
        registrationStart: registrationStart ? new Date(registrationStart) : null,
        registrationEnd: registrationEnd ? new Date(registrationEnd) : null
      }
    });

    // Auto-seed Semester 1 and Semester 2 for the new year.
    await seedSemestersForYear(newYear.id);

    await logActivity(req.user._id, 'Create Academic Year', newYear.id, `Created academic year: ${year}`);

    const withSemesters = await prisma.academicYear.findUnique({
      where: { id: newYear.id },
      include: { semesters: { orderBy: { order: 'asc' } } },
    });
    res.status(201).json(withSemesters);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// Get all Academic Years (registrationOpen is computed live from the date window)
const getAcademicYears = async (req, res) => {
  try {
    const years = await prisma.academicYear.findMany({
      where: req.user?.role === 'SuperAdmin' ? {} : { isActive: true },
      orderBy: { year: 'desc' },
      include: { semesters: { orderBy: { order: 'asc' } } },
    });
    const withComputed = years.map((y) => ({
      ...y,
      registrationOpen: isRegistrationOpen(y)
    }));
    res.status(200).json(withComputed);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// Set an Academic Year as Active (only one can be active at a time)
const setActiveAcademicYear = async (req, res) => {
  try {
    const { id } = req.params;

    const target = await prisma.academicYear.findUnique({ where: { id } });
    if (!target) {
      return res.status(404).json({ message: 'Academic year not found.' });
    }

    await prisma.$transaction(async (tx) => {
      await tx.academicYear.updateMany({
        where: { id: { not: id } },
        data: { isActive: false }
      });
      await tx.academicYear.update({
        where: { id },
        data: { isActive: true }
      });

      await tx.semester.updateMany({ data: { isActive: false } });
      const firstSemester = await tx.semester.findFirst({
        where: { academicYearId: id },
        orderBy: { order: 'asc' }
      });
      if (firstSemester) {
        await tx.semester.update({ where: { id: firstSemester.id }, data: { isActive: true } });
      }
    });

    await logActivity(req.user._id, 'Set Active Academic Year', target.id, `Activated academic year: ${target.year}`);

    res.status(200).json({ message: `Academic year ${target.year} set as active.` });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// Clone the reusable school structure from an existing year into a target year.
const cloneAcademicYearStructure = async (req, res) => {
  try {
    const targetYearId = req.params.id;
    const { sourceAcademicYearId } = req.body;
    if (!sourceAcademicYearId || sourceAcademicYearId === targetYearId) {
      return res.status(400).json({ message: 'Choose a different source academic year.' });
    }

    const [targetYear, sourceYear] = await Promise.all([
      prisma.academicYear.findUnique({ where: { id: targetYearId } }),
      prisma.academicYear.findUnique({ where: { id: sourceAcademicYearId } }),
    ]);
    if (!targetYear || !sourceYear) {
      return res.status(404).json({ message: 'Source or target academic year was not found.' });
    }

    const sourceClasses = await prisma.class.findMany({
      where: { academicYearId: sourceAcademicYearId },
      include: { sections: true, classSubjects: true, assignments: true },
    });
    const [sourceFeeStructures, sourceGradingStructures] = await Promise.all([
      prisma.feeStructure.findMany({ where: { academicYearId: sourceAcademicYearId } }),
      prisma.gradingStructure.findMany({ where: { academicYearId: sourceAcademicYearId } }),
    ]);

    const result = { classes: 0, sections: 0, subjects: 0, teacherAssignments: 0, feeStructures: 0, gradingStructures: 0 };

    console.log('Starting transaction to clone structure...');
    await prisma.$transaction(async (tx) => {
      console.log(`Processing ${sourceClasses.length} classes...`);
      for (const sourceClass of sourceClasses) {
        console.log(`Processing class: ${sourceClass.name}`);
        let targetClass = await tx.class.findFirst({
          where: { branchId: sourceClass.branchId, name: sourceClass.name, academicYearId: targetYearId },
        });
        if (!targetClass) {
          targetClass = await tx.class.create({
            data: {
              name: sourceClass.name, grade: sourceClass.grade, teacherId: sourceClass.teacherId,
              subject: sourceClass.subject, schedule: sourceClass.schedule, branchId: sourceClass.branchId,
              levelId: sourceClass.levelId, stream: sourceClass.stream, academicYearId: targetYearId,
            },
          });
          result.classes += 1;
        }

        const sectionIdMap = new Map();
        for (const sourceSection of sourceClass.sections) {
          let targetSection = await tx.section.findFirst({
            where: { classId: targetClass.id, name: sourceSection.name, academicYearId: targetYearId },
          });
          if (!targetSection) {
            targetSection = await tx.section.create({ data: {
              name: sourceSection.name, classId: targetClass.id, academicYearId: targetYearId,
              capacity: sourceSection.capacity, homeroomTeacherId: sourceSection.homeroomTeacherId,
            }});
            result.sections += 1;
          }
          sectionIdMap.set(sourceSection.id, targetSection.id);
        }

        for (const sourceSubject of sourceClass.classSubjects) {
          const existing = await tx.classSubject.findUnique({
            where: { classId_subjectId: { classId: targetClass.id, subjectId: sourceSubject.subjectId } },
          });
          if (!existing) {
            await tx.classSubject.create({ data: { classId: targetClass.id, subjectId: sourceSubject.subjectId, teacherId: sourceSubject.teacherId } });
            result.subjects += 1;
          }
        }

        console.log(`Processing ${sourceClass.assignments.length} assignments for class ${sourceClass.name}...`);
        for (const sourceAssignment of sourceClass.assignments) {
          try {
            const clonedSectionId = sourceAssignment.sectionId
              ? (sectionIdMap.get(sourceAssignment.sectionId) || null)
              : null;
            const existing = await tx.teacherAssignment.findFirst({
              where: {
                teacherId: sourceAssignment.teacherId, classId: targetClass.id,
                sectionId: clonedSectionId,
                subjectId: sourceAssignment.subjectId, assignmentType: sourceAssignment.assignmentType,
                academicYearId: targetYearId,
              },
            });
            if (!existing) {
              await tx.teacherAssignment.create({ data: {
                teacherId: sourceAssignment.teacherId, classId: targetClass.id,
                sectionId: clonedSectionId,
                subjectId: sourceAssignment.subjectId,
                assignmentType: sourceAssignment.assignmentType, notes: sourceAssignment.notes,
                assignedById: req.user._id, academicYearId: targetYearId,
              }});
              result.teacherAssignments += 1;
            }
          } catch (err) {
            console.error('Error processing assignment:', err);
            throw err;
          }
        }
      }

      console.log('Processing fee structures...');
      for (const fee of sourceFeeStructures) {
        const existing = await tx.feeStructure.findFirst({ where: { branchId: fee.branchId, name: fee.name, academicYearId: targetYearId } });
        if (!existing) {
          await tx.feeStructure.create({ data: {
            name: fee.name, grade: fee.grade, branchId: fee.branchId, academicYearId: targetYearId,
            tuitionFee: fee.tuitionFee, registrationFee: fee.registrationFee, libraryFee: fee.libraryFee,
            labFee: fee.labFee, sportsFee: fee.sportsFee, otherFees: fee.otherFees, description: fee.description,
          }});
          result.feeStructures += 1;
        }
      }

      console.log('Processing grading structures...');
      for (const grading of sourceGradingStructures) {
        const existing = await tx.gradingStructure.findFirst({
          where: { branchId: grading.branchId, levelId: grading.levelId, academicYearId: targetYearId },
        });
        if (!existing) {
          await tx.gradingStructure.create({ data: {
            name: grading.name, branchId: grading.branchId, levelId: grading.levelId, academicYearId: targetYearId,
            quizWeight: grading.quizWeight, assignmentWeight: grading.assignmentWeight,
            midtermWeight: grading.midtermWeight, finalWeight: grading.finalWeight,
            components: grading.components, passMark: grading.passMark, isActive: grading.isActive,
          }});
          result.gradingStructures += 1;
        }
      }
      console.log('Transaction completed successfully');
    }, { timeout: 120000 });

    await logActivity(req.user._id, 'Clone Academic Year Structure', targetYearId,
      `Copied reusable structure from ${sourceYear.year} to ${targetYear.year}: ${JSON.stringify(result)}`);
    res.status(200).json({ message: 'Academic-year structure prepared successfully.', ...result });
  } catch (error) {
    return sendSafeError(res, error, { context: 'cloneAcademicYearStructure' });
  }
};

// Set / change the Registration Period (date window) for an Academic Year.
const updateRegistrationPeriod = async (req, res) => {
  try {
    const { id } = req.params;
    const { registrationStart, registrationEnd } = req.body;

    if (!registrationStart && !registrationEnd) {
      return res.status(400).json({ message: 'A registration start and/or end date is required.' });
    }

    const windowError = validateWindow(registrationStart, registrationEnd);
    if (windowError) {
      return res.status(400).json({ message: windowError });
    }

    const target = await prisma.academicYear.findUnique({ where: { id } });
    if (!target) {
      return res.status(404).json({ message: 'Academic year not found.' });
    }

    const updated = await prisma.academicYear.update({
      where: { id },
      data: {
        registrationStart: registrationStart ? new Date(registrationStart) : null,
        registrationEnd: registrationEnd ? new Date(registrationEnd) : null
      }
    });

    await logActivity(
      req.user._id,
      'Update Registration Period',
      target.id,
      `Set registration window for ${target.year}: ${registrationStart || '—'} → ${registrationEnd || '—'}`
    );

    res.status(200).json({ ...updated, registrationOpen: isRegistrationOpen(updated) });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// Confirm historical edit (for Super Admin) — returns a short-lived edit token
const confirmHistoricalEdit = async (req, res) => {
  try {
    const { reason, targetData } = req.body;

    if (!reason || reason.trim().length === 0) {
      return res.status(400).json({ message: 'Reason is required for historical edit' });
    }

    // Log the confirmation
    await logActivity(req.user._id, 'HISTORICAL_EDIT_CONFIRMED', null, {
      reason,
      targetData,
      timestamp: new Date()
    });

    // Generate temporary edit token (15-minute expiry)
    const editToken = generateEditToken({
      userId: req.user._id,
      reason,
      expiry: Date.now() + 15 * 60 * 1000
    });

    res.json({ editToken });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// Get the single active academic year with its semesters
const getActiveAcademicYear = async (req, res) => {
  try {
    const activeYear = await prisma.academicYear.findFirst({
      where: { isActive: true },
      include: { semesters: { orderBy: { order: 'asc' } } }
    });

    if (!activeYear) {
      return res.status(404).json({ message: 'No active academic year found' });
    }

    res.json({
      ...activeYear,
      registrationOpen: isRegistrationOpen(activeYear)
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// Archive all published/reviewed report cards for an academic year (year-end operation)
const archiveReportCards = async (req, res) => {
  try {
    const { id } = req.params;

    const year = await prisma.academicYear.findUnique({ where: { id } });
    if (!year) return res.status(404).json({ message: 'Academic year not found.' });

    const result = await prisma.reportCard.updateMany({
      where: {
        academicYearId: id,
        workflowStatus: { not: 'Draft' }
      },
      data: { status: 'Archived' }
    });

    await logActivity(
      req.user._id,
      'Archive Report Cards',
      id,
      `Archived ${result.count} report cards for academic year: ${year.year}`
    );

    res.json({
      message: `Archived ${result.count} report card(s) for ${year.year}.`,
      archivedCount: result.count
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// Bulk promote all currently Enrolled students from one year to the next grade in a target year.
// Accepts optional repeatedStudentIds: string[] — those students stay in same grade with status 'Repeated'.
// After creating each enrollment, attempts to auto-assign the student to a section in the target year
// (fills sections in alphabetical order up to their capacity).
const promoteStudentsBulk = async (req, res) => {
  try {
    const { id: targetYearId } = req.params;
    const { sourceAcademicYearId, repeatedStudentIds = [] } = req.body;

    if (!sourceAcademicYearId) {
      return res.status(400).json({ message: 'sourceAcademicYearId is required.' });
    }
    if (sourceAcademicYearId === targetYearId) {
      return res.status(400).json({ message: 'Source and target academic years must be different.' });
    }

    const [sourceYear, targetYear] = await Promise.all([
      prisma.academicYear.findUnique({ where: { id: sourceAcademicYearId } }),
      prisma.academicYear.findUnique({ where: { id: targetYearId } })
    ]);
    if (!sourceYear) return res.status(404).json({ message: 'Source academic year not found.' });
    if (!targetYear) return res.status(404).json({ message: 'Target academic year not found.' });

    // Fetch all active enrollments from the source year
    let enrollments = await prisma.enrollment.findMany({
      where: {
        academicYearId: sourceAcademicYearId,
        status: { in: ['Enrolled', 'Active', 'Promoted', 'enrolled', 'active'] }
      },
      include: { student: { select: { id: true, grade: true, studentId: true } } }
    });

    // Fallback: if no explicit enrollments exist, use all active students
    if (enrollments.length === 0) {
      const activeStudents = await prisma.student.findMany({
        where: { user: { isActive: true } },
        select: { id: true, grade: true, studentId: true }
      });
      enrollments = activeStudents.map((s) => ({ student: s, grade: s.grade }));
    }

    // Pre-load all sections in the target year, ordered alphabetically by name.
    // Used for auto-assigning sections by capacity (fill A → B → C ...).
    const targetSections = await prisma.section.findMany({
      where: { academicYearId: targetYearId },
      include: {
        class: { select: { name: true, stream: true } },
        _count: { select: { enrollments: true } }
      },
      orderBy: { name: 'asc' }
    });

    // Build a lookup: targetGrade → sections with remaining capacity (mutable count)
    const sectionsByGrade = {};
    for (const sec of targetSections) {
      const gradeKey = sec.class?.name || '';
      if (!sectionsByGrade[gradeKey]) sectionsByGrade[gradeKey] = [];
      sectionsByGrade[gradeKey].push({
        id: sec.id,
        capacity: sec.capacity,
        currentCount: sec._count.enrollments // incremented as we assign
      });
    }

    // Helper: find the first section for a grade that still has room
    const findAvailableSection = (grade) => {
      const sections = sectionsByGrade[grade] || [];
      return sections.find(s => s.currentCount < s.capacity) || null;
    };

    const repeatedSet = new Set(repeatedStudentIds);
    let promoted = 0;
    let graduated = 0;
    let repeated = 0;
    let skipped = 0;
    const errors = [];

    for (const enrollment of enrollments) {
      const student = enrollment.student;
      const currentGrade = enrollment.grade || student.grade;

      // Skip if already enrolled in target year
      const existing = await prisma.enrollment.findFirst({
        where: { studentId: student.id, academicYearId: targetYearId }
      });
      if (existing) { skipped++; continue; }

      try {
        // ── Repeated student ──────────────────────────────────────────────────
        if (repeatedSet.has(student.id)) {
          const section = findAvailableSection(currentGrade);
          await prisma.enrollment.create({
            data: {
              studentId: student.id,
              academicYearId: targetYearId,
              grade: currentGrade,
              status: 'Repeated',
              ...(section ? { sectionId: section.id } : {})
            }
          });
          if (section) section.currentCount++;
          // grade on Student record stays the same
          repeated++;
          continue;
        }

        // ── Graduating student ────────────────────────────────────────────────
        if (isTerminalGrade(currentGrade)) {
          await prisma.enrollment.create({
            data: {
              studentId: student.id,
              academicYearId: targetYearId,
              grade: currentGrade,
              status: 'Graduated'
            }
          });
          graduated++;
          continue;
        }

        // ── Unknown / unmapped grade ──────────────────────────────────────────
        const nextGrade = getNextGrade(currentGrade);
        if (!nextGrade) {
          errors.push({ studentId: student.studentId, error: `Unknown grade "${currentGrade}" — cannot determine next grade.` });
          continue;
        }

        // ── Normal promotion ──────────────────────────────────────────────────
        const section = findAvailableSection(nextGrade);
        await prisma.enrollment.create({
          data: {
            studentId: student.id,
            academicYearId: targetYearId,
            grade: nextGrade,
            status: 'Promoted',
            ...(section ? { sectionId: section.id } : {})
          }
        });
        if (section) section.currentCount++;
        await prisma.student.update({
          where: { id: student.id },
          data: { grade: nextGrade }
        });
        promoted++;

      } catch (err) {
        console.error('[bulkPromoteStudents] student promotion error:', student.studentId, err);
        const safeErr =
          !isPrismaOrInternalError(err) && !containsSensitiveLeak(err?.message)
            ? err.message
            : 'Failed to process student promotion.';
        errors.push({ studentId: student.studentId, error: safeErr });
      }
    }

    await logActivity(
      req.user._id,
      'Bulk Promote Students',
      targetYearId,
      `Bulk promotion from ${sourceYear.year} to ${targetYear.year}: ${promoted} promoted, ${graduated} graduated, ${repeated} repeated, ${skipped} skipped, ${errors.length} errors`
    );

    res.json({
      message: 'Bulk promotion complete.',
      promoted,
      graduated,
      repeated,
      skipped,
      errors,
      sourceYear: sourceYear.year,
      targetYear: targetYear.year
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// Get all students enrolled in a given academic year (for pre-promote review UI)
const getEnrolledStudents = async (req, res) => {
  try {
    const { id: academicYearId } = req.params;

    const year = await prisma.academicYear.findUnique({ where: { id: academicYearId } });
    if (!year) return res.status(404).json({ message: 'Academic year not found.' });

    const enrollments = await prisma.enrollment.findMany({
      where: {
        academicYearId,
        status: { in: ['Enrolled', 'Active', 'Promoted', 'enrolled', 'active'] }
      },
      include: {
        student: {
          select: {
            id: true,
            studentId: true,
            grade: true,
            user: { select: { name: true } }
          }
        },
        section: { select: { id: true, name: true } }
      },
      orderBy: [{ grade: 'asc' }, { student: { user: { name: 'asc' } } }]
    });

    const result = enrollments.map(e => ({
      enrollmentId: e.id,
      studentId: e.student.id,
      studentCode: e.student.studentId,
      name: e.student.user?.name || 'Unknown',
      grade: e.grade,
      section: e.section?.name || null,
      status: e.status
    }));

    res.json(result);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

module.exports = {
  createAcademicYear,
  getAcademicYears,
  setActiveAcademicYear,
  updateRegistrationPeriod,
  cloneAcademicYearStructure,
  confirmHistoricalEdit,
  getActiveAcademicYear,
  archiveReportCards,
  promoteStudentsBulk,
  getEnrolledStudents
};
