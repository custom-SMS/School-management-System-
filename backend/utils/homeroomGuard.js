const formatClassLabel = (className) => {
  const clean = String(className || '').trim();
  if (/^(class|grade)\b/i.test(clean)) {
    return clean;
  }
  return `Class ${clean}`;
};

const formatSectionLabel = (section) => {
  const className = String(section?.class?.name || section?.className || '').trim();
  const sectionName = String(section?.name || '').trim();
  const classLabel = formatClassLabel(className);

  if (!className && !sectionName) {
    return 'Unknown section';
  }

  if (!sectionName) {
    return classLabel;
  }

  return `${classLabel} - Section ${sectionName}`.trim();
};

const addRemovalHint = (message) => `${message} Remove the teacher from the matching entry first, then assign another teacher.`;

const buildConflictMessage = async (prisma, conflict) => {
  if (!conflict) {
    return 'This teacher is already assigned as a homeroom teacher.';
  }

  if (conflict.type === 'section') {
    const sectionLabel = conflict.label || 'Unknown section';
    return `This teacher is already assigned as a homeroom teacher for ${sectionLabel}. Go to Sections and remove this teacher from that section first, then assign another teacher.`;
  }

  const className = String(conflict.label || 'Unknown class').replace(/^Class\s+/i, '');
  const relatedSections = await prisma.section.findMany({
    where: { classId: conflict.classId },
    select: { id: true, name: true }
  });

  const sectionNames = relatedSections.map((section) => String(section.name || '').trim()).filter(Boolean);
  const sectionHint = sectionNames.length
    ? ` If you want to unassign a specific section inside ${className}, go to Sections and remove it from ${className} - Section ${sectionNames[0]}.`
    : '';

  return `This teacher is already assigned as a homeroom teacher for ${conflict.label}. Go to Classes and remove this teacher from that class first, then assign another teacher.${sectionHint}`;
};

const resolveClassHomeroomTeacherId = async (prisma, classId, { fallbackToClass = true } = {}) => {
  if (!classId) return null;

  const [sectionHomeroom, assignmentHomeroom, classRecord] = await Promise.all([
    prisma.section.findFirst({
      where: {
        classId,
        homeroomTeacherId: { not: null }
      },
      orderBy: { createdAt: 'asc' },
      select: { homeroomTeacherId: true }
    }),
    prisma.teacherAssignment.findFirst({
      where: { classId, assignmentType: 'HomeRoomTeacher' },
      orderBy: { createdAt: 'asc' },
      select: { teacherId: true }
    }),
    prisma.class.findUnique({
      where: { id: classId },
      select: { teacherId: true }
    })
  ]);

  return sectionHomeroom?.homeroomTeacherId || assignmentHomeroom?.teacherId || (fallbackToClass ? classRecord?.teacherId : null) || null;
};

