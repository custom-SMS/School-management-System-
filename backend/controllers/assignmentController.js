const prisma = require('../prisma');
const { getActiveAcademicYear } = require('../utils/academicYear');
const { ensureHomeroomAssignmentAllowed, resolveClassHomeroomTeacherId } = require('../utils/homeroomGuard');
const { isBranchScopedAdmin, hasAdminBranchAccess } = require('../utils/branchAuth');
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

const getAssignmentOptions = async (req, res) => {
  try {
    const teachers = await prisma.teacher.findMany({
      where: { ...(req.branchFilter || {}) },
      include: {
        user: { select: { id: true, name: true, email: true } }
      }
    });

    const classes = await prisma.class.findMany({
      where: { ...(req.branchFilter || {}) },
      orderBy: { name: 'asc' },
      include: {
        teacher: { select: { teacherId: true } },
        students: { select: { studentId: true } }
      }
    });

    const mappedTeachers = teachers.map(t => ({
      ...t,
      _id: t.id,
      user: t.user ? { ...t.user, _id: t.user.id } : null
    }));

    const mappedClasses = classes.map(c => ({
      ...c,
      _id: c.id,
      teacher: c.teacher,
      students: c.students.map(s => ({ _id: s.id, studentId: s.studentId }))
    }));

    const subjects = await prisma.subject.findMany({
      where: { ...(req.branchFilter || {}) },
      orderBy: { name: 'asc' }
    });

    const sections = await prisma.section.findMany({
      where: { class: { ...(req.branchFilter || {}) } },
      orderBy: [
        { class: { name: 'asc' } },
        { name: 'asc' }
      ],
      include: {
        class: { select: { id: true, name: true, stream: true } }
      }
    });

    const mappedSections = sections.map((s) => ({
      ...s,
      _id: s.id,
      className: s.class?.name || '',
      label: `${(s.class?.name || '').trim()}${s.class?.stream ? ` (${s.class.stream})` : ''} ${s.name || ''}`.trim()
    }));

    const specificClasses = Array.from({ length: 12 }, (_, index) => `Class ${index + 1}`);

    const unassignedSections = await prisma.section.findMany({
      where: {
        homeroomTeacherId: null,
        class: { ...(req.branchFilter || {}) }
      },
      include: {
        class: { select: { id: true, name: true, stream: true } }
      }
    });

    const unassignedClassesWithoutSections = await prisma.class.findMany({
      where: {
        teacherId: null,
        sections: { none: {} },
        ...(req.branchFilter || {})
      },
      select: { id: true, name: true, stream: true }
    });

    const mappedUnassignedClasses = unassignedClassesWithoutSections.map(c => ({
      id: c.id,
      _id: c.id,
      name: '',
      classId: c.id,
      class: c,
      label: `${c.name}${c.stream ? ` (${c.stream})` : ''}`.trim()
    }));

    const mergedUnassignedHomerooms = [
      ...unassignedSections,
      ...mappedUnassignedClasses
    ];

    // Dynamically calculate unassigned class/section subjects (classes/sections & offered subjects missing a teacher assignment)
    const activeSubjectAssignments = await prisma.teacherAssignment.findMany({
      where: {
        assignmentType: 'SubjectTeacher',
        class: { ...(req.branchFilter || {}) }
      },
      select: { classId: true, sectionId: true, subjectId: true }
    });

    const assignedSectionSet = new Set();
    const classWideAssignedSet = new Set();
    activeSubjectAssignments.forEach((a) => {
      if (a.sectionId) {
        assignedSectionSet.add(`${a.classId}_${a.sectionId}_${a.subjectId}`);
      } else {
        classWideAssignedSet.add(`${a.classId}_${a.subjectId}`);
      }
    });

    const assignedClassSubjects = await prisma.classSubject.findMany({
      where: {
        teacherId: { not: null },
        class: { ...(req.branchFilter || {}) }
      },
      select: { classId: true, subjectId: true }
    });
    const classSubjectAssignedSet = new Set(
      assignedClassSubjects.map((cs) => `${cs.classId}_${cs.subjectId}`)
    );

    const sectionsByClassId = new Map();
    mappedSections.forEach((sec) => {
      if (!sectionsByClassId.has(sec.classId)) sectionsByClassId.set(sec.classId, []);
      sectionsByClassId.get(sec.classId).push(sec);
    });

    const normalizeGradeString = (str) => {
      const match = String(str || '').match(/\d+/);
      return match ? `Grade ${match[0]}` : String(str || '').trim();
    };

    const dynamicUnassignedClassSubjects = [];

    for (const cls of classes) {
      const clsGradeNormalized = normalizeGradeString(cls.name);
      const clsSections = sectionsByClassId.get(cls.id) || [];

      for (const subj of subjects) {
        const grades = Array.isArray(subj.gradesOffered) ? subj.gradesOffered : [];
        const isOfferedForGrade = grades.length === 0 || grades.some(g => {
          const normG = normalizeGradeString(g);
          return normG === clsGradeNormalized || cls.name.toLowerCase().includes(String(g).toLowerCase());
        });

        if (!isOfferedForGrade) continue;

        if (clsSections.length > 0) {
          for (const sec of clsSections) {
            if (
              assignedSectionSet.has(`${cls.id}_${sec.id}_${subj.id}`) ||
              classWideAssignedSet.has(`${cls.id}_${subj.id}`)
            ) {
              continue;
            }
            dynamicUnassignedClassSubjects.push({
              id: `${cls.id}_${sec.id}_${subj.id}`,
              classId: cls.id,
              sectionId: sec.id,
              subjectId: subj.id,
              class: { id: cls.id, name: cls.name, stream: cls.stream },
              section: { id: sec.id, name: sec.name },
              subject: { id: subj.id, name: subj.name, department: subj.department, gradesOffered: subj.gradesOffered }
            });
          }
        } else {
          const key = `${cls.id}_${subj.id}`;
          if (classWideAssignedSet.has(key) || classSubjectAssignedSet.has(key)) continue;
          dynamicUnassignedClassSubjects.push({
            id: key,
            classId: cls.id,
            subjectId: subj.id,
            class: { id: cls.id, name: cls.name, stream: cls.stream },
            subject: { id: subj.id, name: subj.name, department: subj.department, gradesOffered: subj.gradesOffered }
          });
        }
      }
    }

    res.json({
      teachers: mappedTeachers,
      classes: mappedClasses,
      specificClasses,
      subjects,
      sections: mappedSections,
      unassignedSections: mergedUnassignedHomerooms,
      unassignedClassSubjects: dynamicUnassignedClassSubjects
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const createAssignment = async (req, res) => {
  try {
    const { teacherId, subjectId, sectionId, classId, classIds = [], specificClassNames = [], notes, assignmentType = 'SubjectTeacher', confirmOverride = false } = req.body;
    const normalizedClassIds = [...new Set([
      ...(Array.isArray(classIds) ? classIds : []),
      classId,
    ].filter(Boolean))];
    const normalizedSpecificClassNames = [...new Set((Array.isArray(specificClassNames) ? specificClassNames : []).filter(Boolean))];

    if (!teacherId) {
      return res.status(400).json({ message: 'teacherId is required' });
    }

    if (assignmentType === 'SubjectTeacher' && !subjectId) {
      return res.status(400).json({ message: 'subjectId is required for Subject Teacher assignments' });
    }

    if (!sectionId && !normalizedClassIds.length && !normalizedSpecificClassNames.length) {
      return res.status(400).json({ message: 'At least one class or section is required' });
    }

    if (!['SubjectTeacher', 'HomeRoomTeacher'].includes(assignmentType)) {
      return res.status(400).json({ message: 'Invalid assignment type. Must be SubjectTeacher or HomeRoomTeacher' });
    }

    // HomeRoomTeacher can only be assigned to one class at a time
    if (assignmentType === 'HomeRoomTeacher' && (normalizedClassIds.length + normalizedSpecificClassNames.length) > 1) {
      return res.status(400).json({ message: 'Home Room Teacher can only be assigned to one class at a time.' });
    }

    const branchId = req.branchFilter?.branchId || null;

    const teacher = await prisma.teacher.findUnique({
      where: { id: teacherId }
    });
    if (!teacher) {
      return res.status(404).json({ message: 'Teacher not found' });
    }
    if (branchId && teacher.branchId !== branchId) {
      return res.status(403).json({ message: 'Access denied. Teacher belongs to another branch.' });
    }

    if (subjectId) {
      const subject = await prisma.subject.findUnique({
        where: { id: subjectId },
        select: { id: true, branchId: true }
      });
      if (!subject) {
        return res.status(404).json({ message: 'Subject not found' });
      }
      if (subject.branchId && !hasAdminBranchAccess(req, subject.branchId)) {
        return res.status(403).json({ message: 'Access denied. Subject belongs to another branch.' });
      }
    }

    // Get the active academic year
    const activeYear = await getActiveAcademicYear({
      branchId: teacher?.branchId,
      selectedAcademicYear: req.selectedAcademicYear
    });

    if (!activeYear) {
      return res.status(400).json({ message: 'No active academic year found.' });
    }

    let resolvedClasses = [];
    let resolvedSection = null;

    if (sectionId) {
      resolvedSection = await prisma.section.findUnique({
        where: { id: sectionId },
        include: { class: true }
      });

      if (!resolvedSection) {
        return res.status(404).json({ message: 'Section not found' });
      }
      if (branchId && resolvedSection.class?.branchId !== branchId) {
        return res.status(403).json({ message: 'Access denied. Section belongs to another branch.' });
      }

      resolvedClasses = [{ id: resolvedSection.classId }];
    } else {
      const classes = normalizedClassIds.length ? await prisma.class.findMany({
        where: { id: { in: normalizedClassIds } }
      }) : [];
      if (classes.length !== normalizedClassIds.length) {
        return res.status(404).json({ message: 'One or more classes were not found' });
      }
      if (branchId && classes.some(c => c.branchId !== branchId)) {
        return res.status(403).json({ message: 'Access denied. One or more classes belong to another branch.' });
      }

      const specificClassDocs = [];
      for (const className of normalizedSpecificClassNames) {
        let existingClass = await prisma.class.findFirst({
          where: { name: className, branchId }
        });
        if (existingClass) {
          specificClassDocs.push(existingClass);
          continue;
        }

        const activeYear = await getActiveAcademicYear({
          branchId,
          selectedAcademicYear: req.selectedAcademicYear
        });
        if (!activeYear) {
          return res.status(400).json({ message: 'No active academic year found to create a new class.' });
        }

        const createdClass = await prisma.class.create({
          data: {
            name: className,
            subject: 'General',
            branch: branchId ? { connect: { id: branchId } } : undefined,
            academicYear: { connect: { id: activeYear.id } }
          }
        });
        specificClassDocs.push(createdClass);
      }

      resolvedClasses = [...classes, ...specificClassDocs];
    }

    if (assignmentType === 'HomeRoomTeacher') {
      if (resolvedClasses.length !== 1) {
        return res.status(400).json({ message: 'Home Room Teacher can only be assigned to one class at a time.' });
      }

      // Always run the homeroom guard so the same conflict message is shown across all branches/flows.
      // If sectionId is provided, pass excludeSectionId to allow overrides of the same section.
      const classIdForCheck = resolvedSection?.classId || resolvedClasses[0].id;

      const homeroomCheck = await ensureHomeroomAssignmentAllowed(prisma, {
        teacherId,
        classId: classIdForCheck,
        excludeSectionId: resolvedSection ? resolvedSection.id : null,
        academicYearId: activeYear.id
      });

      if (!homeroomCheck.ok) {
        return res.status(400).json({ message: homeroomCheck.message });
      }

      // Check if we'd be overriding an existing homeroom teacher on the target section/class
      if (!confirmOverride) {
        let previousTeacherName = null;
        let previousTeacherId = null;

        if (resolvedSection) {
          // Check if the section already has a different homeroom teacher
          const sectionWithTeacher = await prisma.section.findUnique({
            where: { id: resolvedSection.id },
            include: {
              homeroomTeacher: {
                include: { user: { select: { name: true } } }
              },
              class: { select: { name: true } }
            }
          });

          if (sectionWithTeacher?.homeroomTeacherId &&
            sectionWithTeacher.homeroomTeacherId !== teacherId) {
            previousTeacherName = sectionWithTeacher.homeroomTeacher?.user?.name ||
              sectionWithTeacher.homeroomTeacher?.teacherId || 'Unknown';
            previousTeacherId = sectionWithTeacher.homeroomTeacherId;
          }
        } else {
          // Also check the class-level homeroom teacher if assigning at class level
          const classWithTeacher = await prisma.class.findUnique({
            where: { id: classIdForCheck },
            include: {
              teacher: {
                include: { user: { select: { name: true } } }
              }
            }
          });

          if (classWithTeacher?.teacherId &&
            classWithTeacher.teacherId !== teacherId) {
            previousTeacherName = classWithTeacher.teacher?.user?.name ||
              classWithTeacher.teacher?.teacherId || 'Unknown';
            previousTeacherId = classWithTeacher.teacherId;
          }
        }

        if (previousTeacherId) {
          // Look up the new teacher's name for the confirmation message
          const newTeacher = await prisma.teacher.findUnique({
            where: { id: teacherId },
            include: { user: { select: { name: true } } }
          });
          const newTeacherName = newTeacher?.user?.name || newTeacher?.teacherId || 'Unknown';

          return res.status(409).json({
            message: `This section already has a homeroom teacher (${previousTeacherName}). ` +
              `Assigning ${newTeacherName} will replace them. Do you want to proceed?`,
            requiresConfirmation: true,
            overrideType: 'HomeRoomTeacher',
            previousTeacher: previousTeacherName,
            newTeacher: newTeacherName
          });
        }
      }
    }

    const targetSectionId = resolvedSection ? resolvedSection.id : null;

    if (assignmentType === 'SubjectTeacher' && !confirmOverride) {
      for (const selectedClass of resolvedClasses) {
        const existingSubjectAssignment = await prisma.teacherAssignment.findFirst({
          where: {
            classId: selectedClass.id,
            sectionId: targetSectionId,
            subjectId,
            assignmentType: 'SubjectTeacher',
            academicYearId: activeYear.id,
            teacherId: { not: teacherId }
          },
          include: {
            teacher: { include: { user: { select: { name: true } } } },
            subject: { select: { name: true } },
            section: { select: { name: true } }
          }
        });

        if (existingSubjectAssignment) {
          const previousTeacherName = existingSubjectAssignment.teacher?.user?.name || existingSubjectAssignment.teacher?.teacherId || 'Unknown';
          const newTeacher = await prisma.teacher.findUnique({
            where: { id: teacherId },
            include: { user: { select: { name: true } } }
          });
          const newTeacherName = newTeacher?.user?.name || newTeacher?.teacherId || 'Unknown';
          const subjName = existingSubjectAssignment.subject?.name || 'this subject';
          const sectionSuffix = resolvedSection?.name ? ` (Section ${resolvedSection.name})` : '';

          return res.status(409).json({
            message: `${subjName} in this class${sectionSuffix} is already assigned to ${previousTeacherName}. Assigning ${newTeacherName} will replace them. Do you want to proceed?`,
            requiresConfirmation: true,
            overrideType: 'SubjectTeacher',
            subjectName: subjName,
            previousTeacher: previousTeacherName,
            newTeacher: newTeacherName
          });
        }
      }
    }

    const assignments = [];
    for (const selectedClass of resolvedClasses) {
      const selectedClassId = selectedClass.id;

      if (assignmentType === 'SubjectTeacher') {
        // Clear any previous teacher assigned to the same subject in this class/section for the active year
        await prisma.teacherAssignment.deleteMany({
          where: {
            classId: selectedClassId,
            sectionId: targetSectionId,
            subjectId,
            assignmentType: 'SubjectTeacher',
            academicYearId: activeYear.id,
            teacherId: { not: teacherId }
          }
        });
      } else if (assignmentType === 'HomeRoomTeacher' && targetSectionId) {
        // Clear any previous homeroom assignment for this specific section only
        await prisma.teacherAssignment.deleteMany({
          where: {
            classId: selectedClassId,
            sectionId: targetSectionId,
            assignmentType: 'HomeRoomTeacher',
            academicYearId: activeYear.id,
            teacherId: { not: teacherId }
          }
        });
      }

      let assignment = await prisma.teacherAssignment.findFirst({
        where: {
          teacherId,
          classId: selectedClassId,
          sectionId: targetSectionId,
          subjectId,
          assignmentType,
          academicYearId: activeYear.id
        }
      });

      if (assignment) {
        assignment = await prisma.teacherAssignment.update({
          where: { id: assignment.id },
          data: { notes, assignmentType, subjectId, sectionId: targetSectionId }
        });
      } else {
        assignment = await prisma.teacherAssignment.create({
          data: {
            teacherId,
            classId: selectedClassId,
            sectionId: targetSectionId,
            subjectId,
            notes,
            assignmentType,
            assignedById: req.user._id,
            academicYearId: activeYear.id,
          }
        });
      }

      // Keep the class or section homeroom pointer in sync for HomeRoomTeacher assignments
      if (assignmentType === 'HomeRoomTeacher') {
        if (resolvedSection) {
          await prisma.section.update({
            where: { id: resolvedSection.id },
            data: { homeroomTeacherId: teacherId }
          });
        } else {
          await prisma.class.update({
            where: { id: selectedClassId },
            data: { teacher: { connect: { id: teacherId } } }
          });
        }
      } else if (assignmentType === 'SubjectTeacher' && selectedClassId && subjectId) {
        const existingClassSubject = await prisma.classSubject.findFirst({
          where: { classId: selectedClassId, subjectId }
        });
        if (existingClassSubject) {
          // Do not overwrite another section's teacher on ClassSubject when assigning section-specifically
          if (!targetSectionId || !existingClassSubject.teacherId) {
            await prisma.classSubject.update({
              where: { id: existingClassSubject.id },
              data: { teacherId }
            });
          }
        } else {
          await prisma.classSubject.create({
            data: {
              classId: selectedClassId,
              subjectId,
              teacherId
            }
          });
        }
      }

      assignments.push({
        ...assignment,
        _id: assignment.id,
        teacher: assignment.teacherId,
        class: assignment.classId,
        assignedBy: assignment.assignedById
      });
    }

    await invalidateClassroomsCache();

    res.status(201).json({ message: 'Teacher assignment saved successfully', assignments });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getMyAssignments = async (req, res) => {
  try {
    const teacher = await prisma.teacher.findUnique({
      where: { userId: req.user._id }
    });
    if (!teacher) {
      return res.status(404).json({ message: 'Teacher profile not found' });
    }

    // Resolve active academic year with teacher branch awareness
    const activeYear = await getActiveAcademicYear({ branchId: teacher.branchId || undefined });

    const classInclude = {
      students: {
        include: {
          user: { select: { id: true, name: true, email: true } },
          guardians: { select: { id: true, fullName: true, phone: true, email: true, relationship: true } }
        }
      },
      sections: {
        orderBy: { name: 'asc' },
        include: {
          enrollments: {
            where: { status: { in: ['Enrolled', 'Promoted', 'Repeated'] } },
            include: {
              student: {
                include: {
                  user: { select: { id: true, name: true, email: true } },
                  guardians: { select: { id: true, fullName: true, phone: true, email: true, relationship: true } }
                }
              }
            }
          }
        }
      }
    };

    const [assignments, classSubjectLinks] = await Promise.all([
      prisma.teacherAssignment.findMany({
        where: {
          teacherId: teacher.id,
          ...(activeYear ? { academicYearId: activeYear.id } : {})
        },
        include: {
          class: { include: classInclude },
          subject: true
        }
      }),
      prisma.classSubject?.findMany
        ? Promise.resolve(prisma.classSubject.findMany({
            where: {
              teacherId: teacher.id,
              ...(activeYear ? { class: { academicYearId: activeYear.id } } : {})
            },
            include: {
              class: { include: classInclude },
              subject: true
            }
          })).catch(() => [])
        : Promise.resolve([]),
    ]);

    const coveredClassSubjectKeys = new Set(
      assignments.map((a) => `${a.classId || ''}::${String(a.subject?.name || a.class?.subject || 'General').trim().toLowerCase()}`)
    );

    const synthesizedClassSubjects = (classSubjectLinks || [])
      .filter((cs) => {
        const key = `${cs.classId || ''}::${String(cs.subject?.name || cs.class?.subject || 'General').trim().toLowerCase()}`;
        return cs.class && !coveredClassSubjectKeys.has(key) && coveredClassSubjectKeys.add(key);
      })
      .map((cs) => ({
        id: `cs_${cs.classId}_${cs.subjectId}`,
        teacherId: cs.teacherId,
        classId: cs.classId,
        sectionId: null,
        subjectId: cs.subjectId,
        assignmentType: 'SubjectTeacher',
        academicYearId: cs.class?.academicYearId || activeYear?.id || null,
        class: cs.class,
        subject: cs.subject,
      }));

    const formatTeacherAssignment = (assignment) => {
      const cls = assignment.class;
      let students = [];
      let formattedSections = [];

      if (cls) {
        const allClassSections = cls.sections || [];
        const preferredYearId = cls.academicYearId || activeYear?.id || null;
        const yearMatchingSections = preferredYearId
          ? allClassSections.filter((s) => s.academicYearId === preferredYearId)
          : allClassSections;
        const effectiveSections = yearMatchingSections.length > 0 ? yearMatchingSections : allClassSections;

        const scopedSections = assignment.sectionId
          ? effectiveSections.filter((s) => s.id === assignment.sectionId)
          : effectiveSections;

        // Map student to section metadata
        const studentToSection = new Map();
        scopedSections.forEach(section => {
          const allEnrollments = section.enrollments || [];
          const yearEnrollments = preferredYearId
            ? allEnrollments.filter((e) => !e.academicYearId || e.academicYearId === preferredYearId)
            : allEnrollments;
          const activeEnrollments = yearEnrollments.length > 0 ? yearEnrollments : allEnrollments;
          activeEnrollments.forEach(e => {
            if (e.student) {
              studentToSection.set(e.student.id, {
                sectionId: section.id,
                sectionName: section.name
              });
            }
          });
        });

        // Prefer students from section enrollments; fall back to direct M2M
        const enrolledStudents = scopedSections
          .flatMap(section => {
            const allEnrollments = section.enrollments || [];
            const yearEnrollments = preferredYearId
              ? allEnrollments.filter((e) => !e.academicYearId || e.academicYearId === preferredYearId)
              : allEnrollments;
            const activeEnrollments = yearEnrollments.length > 0 ? yearEnrollments : allEnrollments;
            return activeEnrollments.map(e => e.student).filter(Boolean);
          });

        const source = enrolledStudents.length > 0 ? enrolledStudents : (assignment.sectionId ? [] : (cls.students || []));

        // De-duplicate by id
        const seen = new Set();
        students = source
          .filter(s => s && !seen.has(s.id) && seen.add(s.id))
          .map(student => {
            const sec = studentToSection.get(student.id);
            return {
              ...student,
              _id: student.id,
              sectionId: sec?.sectionId || student.sectionId || null,
              sectionName: sec?.sectionName || student.sectionName || null,
              user: student.user ? { ...student.user, _id: student.user.id } : null,
              guardians: student.guardians || []
            };
          });

        formattedSections = scopedSections.map(s => ({
          _id: s.id,
          id: s.id,
          name: s.name
        }));
      }

      return {
        ...assignment,
        _id: assignment.id,
        teacher: assignment.teacherId,
        class: cls ? {
          ...cls,
          _id: cls.id,
          subject: assignment.subject?.name || cls.subject || 'General',
          sections: formattedSections,
          students
        } : null
      };
    };

    const responseAssignments = [...assignments, ...synthesizedClassSubjects].map(formatTeacherAssignment);

    res.json(responseAssignments);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getAllAssignments = async (req, res) => {
  try {
    const where = {};
    if (req.branchFilter && Object.keys(req.branchFilter).length > 0) {
      where.class = { ...(req.branchFilter || {}) };
    }

    const assignments = await prisma.teacherAssignment.findMany({
      where,
      select: {
        id: true,
        teacherId: true,
        classId: true,
        sectionId: true,
        subjectId: true,
        assignmentType: true,
        notes: true,
        academicYearId: true,
        createdAt: true,
        teacher: {
          select: {
            id: true,
            teacherId: true,
            user: { select: { id: true, name: true, email: true } },
          },
        },
        subject: { select: { id: true, name: true } },
        section: { select: { id: true, name: true } },
        class: {
          select: {
            id: true,
            name: true,
            stream: true,
            grade: true,
            branchId: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Only load class students when not in lean mode, and fetch once per unique classId
    const classStudentsMap = new Map();
    if (req.query.lean !== 'true') {
      const uniqueClassIds = [...new Set(assignments.map((a) => a.classId).filter(Boolean))];
      if (uniqueClassIds.length > 0) {
        const [enrollments, legacyClasses] = await Promise.all([
          prisma.enrollment.findMany({
            where: {
              status: { in: ['Enrolled', 'Promoted', 'Repeated'] },
              section: { classId: { in: uniqueClassIds } },
            },
            select: {
              section: { select: { classId: true } },
              student: {
                select: {
                  id: true,
                  studentId: true,
                  grade: true,
                  user: { select: { id: true, name: true, email: true } },
                },
              },
            },
          }),
          prisma.class.findMany({
            where: { id: { in: uniqueClassIds } },
            select: {
              id: true,
              students: {
                select: {
                  id: true,
                  studentId: true,
                  grade: true,
                  user: { select: { id: true, name: true, email: true } },
                },
              },
            },
          }),
        ]);

        const enrolledByClass = new Map();
        enrollments.forEach((e) => {
          const cid = e.section?.classId;
          if (!cid || !e.student) return;
          if (!enrolledByClass.has(cid)) enrolledByClass.set(cid, []);
          enrolledByClass.get(cid).push(e.student);
        });

        const legacyByClass = new Map();
        legacyClasses.forEach((c) => {
          legacyByClass.set(c.id, c.students || []);
        });

        uniqueClassIds.forEach((cid) => {
          const enrolled = enrolledByClass.get(cid) || [];
          const source = enrolled.length > 0 ? enrolled : (legacyByClass.get(cid) || []);
          const seen = new Set();
          const deduped = source
            .filter((s) => s && !seen.has(s.id) && seen.add(s.id))
            .map((student) => ({
              ...student,
              _id: student.id,
              user: student.user ? { ...student.user, _id: student.user.id } : null,
            }));
          classStudentsMap.set(cid, deduped);
        });
      }
    }

    const responseAssignments = assignments.map((assignment) => {
      const cls = assignment.class;
      return {
        ...assignment,
        _id: assignment.id,
        teacher: assignment.teacher
          ? {
              ...assignment.teacher,
              _id: assignment.teacher.id,
              user: assignment.teacher.user
                ? { ...assignment.teacher.user, _id: assignment.teacher.user.id }
                : null,
            }
          : null,
        subject: assignment.subject ? { ...assignment.subject, _id: assignment.subject.id } : null,
        section: assignment.section ? { ...assignment.section, _id: assignment.section.id } : null,
        class: cls
          ? {
              ...cls,
              _id: cls.id,
              students: classStudentsMap.get(cls.id) || [],
            }
          : null,
      };
    });

    res.json(responseAssignments);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const removeHomeRoomAssignment = async (req, res) => {
  try {
    const { classId } = req.params;

    if (!classId) {
      return res.status(400).json({ message: 'classId is required' });
    }

    const klass = await prisma.class.findUnique({
      where: { id: classId },
      select: { id: true, name: true, teacherId: true, branchId: true }
    });

    if (!klass) {
      return res.status(404).json({ message: 'Class not found' });
    }

    if (!hasAdminBranchAccess(req, klass.branchId)) {
      return res.status(403).json({ message: 'Access denied. Class does not belong to your branch.' });
    }

    const previousTeacherId = klass.teacherId;

    const [deletedAssignments, clearedSections] = await prisma.$transaction(async (tx) => {
      const removedAssignments = await tx.teacherAssignment.deleteMany({
        where: { classId, assignmentType: 'HomeRoomTeacher' }
      });

      const cleared = previousTeacherId
        ? await tx.section.updateMany({
          where: {
            classId,
            homeroomTeacherId: previousTeacherId
          },
          data: { homeroomTeacherId: null }
        })
        : { count: 0 };

      return [removedAssignments, cleared];
    });

    const resolvedTeacherId = await resolveClassHomeroomTeacherId(prisma, classId, { fallbackToClass: false });
    const updatedClass = await prisma.class.update({
      where: { id: classId },
      data: {
        teacher: resolvedTeacherId ? { connect: { id: resolvedTeacherId } } : { disconnect: true }
      }
    });

    await invalidateClassroomsCache();

    return res.status(200).json({
      message: `Homeroom teacher removed from ${klass.name}.`,
      class: {
        ...updatedClass,
        _id: updatedClass.id
      },
      removedAssignments: deletedAssignments.count,
      clearedSections: clearedSections.count
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const deleteAssignment = async (req, res) => {
  try {
    const { id } = req.params;

    const assignment = await prisma.teacherAssignment.findUnique({
      where: { id },
      include: {
        class: { select: { id: true, branchId: true } },
        teacher: { select: { id: true, branchId: true } }
      }
    });

    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found.' });
    }

    if (isBranchScopedAdmin(req)) {
      const hasClassScope = Boolean(assignment.class);
      const hasTeacherScope = Boolean(assignment.teacher);
      if (!hasClassScope && !hasTeacherScope) {
        return res.status(403).json({ message: 'Access denied. Assignment branch ownership could not be verified.' });
      }
      if (hasClassScope && !hasAdminBranchAccess(req, assignment.class.branchId)) {
        return res.status(403).json({ message: 'Access denied. Assignment class belongs to another branch.' });
      }
      if (hasTeacherScope && !hasAdminBranchAccess(req, assignment.teacher.branchId)) {
        return res.status(403).json({ message: 'Access denied. Assignment teacher belongs to another branch.' });
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.teacherAssignment.delete({
        where: { id }
      });

      if (assignment.classId && assignment.subjectId && assignment.teacherId) {
        await tx.classSubject.updateMany({
          where: {
            classId: assignment.classId,
            subjectId: assignment.subjectId,
            teacherId: assignment.teacherId
          },
          data: { teacherId: null }
        });
      }

      if (assignment.assignmentType === 'HomeRoomTeacher' && assignment.classId && assignment.teacherId) {
        await tx.section.updateMany({
          where: assignment.sectionId
            ? { id: assignment.sectionId, homeroomTeacherId: assignment.teacherId }
            : { classId: assignment.classId, homeroomTeacherId: assignment.teacherId },
          data: { homeroomTeacherId: null }
        });
        const { resolveClassHomeroomTeacherId } = require('../utils/homeroomGuard');
        const resolvedTeacherId = await resolveClassHomeroomTeacherId(tx, assignment.classId, { fallbackToClass: false });
        await tx.class.update({
          where: { id: assignment.classId },
          data: { teacherId: resolvedTeacherId }
        });
      }
    });

    await invalidateClassroomsCache();

    return res.status(200).json({ message: 'Teacher assignment deleted successfully.' });
  } catch (error) {
    console.error('Error deleting assignment:', error);
    return sendSafeError(res, error);
  }
};

const updateAssignmentSection = async (req, res) => {
  try {
    const { id } = req.params;
    const { sectionId } = req.body;

    if (!sectionId) {
      return res.status(400).json({ message: 'sectionId is required.' });
    }

    const assignment = await prisma.teacherAssignment.findUnique({
      where: { id },
      include: {
        class: { select: { id: true, branchId: true, name: true } },
        teacher: { select: { id: true, branchId: true } },
        subject: { select: { id: true, name: true } }
      }
    });

    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found.' });
    }

    if (isBranchScopedAdmin(req)) {
      if (assignment.class && !hasAdminBranchAccess(req, assignment.class.branchId)) {
        return res.status(403).json({ message: 'Access denied. Assignment class belongs to another branch.' });
      }
      if (assignment.teacher && !hasAdminBranchAccess(req, assignment.teacher.branchId)) {
        return res.status(403).json({ message: 'Access denied. Assignment teacher belongs to another branch.' });
      }
    }

    const targetSection = await prisma.section.findUnique({
      where: { id: sectionId },
      include: {
        class: { select: { id: true, branchId: true, name: true } },
        homeroomTeacher: { include: { user: { select: { name: true } } } }
      }
    });

    if (!targetSection) {
      return res.status(404).json({ message: 'Section not found.' });
    }
    if (assignment.classId && targetSection.classId !== assignment.classId) {
      return res.status(400).json({ message: 'Selected section does not belong to this assignment class.' });
    }
    if (isBranchScopedAdmin(req) && !hasAdminBranchAccess(req, targetSection.class?.branchId)) {
      return res.status(403).json({ message: 'Access denied. Section belongs to another branch.' });
    }

    if (assignment.assignmentType === 'HomeRoomTeacher') {
      const homeroomCheck = await ensureHomeroomAssignmentAllowed(prisma, {
        teacherId: assignment.teacherId,
        classId: targetSection.classId,
        excludeSectionId: targetSection.id,
        academicYearId: assignment.academicYearId
      });
      if (!homeroomCheck.ok) {
        return res.status(400).json({ message: homeroomCheck.message });
      }
      if (targetSection.homeroomTeacherId && targetSection.homeroomTeacherId !== assignment.teacherId) {
        const prevName = targetSection.homeroomTeacher?.user?.name || targetSection.homeroomTeacher?.teacherId || 'another teacher';
        return res.status(409).json({
          message: `Section ${targetSection.name} already has a homeroom teacher (${prevName}).`
        });
      }
    } else if (assignment.assignmentType === 'SubjectTeacher' && assignment.subjectId) {
      const conflict = await prisma.teacherAssignment.findFirst({
        where: {
          id: { not: assignment.id },
          classId: targetSection.classId,
          sectionId: targetSection.id,
          subjectId: assignment.subjectId,
          assignmentType: 'SubjectTeacher',
          academicYearId: assignment.academicYearId,
          teacherId: { not: assignment.teacherId }
        },
        include: { teacher: { include: { user: { select: { name: true } } } } }
      });
      if (conflict) {
        const prevName = conflict.teacher?.user?.name || 'another teacher';
        return res.status(409).json({
          message: `${assignment.subject?.name || 'This subject'} in Section ${targetSection.name} is already assigned to ${prevName}.`
        });
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.teacherAssignment.update({
        where: { id: assignment.id },
        data: { sectionId: targetSection.id },
        include: {
          section: { select: { id: true, name: true } }
        }
      });

      if (assignment.assignmentType === 'HomeRoomTeacher') {
        await tx.section.update({
          where: { id: targetSection.id },
          data: { homeroomTeacherId: assignment.teacherId }
        });
      }

      return saved;
    });

    await invalidateClassroomsCache();

    return res.status(200).json({
      message: `Assigned to Section ${targetSection.name}.`,
      assignment: {
        ...updated,
        _id: updated.id,
        section: updated.section ? { ...updated.section, _id: updated.section.id } : null
      }
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

module.exports = { getAssignmentOptions, createAssignment, getMyAssignments, getAllAssignments, updateAssignmentSection, removeHomeRoomAssignment, deleteAssignment };