const buildConflictEntries = async (prisma, teacherId, excludeSectionId = null, excludeClassId = null, academicYearId = null) => {
  // Resolve active academic year if not provided, so conflict checks are
  // scoped to the current year only (not stale records from past years).
  let resolvedYearId = academicYearId;
  if (!resolvedYearId) {
    const activeYear = await prisma.academicYear.findFirst({ where: { isActive: true } });
    resolvedYearId = activeYear?.id || null;
  }

  const yearFilter = resolvedYearId ? { academicYearId: resolvedYearId } : {};

  const [teacherClasses, teacherSections, teacherAssignments] = await Promise.all([
    prisma.class.findMany({
      where: {
        teacherId,
        ...yearFilter,
        ...(excludeClassId ? { id: { not: excludeClassId } } : {})
      },
      select: { id: true, name: true }
    }),
    prisma.section.findMany({
      where: {
        homeroomTeacherId: teacherId,
        ...yearFilter,
        ...(excludeSectionId ? { id: { not: excludeSectionId } } : {})
      },
      include: {
        class: { select: { name: true } }
      }
    }),
    prisma.teacherAssignment.findMany({
      where: {
        teacherId,
        assignmentType: 'HomeRoomTeacher',
        ...yearFilter,
        ...(excludeClassId ? { classId: { not: excludeClassId } } : {}),
        ...(excludeSectionId ? { OR: [{ sectionId: null }, { sectionId: { not: excludeSectionId } }] } : {})
      },
      select: {
        classId: true,
        sectionId: true,
        section: {
          select: {
            id: true,
            name: true,
            classId: true,
            class: { select: { name: true } }
          }
        }
      }
    })
  ]);

  const assignmentClassIds = [...new Set(teacherAssignments.map((item) => item.classId).filter(Boolean))];
  const assignmentClasses = assignmentClassIds.length
    ? await prisma.class.findMany({
        where: { id: { in: assignmentClassIds } },
        select: { id: true, name: true }
      })
    : [];

  const assignmentClassMap = new Map(assignmentClasses.map((item) => [item.id, item.name]));

  const entries = [
    ...teacherClasses.map((item) => ({
      type: 'class',
      classId: item.id,
      label: formatClassLabel(item.name)
    })),
    ...teacherSections.map((item) => ({
      type: 'section',
      classId: item.classId,
      label: formatSectionLabel(item)
    })),
    ...teacherAssignments
      .filter((item) => item.classId)
      .map((item) => {
        if (item.sectionId) {
          return {
            type: 'section',
            sectionId: item.sectionId,
            classId: item.classId,
            label: formatSectionLabel(item.section || { className: assignmentClassMap.get(item.classId) || 'Unknown class' })
          };
        }
        return {
          type: 'class',
          classId: item.classId,
          label: formatClassLabel(assignmentClassMap.get(item.classId) || 'Unknown class')
        };
      })
  ];

  const seen = new Set();
  return entries.filter((entry) => {
    const key = `${entry.type}:${entry.classId}:${entry.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const ensureHomeroomAssignmentAllowed = async (prisma, { teacherId, classId = null, excludeSectionId = null, excludeClassId = null, academicYearId = null }) => {
  if (!teacherId) {
    return { ok: false, message: 'teacherId is required.' };
  }

  const conflicts = await buildConflictEntries(prisma, teacherId, excludeSectionId, excludeClassId, academicYearId);

  if (!classId) {
    if (conflicts.length > 0) {
      return {
        ok: false,
        message: await buildConflictMessage(prisma, conflicts[0])
      };
    }

    return { ok: true };
  }

  const conflictingEntries = conflicts.filter((entry) => {
    // If it's a different class, it's always a conflict
    if (entry.classId !== classId) return true;

    // If it's the same class:
    // If we are assigning to a section (excludeSectionId is provided) and the teacher is already assigned class-wide, it's a conflict
    if (excludeSectionId && entry.type === 'class') return true;

    return false;
  });

  if (conflictingEntries.length > 0) {
    return {
      ok: false,
      message: await buildConflictMessage(prisma, conflictingEntries[0])
    };
  }

  // Check if the teacher is already assigned to a section (other than excludeSectionId)
  const teacherSectionConflicts = conflicts.filter(c => c.type === 'section');
  if (teacherSectionConflicts.length > 0) {
    return {
      ok: false,
      message: `This teacher is already assigned as a homeroom teacher for ${teacherSectionConflicts[0].label}. A teacher can only be a homeroom teacher for one section.`
    };
  }

  return { ok: true };
};

// Check if a teacher is authorized to access a specific section
const isTeacherHomeroomForSection = async (prisma, { teacherId, sectionId, classId }) => {
  if (!teacherId) return false;
  
  // If sectionId is provided, check direct section assignment
  if (sectionId) {
    const section = await prisma.section.findUnique({
      where: { id: sectionId },
      select: { homeroomTeacherId: true, classId: true }
    });
    
    if (section?.homeroomTeacherId === teacherId) return true;
  }
  
  // If classId is provided, check if teacher is homeroom for any section in that class
  if (classId) {
    const section = await prisma.section.findFirst({
      where: { 
        classId,
        homeroomTeacherId: teacherId
      },
      select: { id: true }
    });
    
    if (section) return true;
  }
  
  return false;
};

module.exports = { ensureHomeroomAssignmentAllowed, resolveClassHomeroomTeacherId, isTeacherHomeroomForSection };