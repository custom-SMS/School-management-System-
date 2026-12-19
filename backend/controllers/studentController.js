const prisma = require('../prisma');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { isRegistrationOpen, getActiveAcademicYear, resolveYearFromRequest } = require('../utils/academicYear');
const { sendGuardianCredentialsEmail, sendAccountActivationEmail } = require('../utils/emailService');
const { createStudentSchema, updateStudentSchema, isNonEmptyString } = require('../utils/validation');
const { getAdminBranchScope, hasAdminBranchAccess } = require('../utils/branchAuth');
const { createActivationToken, buildActivationUrl } = require('../utils/activationToken');
const { sendSafeError } = require('../utils/errorHandler');
const { bumpUserSessionVersion } = require('../utils/sessionRevocation');
const { resolveGradingStructure, isGradeComplete } = require('../utils/gradingStructure');

const resolveGradeSubjectName = (grade) => {
  if (!grade) return 'Subject';
  return grade.subjectRef?.name || grade.subject || grade.class?.subject || 'Subject';
};

const resolveGradeSubjectKey = (grade) => {
  return String(grade.subjectId || grade.subjectRef?.id || resolveGradeSubjectName(grade));
};

const resolveGradeCourseCode = (grade) => {
  if (!grade) return null;
  return grade.class?.subject || grade.subject || null;
};

const normalizeNumeric = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num === 0) return null;
  return num;
};

const getGradeComponentScore = (grade, field) => {
  const componentScores = grade.componentScores && typeof grade.componentScores === 'object' ? grade.componentScores : {};
  const marks = grade.marks && typeof grade.marks === 'object' ? grade.marks : {};
  if (Object.prototype.hasOwnProperty.call(componentScores, field)) {
    return normalizeNumeric(componentScores[field]);
  }
  if (Object.prototype.hasOwnProperty.call(marks, field)) {
    return normalizeNumeric(marks[field]);
  }
  const lower = String(field || '').toLowerCase();
  return normalizeNumeric(grade[field] ?? grade[lower]);
};

const resolveGradingComponentDefs = (weights) => {
  if (Array.isArray(weights?.components) && weights.components.length > 0) {
    return weights.components.map((c) => ({
      field: c.name,
      label: c.name,
      weight: Number(c.weight) || 0,
    }));
  }
  const w = weights || { quizWeight: 10, assignmentWeight: 20, midtermWeight: 30, finalWeight: 40 };
  return [
    { field: 'quiz', label: 'Quiz', weight: Number(w.quizWeight ?? 10) },
    { field: 'assignment', label: 'Assignment', weight: Number(w.assignmentWeight ?? 20) },
    { field: 'midterm', label: 'Midterm', weight: Number(w.midtermWeight ?? 30) },
    { field: 'final', label: 'Final', weight: Number(w.finalWeight ?? 40) },
  ];
};

const buildAssessmentRowsFromGrade = (grade, weights) => {
  const componentDefs = resolveGradingComponentDefs(weights);

  return componentDefs.map(({ field, label, weight }) => {
    const score = getGradeComponentScore(grade, field);
    // null score means teacher hasn't entered a value — return the row with nulls so
    // the student portal can display '—' rather than hiding the row entirely
    if (score === null) {
      return {
        id: `${grade.id}-${field}`,
        type: field,
        name: label,
        score: null,
        max: weight,
        percentage: null,
        date: grade.updatedAt || grade.createdAt,
        recordedAt: grade.updatedAt || grade.createdAt,
      };
    }
    const raw = Number(score);
    const contribution = weight > 0 && raw > weight ? (raw / 100) * weight : raw;
    const percentage = weight > 0 ? Number(((contribution / weight) * 100).toFixed(2)) : 0;
    return {
      id: `${grade.id}-${field}`,
      type: field,
      name: label,
      score: Number(contribution.toFixed(2)),
      max: weight,
      percentage,
      date: grade.updatedAt || grade.createdAt,
      recordedAt: grade.updatedAt || grade.createdAt,
    };
  });
};

const resolveStudentGradeYearAndSemester = async (req, student, requestedSemesterId = null) => {
  const superAdminYearHeader = req?.user?.role === 'SuperAdmin'
    ? req?.headers?.['x-super-admin-year-view-id']
    : null;

  let semester = null;
  if (requestedSemesterId) {
    semester = await prisma.semester.findUnique({
      where: { id: requestedSemesterId },
      select: { id: true, name: true, academicYearId: true, order: true },
    });
  }

  let selectedYear = null;
  if (superAdminYearHeader) {
    selectedYear = await getActiveAcademicYear({ selectedAcademicYear: req.selectedAcademicYear });
  } else if (semester?.academicYearId) {
    selectedYear = await prisma.academicYear.findUnique({
      where: { id: semester.academicYearId },
    });
  } else {
    selectedYear = await getActiveAcademicYear({
      branchId: student?.branchId || null,
      selectedAcademicYear: student?.branchId ? null : req.selectedAcademicYear,
    });
  }

  if (!semester && selectedYear?.id) {
    semester = await prisma.semester.findFirst({
      where: { isActive: true, academicYearId: selectedYear.id },
      select: { id: true, name: true, academicYearId: true, order: true },
    }) || await prisma.semester.findFirst({
      where: { academicYearId: selectedYear.id },
      orderBy: { order: 'asc' },
      select: { id: true, name: true, academicYearId: true, order: true },
    });
  }

  return { selectedYear, semester };
};

const getPortalStudentByUserId = async (userId) => {
  return prisma.student.findUnique({
    where: { userId },
    include: {
      user: { select: { id: true, name: true, email: true } },
      enrollments: {
        include: {
          section: { select: { id: true, name: true, classId: true, class: { select: { id: true, name: true } } } },
          academicYear: { select: { id: true, year: true, isActive: true } }
        },
        orderBy: { createdAt: 'desc' }
      }
    }
  });
};

const resolvePortalStudent = async (req) => {
  if (req.user.role === 'Parent') {
    const childStudentId = req.query.childStudentId;
    if (!childStudentId) {
      return { error: { status: 400, message: 'childStudentId is required for Parent role.' } };
    }
    const parent = await prisma.parent.findUnique({
      where: { userId: req.user._id },
      include: { children: { select: { id: true } } }
    });
    if (!parent) {
      return { error: { status: 404, message: 'Parent profile not found' } };
    }
    const isLinked = parent.children.some((child) => child.id === childStudentId);
    if (!isLinked) {
      return { error: { status: 403, message: 'You are not authorized to view this student.' } };
    }
    const student = await prisma.student.findUnique({
      where: { id: childStudentId },
      include: {
        user: { select: { id: true, name: true, email: true } },
        enrollments: {
          include: {
            section: { select: { id: true, name: true, classId: true, class: { select: { id: true, name: true } } } },
            academicYear: { select: { id: true, year: true, isActive: true } }
          },
          orderBy: { createdAt: 'desc' }
        }
      }
    });
    if (!student) {
      return { error: { status: 404, message: 'Student not found' } };
    }
    return { student };
  }

  const student = await getPortalStudentByUserId(req.user._id);
  if (!student) {
    return { error: { status: 404, message: 'Student Profile not found' } };
  }
  return { student };
};

// Helper to generate IDs
const getNextAvailableStudentId = async () => {
  const latestStudent = await prisma.student.findFirst({
    where: {
      studentId: {
        startsWith: 'STU/',
      }
    },
    orderBy: {
      studentId: 'desc'
    }
  });

  const latestNumber = latestStudent
    ? Number(latestStudent.studentId.split('/')[1])
    : 0;

  const now = new Date();
  const gregYear = now.getFullYear();
  const month = now.getMonth() + 1;

  // Ethiopian calendar approximation
  const etYear = month >= 9 ? gregYear - 7 : gregYear - 8;
  const etYearLast2 = etYear.toString().slice(-2);

  const counter = await prisma.counter.upsert({
    where: { id: 'studentId' },
    update: { seq: { increment: 1 } },
    create: { id: 'studentId', seq: latestNumber + 1 }
  });

  return `STU/${String(counter.seq).padStart(4, '0')}/${etYearLast2}`;
};

const generateParentId = async (tx = prisma) => {
  const last = await tx.parent.findFirst({
    where: { parentId: { startsWith: 'PAR/' } },
    orderBy: { createdAt: 'desc' },
    select: { parentId: true },
  });

  let nextNum = 1;
  if (last && last.parentId) {
    const parts = last.parentId.split('/');
    if (parts.length >= 2) {
      const parsed = parseInt(parts[1], 10);
      if (!isNaN(parsed)) nextNum = parsed + 1;
    }
  }

  if (nextNum === 1) {
    const count = await tx.parent.count();
    nextNum = count + 1;
  }

  const now = new Date();
  const gregYear = now.getFullYear();
  const month = now.getMonth() + 1;

  // Ethiopian year approximation
  const etYear = month >= 9 ? gregYear - 7 : gregYear - 8;
  const etYearLast2 = etYear.toString().slice(-2);

  return `PAR/${nextNum.toString().padStart(4, '0')}/${etYearLast2}`;
};

const generatePassword = () => crypto.randomBytes(4).toString('hex');

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();

const resolveClassNameFromGrade = (grade) => {
  const gradeText = String(grade || '').trim();
  const match = gradeText.match(/(\d+)/);

  if (match) {
    return `Class ${match[1]}`;
  }

  return gradeText ? `Class ${gradeText}` : 'Class 1';
};

const cleanGradeName = (name) => {
  return String(name || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/grade|class/g, '');
};

// Fee rules and class names are configured with slightly different labels
// ("Class 5" vs "Grade 5"). Match on the numeric level when present, and fall
// back to a case/space-insensitive comparison of the full label otherwise.
const normalizeLabel = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

const findFeeForGrade = async (grade) => {
  const exact = await prisma.feeStructure.findFirst({ where: { grade } });
  if (exact) return exact;

  const target = normalizeLabel(grade);
  const targetNumber = target.match(/\d+/)?.[0] || '';
  const allFees = await prisma.feeStructure.findMany();

  return (
    allFees.find((fee) => {
      const feeLabel = normalizeLabel(fee.grade);
      const feeNumber = feeLabel.match(/\d+/)?.[0] || '';
      if (targetNumber && feeNumber) return feeNumber === targetNumber;
      return feeLabel === target;
    }) || null
  );
};

const attachStudentToGradeClass = async (student, grade) => {
  const className = resolveClassNameFromGrade(grade);
  const branchId = student.branchId || null;

  // Fetch the active academic year so we can link the class to it
  const activeYear = await getActiveAcademicYear({ branchId });

  let klass = await prisma.class.findFirst({
    where: {
      name: className,
      branchId: branchId,
      ...(activeYear ? { academicYearId: activeYear.id } : {})
    }
  });
  if (!klass) {
    if (!activeYear) {
      throw new Error('No active academic year found to create a new class.');
    }
    klass = await prisma.class.create({
      data: {
        name: className,
        subject: 'General',
        branch: branchId ? { connect: { id: branchId } } : undefined,
        academicYear: { connect: { id: activeYear.id } },
        students: {
          connect: { id: student.id }
        }
      }
    });
  } else {
    await prisma.class.update({
      where: { id: klass.id },
      data: {
        students: {
          connect: { id: student.id }
        }
      }
    });
  }
};

// The class the registrar picks is the single source of truth for the student's
// grade level. Derive a clean grade label from the class name (e.g. "Grade 5",
// "Nursery") so we never require a separate grade field at registration.
const deriveGradeFromClassName = (className) => {
  const name = String(className || '').trim();
  const match = name.match(/(\d+)/);
  if (match) return `Grade ${match[1]}`;
  return name || null;
};

const buildGuardianContacts = (reqBody) => {
  const contacts = Array.isArray(reqBody.guardians) ? reqBody.guardians : [];

  if (contacts.length > 0) {
    return contacts
      .map((contact, index) => ({
        fullName: contact.fullName || contact.name || '',
        email: normalizeEmail(contact.email),
        phone: contact.phone || '',
        relationship: contact.relationship || 'Guardian',
        address: contact.address || '',
        primary: Boolean(contact.primary || index === 0),
      }))
      .filter((contact) => contact.fullName || contact.email || contact.phone);
  }

  const fallbackContact = {
    fullName: reqBody.parent?.fullName || reqBody.parentName || reqBody.guardianName || '',
    email: normalizeEmail(reqBody.parent?.email || reqBody.parentEmail || ''),
    phone: reqBody.parent?.phone || reqBody.parentPhone || '',
    relationship: reqBody.parent?.relationship || reqBody.parentRelationship || 'Guardian',
    address: reqBody.parent?.address || reqBody.parentAddress || '',
    primary: true,
  };

  return fallbackContact.fullName || fallbackContact.email || fallbackContact.phone ? [fallbackContact] : [];
};

const upsertGuardianProfile = async ({ contact, student, studentName }) => {
  const email = normalizeEmail(contact.email);

  // Fix 1: single DB call instead of two sequential findFirst calls for the same email
  let user = email
    ? await prisma.user.findFirst({ where: { email } })
    : null;

  if (user && user.role !== 'Parent') {
    const conflictErr = new Error(`The email ${email} is already used by a ${user.role.toLowerCase()}.`);
    conflictErr.statusCode = 400;
    conflictErr.isOperational = true;
    throw conflictErr;
  }

  let isNewAccount = false;

  if (!user) {
    // Provision inactive account with unguessable placeholder hash until user activates via link
    isNewAccount = true;
    const placeholderSecret = crypto.randomBytes(32).toString('hex');
    user = await prisma.user.create({
      data: {
        name: contact.fullName || `${studentName}'s Guardian`,
        email: email || null,
        password: await bcrypt.hash(placeholderSecret, 10),
        role: 'Parent',
        isActive: false,
      }
    });
  }

  // Fetch parent profile by userId; if missing also try by email in one parallel call
  const [profileByUserId, profileByEmail] = await Promise.all([
    prisma.parent.findFirst({ where: { userId: user.id } }),
    email ? prisma.parent.findFirst({ where: { email } }) : Promise.resolve(null),
  ]);
  let parentProfile = profileByUserId || profileByEmail || null;

  if (parentProfile) {
    parentProfile = await prisma.parent.update({
      where: { id: parentProfile.id },
      data: {
        fullName: contact.fullName || parentProfile.fullName,
        email: email || parentProfile.email,
        phone: contact.phone || parentProfile.phone,
        relationship: contact.relationship || parentProfile.relationship,
        address: contact.address || parentProfile.address,
        userId: parentProfile.userId || user.id,
        children: {
          connect: { id: student.id }
        }
      },
      include: { children: true }
    });
  } else {
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        parentProfile = await prisma.parent.create({
          data: {
            userId: user.id,
            parentId: await generateParentId(),
            fullName: contact.fullName || `${studentName}'s Guardian`,
            email: email || null,
            phone: contact.phone || null,
            relationship: contact.relationship || 'Guardian',
            address: contact.address || null,
            children: {
              connect: { id: student.id }
            }
          },
          include: { children: true }
        });
        break;
      } catch (pErr) {
        if (pErr.code === 'P2002' && pErr.meta?.target?.includes?.('parentId') && attempt < 5) {
          continue;
        }
        throw pErr;
      }
    }
  }

  const currentGuardianContacts = Array.isArray(student.guardianContacts) ? student.guardianContacts : [];
  const newContact = {
    parent: parentProfile.id,
    fullName: parentProfile.fullName,
    email: parentProfile.email || '',
    phone: parentProfile.phone || '',
    relationship: parentProfile.relationship || 'Guardian',
    address: parentProfile.address || '',
    primary: Boolean(contact.primary),
  };

  const contactExists = currentGuardianContacts.some(c => c.parent === parentProfile.id);
  const updatedGuardianContacts = contactExists ? currentGuardianContacts : [...currentGuardianContacts, newContact];

  await prisma.student.update({
    where: { id: student.id },
    data: {
      guardians: {
        connect: { id: parentProfile.id }
      },
      guardianContacts: updatedGuardianContacts
    }
  });

  return {
    userId: user.id,
    isNewAccount,
    parentId: parentProfile.parentId,
    fullName: parentProfile.fullName,
    email: parentProfile.email || null,
    relationship: parentProfile.relationship || 'Guardian',
    primary: Boolean(contact.primary),
  };
};

// @desc    Register a new student (Authenticated staff only)
// @route   POST /api/students
// @access  Private (SuperAdmin / Admin / Teacher with student_registration)
const registerStudent = async (req, res) => {
  try {
    const validatedData = createStudentSchema.parse(req.body);
    const {
      name,
      email,
      grade: gradeFromBody,
      classId,
      personalDetails = {},
      familyBackground = {},
      dateOfBirth,
      gender,
      phone,
      address,
      previousSchool,
      emergencyContacts,
      fatherName,
      motherName,
      guardianName,
      occupation,
      notes,
      stream,
    } = validatedData;

    const normalizedStudentEmail = normalizeEmail(email);

    const { scoped: isScopedAdmin, branchId: scopedBranchId } = getAdminBranchScope(req);
    if (isScopedAdmin && (!scopedBranchId || scopedBranchId === '__none__')) {
      return res.status(403).json({ message: 'Access denied. Account is not assigned to a valid branch.' });
    }

    // Enforce +2519XXXXXXXX phone validation server-side (guardian phone)
    // The UI sends guardian phone as personalDetails.phone (parentPhone).
    const resolvedGuardianPhone = personalDetails.phone || phone || undefined;
    if (resolvedGuardianPhone) {
      const isValid = /^\+2519\d{8}$/.test(String(resolvedGuardianPhone));
      if (!isValid) {
        return res.status(400).json({ message: 'Invalid phone number. Expected +2519XXXXXXXX' });
      }
    }

    // Fix 3: run the three independent lookups in parallel — saves ~300-400ms
    const [activeYear, existingEmailUser, selectedClass] = await Promise.all([
      // Use activeYear already injected by middleware when available; fall back to a fresh fetch
      req.activeYear
        ? Promise.resolve(req.activeYear)
        : getActiveAcademicYear({ selectedAcademicYear: req.selectedAcademicYear }),
      normalizedStudentEmail
        ? prisma.user.findFirst({ where: { email: normalizedStudentEmail } })
        : Promise.resolve(null),
      classId
        ? prisma.class.findUnique({ where: { id: classId } })
        : Promise.resolve(null),
    ]);

    // Enforce active academic year
    if (!activeYear) {
      return res.status(400).json({ message: 'No active academic year found. Registration is closed.' });
    }
    if (!isRegistrationOpen(activeYear)) {
      return res.status(400).json({ message: `Registration period for academic year ${activeYear.year} is closed.` });
    }

    if (existingEmailUser) {
      return res.status(400).json({ message: 'Email already exists' });
    }

    // The class chosen from the dropdown is the source of truth. Resolve it now
    // and derive the grade from it; fall back to any grade sent in the body only
    // when no class was selected.
    if (classId) {
      if (!selectedClass) {
        return res.status(400).json({ message: 'Selected class was not found.' });
      }
      // Branch isolation: Branch Admins (and branch-assigned Teachers) are locked to their own branch.
      // SuperAdmins manage all branches and can register students into any class.
      if (!hasAdminBranchAccess(req, selectedClass.branchId)) {
        return res.status(403).json({ message: 'Access denied. Selected class does not belong to your branch.' });
      }
      if (req.user?.role === 'Teacher' && req.user?.branchId && selectedClass.branchId && selectedClass.branchId !== req.user.branchId) {
        return res.status(403).json({ message: 'Access denied. Selected class does not belong to your branch.' });
      }
    }

    const studentBranchId = selectedClass?.branchId
      || (isScopedAdmin ? scopedBranchId : (req.body.branchId || req.user?.branchId || process.env.DEFAULT_BRANCH_ID || null));

    const grade = selectedClass
      ? deriveGradeFromClassName(selectedClass.name)
      : gradeFromBody;

    if (!grade) {
      return res.status(400).json({ message: 'Please select a class for the student.' });
    }

    const placeholderSecret = crypto.randomBytes(32).toString('hex');

    // Hash unguessable placeholder password + fetch fee settings + generate student ID all at once
    const [hashedPassword, gradeSettings, studentId] = await Promise.all([
      bcrypt.hash(placeholderSecret, 10),
      findFeeForGrade(grade),
      getNextAvailableStudentId(),
    ]);

    if (!gradeSettings) {
      return res.status(400).json({ message: `Registrar has not configured a fee for ${grade}. Please set the grade fee before registering.` });
    }

    // Create inactive User account — student sets their own password via single-use activation link
    const user = await prisma.user.create({
      data: {
        name,
        email: normalizedStudentEmail || null,
        password: hashedPassword,
        role: 'Student',
        isActive: false,
      }
    });

    const resolvedPersonalDetails = {
      dateOfBirth: personalDetails.dateOfBirth || dateOfBirth || undefined,
      gender: personalDetails.gender || gender || undefined,
      phone: personalDetails.phone || phone || undefined,
      address: personalDetails.address || address || undefined,
      previousSchool: personalDetails.previousSchool || previousSchool || undefined,
      emergencyContacts: personalDetails.emergencyContacts || emergencyContacts || undefined,
    };

    const resolvedFamilyBackground = {
      fatherName: familyBackground.fatherName || fatherName || undefined,
      motherName: familyBackground.motherName || motherName || undefined,
      guardianName: familyBackground.guardianName || guardianName || undefined,
      occupation: familyBackground.occupation || occupation || undefined,
      notes: familyBackground.notes || notes || undefined,
    };

    const guardianContacts = buildGuardianContacts(req.body);

    if (!guardianContacts.length) {
      await prisma.user.delete({ where: { id: user.id } });
      return res.status(400).json({
        message: 'At least one guardian contact is required to register a student.',
      });
    }

    let student;

    try {
      student = await prisma.student.create({
        data: {
          userId: user.id,
          studentId: studentId,
          grade,
          stream,
          branchId: studentBranchId,
          personalDetails: resolvedPersonalDetails,
          familyBackground: resolvedFamilyBackground,
          guardianContacts: []
        }
      });
    } catch (createError) {
      if (createError.code === 'P2002' && createError.meta?.target?.includes('studentId')) {
        const fallbackStudentId = await getNextAvailableStudentId();
        student = await prisma.student.create({
          data: {
            userId: user.id,
            studentId: fallbackStudentId,
            grade,
            stream,
            branchId: studentBranchId,
            personalDetails: resolvedPersonalDetails,
            familyBackground: resolvedFamilyBackground,
            guardianContacts: []
          }
        });
      } else {
        await prisma.user.delete({ where: { id: user.id } });
        throw createError;
      }
    }

    // Create Year-specific Enrollment record separate from permanent profile
    await prisma.enrollment.create({
      data: {
        studentId: student.id,
        academicYearId: activeYear.id,
        grade,
        stream,
        status: 'Enrolled'
      }
    });

    if (selectedClass) {
      await prisma.class.update({
        where: { id: selectedClass.id },
        data: { students: { connect: { id: student.id } } },
      });
    } else {
      await attachStudentToGradeClass(student, grade);
    }

    // Process all guardians sequentially (each depends on prior student state),
    // then issue single-use activation tokens (no plaintext passwords ever stored/returned).
    const guardianCredentials = [];

    for (const contact of guardianContacts) {
      const credentials = await upsertGuardianProfile({
        contact,
        student,
        studentName: name,
      });
      guardianCredentials.push(credentials);
    }

    // Fix 5: fetch final student record while building the response
    const finalStudent = await prisma.student.findUnique({
      where: { id: student.id }
    });

    const responseStudent = {
      ...finalStudent,
      _id: finalStudent.id
    };

    // Create single-use activation token for the student account
    const studentActivationToken = await createActivationToken(prisma, {
      userId: user.id,
      role: 'Student',
      email: normalizedStudentEmail || null,
      identifier: finalStudent.studentId,
    });
    const studentActivationUrl = buildActivationUrl(studentActivationToken, req);

    // Create single-use activation tokens for newly created guardian accounts and queue emails
    const emailTasks = [];
    let studentLinkAttachedToGuardian = false;

    for (const cred of guardianCredentials) {
      let guardianActivationUrl = null;
      if (cred.isNewAccount) {
        const gToken = await createActivationToken(prisma, {
          userId: cred.userId,
          role: 'Parent',
          email: cred.email,
          identifier: cred.parentId,
        });
        guardianActivationUrl = buildActivationUrl(gToken, req);
      }

      if (cred.email) {
        const extraAccounts = [];
        if (!normalizedStudentEmail && !studentLinkAttachedToGuardian) {
          extraAccounts.push({
            accountRole: 'Student',
            accountIdentifier: finalStudent.studentId,
            activationUrl: studentActivationUrl,
          });
          studentLinkAttachedToGuardian = true;
        }
        emailTasks.push({
          to: cred.email,
          recipientName: cred.fullName || 'Guardian',
          studentName: name,
          accountRole: 'Parent',
          accountIdentifier: cred.parentId,
          activationUrl: guardianActivationUrl,
          extraAccounts,
        });
      }
    }

    if (normalizedStudentEmail) {
      emailTasks.push({
        to: normalizedStudentEmail,
        recipientName: name,
        studentName: name,
        accountRole: 'Student',
        accountIdentifier: finalStudent.studentId,
        activationUrl: studentActivationUrl,
        extraAccounts: [],
      });
    }

    // Never expose passwords in API responses
    const formattedGuardianCredentials = guardianCredentials.map(({ userId: _uId, isNewAccount, ...rest }) => ({
      ...rest,
      activationRequired: isNewAccount,
      accountLinked: !isNewAccount,
    }));

    const guardianEmailsForResponse = formattedGuardianCredentials.map((cred) => ({
      fullName: cred.fullName,
      email: cred.email,
      relationship: cred.relationship,
      primary: cred.primary,
    }));

    const guardianEmailStatus = formattedGuardianCredentials.map((cred) => {
      if (!cred.email) return { email: null, status: 'skipped', reason: 'missing guardian email' };
      return {
        email: cred.email,
        status: 'queued',
        ...(cred.accountLinked ? { reason: 'registration confirmation queued (existing guardian account linked)' } : {}),
      };
    });

    res.status(201).json({
      message: 'Student registered successfully. Activation link sent via email.',
      student: responseStudent,
      feeInfo: `Your monthly tuition is ETB ${gradeSettings.amount}`,
      credentials: {
        studentId: finalStudent.studentId,
        activationRequired: true,
      },
      guardianCredentials: formattedGuardianCredentials,
      parentCredentials: formattedGuardianCredentials[0] || null,
      guardiansNotified: guardianEmailsForResponse,
      guardianEmailStatus,
    });

    // Send confirmation & activation emails in the background — errors are logged but never block the response
    for (const task of emailTasks) {
      sendAccountActivationEmail(task)
        .catch((err) => console.error(`[registration] Failed to send activation email to ${task.to}:`, err?.message || err));
    }
  } catch (error) {
    if (error?.name === 'ZodError') {
      return res.status(400).json({ message: error.errors?.[0]?.message || 'Invalid registration data.' });
    }
    return sendSafeError(res, error);
  }
};

// @desc    Get all students
// @route   GET /api/students
// @access  Private (Admin/Teacher)
const getStudents = async (req, res) => {
  try {
    const { id } = req.params || {};
    if (id) {
      const student = await prisma.student.findUnique({
        where: { id },
        include: {
          user: { select: { id: true, name: true, email: true, isActive: true } },
          guardians: true,
          fees: true,
          classes: { select: { id: true, name: true } },
          enrollments: {
            include: {
              academicYear: true,
              section: { select: { id: true, name: true } }
            },
            orderBy: { createdAt: 'desc' },
            take: 1
          }
        }
      });

      if (!student) {
        return res.status(404).json({ message: 'Student not found' });
      }

      const latestEnrollment = (student.enrollments || [])[0] || null;

      return res.status(200).json({
        ...student,
        _id: student.id,
        section: latestEnrollment?.section?.name || null,
        sectionId: latestEnrollment?.section?.id || null,
        classes: (student.classes || []).map((c) => ({ ...c, _id: c.id })),
        user: student.user ? { ...student.user, _id: student.user.id } : null,
        guardians: (student.guardians || []).map((g) => ({
          ...g,
          _id: g.id
        }))
      });
    }

    if (req.user?.role === 'Teacher') {
      const teacher = await prisma.teacher.findUnique({
        where: { userId: req.user._id }
      });
      if (!teacher) return res.status(404).json({ message: 'Teacher profile not found' });

      // Resolve the year this request is scoped to (honours historical view header)
      const selectedYear = await resolveYearFromRequest(req);
      const yearId = selectedYear?.id;

      const assignments = await prisma.teacherAssignment.findMany({
        where: {
          teacherId: teacher.id,
          ...(yearId ? { academicYearId: yearId } : {})
        },
        include: {
          class: {
            include: {
              students: {
                include: {
                  user: { select: { id: true, name: true, email: true, isActive: true } }
                }
              }
            }
          }
        }
      });

      const allowedStudentIds = new Set();
      const allowedGradeNames = new Set();

      assignments.forEach((assignment) => {
        const className = String(assignment.class?.name || '');
        const classClean = cleanGradeName(className);
        if (classClean) {
          allowedGradeNames.add(classClean);
        }
        (assignment.class?.students || []).forEach((student) => {
          if (student?.id) allowedStudentIds.add(student.id);
        });
      });

      // Only fetch students who have an enrollment in the selected year
      const allStudents = await prisma.student.findMany({
        where: yearId
          ? { enrollments: { some: { academicYearId: yearId } } }
          : {},
        include: {
          user: { select: { id: true, name: true, email: true, isActive: true } },
          classes: { select: { id: true, name: true, stream: true } },
          enrollments: {
            where: yearId ? { academicYearId: yearId } : {},
            include: {
              section: {
                select: {
                  id: true,
                  name: true,
                  class: { select: { id: true, name: true, stream: true } }
                }
              }
            },
            take: 1
          }
        }
      });

      const students = allStudents.filter((student) => {
        if (allowedStudentIds.has(student.id)) return true;
        const yearEnrollment = (student.enrollments || [])[0];
        const gradeClean = cleanGradeName(yearEnrollment?.grade || student.grade);
        return gradeClean ? allowedGradeNames.has(gradeClean) : false;
      });

      const responseStudents = students.map(student => {
        const yearEnrollment = (student.enrollments || [])[0] || null;
        return {
          ...student,
          _id: student.id,
          // Show the grade the student was in for the selected year
          grade: yearEnrollment?.grade || student.grade,
          stream: yearEnrollment?.stream || yearEnrollment?.section?.class?.stream || student.classes?.[0]?.stream || student.stream || null,
          section: yearEnrollment?.section?.name || null,
          sectionId: yearEnrollment?.section?.id || null,
          user: student.user ? { ...student.user, _id: student.user.id } : null
        };
      });

      return res.status(200).json(responseStudents);
    }

    const { page, limit, grade, search } = req.query;
    const isPaginated = (page !== undefined && page !== null) || (limit !== undefined && limit !== null && limit !== 'all');
    const parsedLimit = isPaginated ? Math.max(1, Number(limit) || 50) : undefined;
    const parsedPage = isPaginated ? Math.max(1, Number(page) || 1) : 1;
    const skip = isPaginated ? (parsedPage - 1) * parsedLimit : undefined;

    // Resolve the academic year this request is scoped to.
    // For SuperAdmin historical view this will be the selected past year;
    // for everyone else it falls back to the active year.
    const selectedYear = await resolveYearFromRequest(req);
    const yearId = selectedYear?.id;

    const whereClause = {
      ...(req.branchFilter || {}),  // scope to branch automatically
      // Only include students who have an Enrollment record for the selected year.
      // This is the strict year-isolation gate: if a student was not registered
      // in the selected year, they will not appear in the list.
      ...(yearId ? { enrollments: { some: { academicYearId: yearId } } } : {}),
      ...(search && {
        user: {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } }
          ]
        }
      })
    };

    // When a grade filter is provided, match against the Enrollment.grade for the
    // selected year (not Student.grade which holds the current grade).
    const enrollmentYearWhere = yearId ? { academicYearId: yearId } : {};
    const gradeEnrollmentFilter = grade
      ? { ...enrollmentYearWhere, grade }
      : enrollmentYearWhere;

    const [students, total] = await Promise.all([
      prisma.student.findMany({
        where: {
          ...whereClause,
          // Apply grade filter via Enrollment so it is year-scoped
          ...(grade ? { enrollments: { some: gradeEnrollmentFilter } } : {})
        },
        include: {
          user: { select: { id: true, name: true, email: true, isActive: true } },
          guardians: true,
          classes: { select: { id: true, name: true, stream: true } },
          // Only load the enrollment for the selected year — strict isolation
          enrollments: {
            where: enrollmentYearWhere,
            include: {
              academicYear: true,
              section: {
                select: {
                  id: true,
                  name: true,
                  class: { select: { id: true, name: true, stream: true } }
                }
              }
            },
            take: 1
          }
        },
        ...(skip !== undefined ? { skip } : {}),
        ...(parsedLimit !== undefined ? { take: parsedLimit } : {}),
        orderBy: { enrollmentDate: 'desc' }
      }),
      prisma.student.count({
        where: {
          ...whereClause,
          ...(grade ? { enrollments: { some: gradeEnrollmentFilter } } : {})
        }
      })
    ]);

    const responseStudents = students.map(student => {
      // Use the enrollment for the selected year as the source of truth for
      // grade and section — not the Student row which reflects the current year
      const yearEnrollment = (student.enrollments || [])[0] || null;
      return {
        ...student,
        _id: student.id,
        grade: yearEnrollment?.grade || student.grade,
        stream: yearEnrollment?.stream || yearEnrollment?.section?.class?.stream || student.classes?.[0]?.stream || student.stream || null,
        section: yearEnrollment?.section?.name || null,
        sectionId: yearEnrollment?.section?.id || null,
        user: student.user ? { ...student.user, _id: student.user.id } : null,
        guardians: (student.guardians || []).map(g => ({
          ...g,
          _id: g.id
        }))
      };
    });

    res.status(200).json({
      students: responseStudents,
      pagination: {
        page: parsedPage,
        limit: parsedLimit || total,
        total,
        totalPages: parsedLimit ? Math.ceil(total / parsedLimit) : 1
      }
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const resolveEnrolledSubjectsForStudent = async (student, academicYearId) => {
  const activeEnrollment = (student.enrollments || []).find((entry) => entry.academicYearId === academicYearId) || null;
  const gradeLevel = activeEnrollment?.grade || student.grade || '';
  const cleanStudentGrade = cleanGradeName(gradeLevel);
  const classId = activeEnrollment?.section?.classId || null;
  const className = activeEnrollment?.section?.class?.name || gradeLevel || null;

  const [classSubjects, branchSubjects, timetableRows] = await Promise.all([
    classId && prisma.classSubject?.findMany
      ? prisma.classSubject.findMany({
          where: { classId },
          include: { subject: { select: { id: true, name: true } } },
        }).catch(() => [])
      : Promise.resolve([]),
    cleanStudentGrade && prisma.subject?.findMany
      ? prisma.subject.findMany({
          where: student.branchId
            ? { OR: [{ branchId: student.branchId }, { branchId: null }] }
            : {},
          select: { id: true, name: true, gradesOffered: true },
        }).catch(() => [])
      : Promise.resolve([]),
    classId && prisma.timetable?.findMany
      ? prisma.timetable.findMany({
          where: {
            classId,
            academicYearId,
            subjectId: { not: null },
          },
          include: { subject: { select: { id: true, name: true } } },
        }).catch(() => [])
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
        className,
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
};

const getStudentSubjectSummaries = async (req, res) => {
  try {
    const resolved = await resolvePortalStudent(req);
    if (resolved.error) {
      return res.status(resolved.error.status).json({ message: resolved.error.message });
    }
    const { student } = resolved;
    const selectedSemId = req.query.semesterId || null;
    const { selectedYear, semester } = await resolveStudentGradeYearAndSemester(req, student, selectedSemId);
    if (!selectedYear) return res.status(404).json({ message: 'No active academic year found.' });

    // Fetch active grading weights for the student's branch (falling back to school-wide default)
    const gradingStructure = (await resolveGradingStructure(prisma, {
      academicYearId: selectedYear.id,
      branchId: student.branchId || null,
    })) || { quizWeight: 10, assignmentWeight: 20, midtermWeight: 30, finalWeight: 40 };

    const componentDefs = resolveGradingComponentDefs(gradingStructure);

    // Recalculate total/percentage from raw marks (supports dynamic componentScores + legacy columns)
    const recalcFromGrade = (grade) => {
      const filled = componentDefs.filter(({ field }) => getGradeComponentScore(grade, field) !== null);
      if (filled.length === 0) return { total: null, percentage: null };
      const totalContrib = filled.reduce((sum, { field, weight }) => {
        const raw = Number(getGradeComponentScore(grade, field));
        const contribution = weight > 0 && raw > weight ? (raw / 100) * weight : raw;
        return sum + contribution;
      }, 0);
      const filledWeightSum = filled.reduce((s, { weight }) => s + weight, 0);
      const percentage = filledWeightSum > 0
        ? Number(((totalContrib / filledWeightSum) * 100).toFixed(2))
        : null;
      return { total: Number(totalContrib.toFixed(2)), percentage };
    };

    const grades = await prisma.grade.findMany({
      where: {
        studentId: student.id,
        academicYearId: selectedYear.id,
        ...(semester?.id ? { semesterId: semester.id } : (selectedSemId ? { semesterId: selectedSemId } : {}))
      },
      include: {
        class: { select: { id: true, name: true, subject: true } },
        subjectRef: { select: { id: true, name: true } }
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }]
    });

    const activeEnrollment = (student.enrollments || []).find((entry) => entry.academicYearId === selectedYear.id) || null;
    const subjectMap = new Map();

    grades.forEach((grade) => {
      const subjectName = resolveGradeSubjectName(grade);
      const normKey = subjectName.trim().toLowerCase();
      const subjectKey = resolveGradeSubjectKey(grade);
      const { total, percentage } = recalcFromGrade(grade);
      const allAssessmentsGraded = isGradeComplete(grade, gradingStructure);
      const existing = subjectMap.get(normKey);

      if (!existing) {
        subjectMap.set(normKey, {
          subjectKey,
          subjectId: grade.subjectId || grade.subjectRef?.id || null,
          subjectName,
          courseCode: resolveGradeCourseCode(grade),
          classId: grade.classId || grade.class?.id || null,
          className: grade.class?.name || null,
          latestTotalMarks: total,
          latestPercentage: percentage,
          allAssessmentsGraded,
          assessmentsCount: buildAssessmentRowsFromGrade(grade, gradingStructure).length,
          recordsCount: 1,
          updatedAt: grade.updatedAt || grade.createdAt,
        });
        return;
      }

      existing.recordsCount += 1;
      const candidateUpdatedAt = grade.updatedAt || grade.createdAt;
      if (new Date(candidateUpdatedAt) > new Date(existing.updatedAt)) {
        existing.latestTotalMarks = total;
        existing.latestPercentage = percentage;
        existing.allAssessmentsGraded = allAssessmentsGraded;
        existing.classId = grade.classId || grade.class?.id || existing.classId;
        existing.className = grade.class?.name || existing.className;
        existing.courseCode = resolveGradeCourseCode(grade) || existing.courseCode;
        existing.assessmentsCount = buildAssessmentRowsFromGrade(grade, gradingStructure).length;
        existing.updatedAt = candidateUpdatedAt;
      }
    });

    const enrolledSubjects = await resolveEnrolledSubjectsForStudent(student, selectedYear.id);
    enrolledSubjects.forEach((sub) => {
      const normKey = sub.subjectName.trim().toLowerCase();
      if (!subjectMap.has(normKey)) {
        subjectMap.set(normKey, {
          subjectKey: sub.subjectKey,
          subjectId: sub.subjectId,
          subjectName: sub.subjectName,
          courseCode: 'General',
          classId: sub.classId,
          className: sub.className,
          latestTotalMarks: null,
          latestPercentage: null,
          allAssessmentsGraded: false,
          assessmentsCount: 0,
          recordsCount: 0,
          updatedAt: null,
        });
      } else {
        const existing = subjectMap.get(normKey);
        if (!existing.subjectId && sub.subjectId) existing.subjectId = sub.subjectId;
      }
    });

    const responseStudent = {
      ...student,
      _id: student.id,
      section: activeEnrollment?.section?.name || null,
      sectionId: activeEnrollment?.section?.id || null,
      user: student.user ? { ...student.user, _id: student.user.id } : null,
    };

    res.status(200).json({
      student: responseStudent,
      subjects: Array.from(subjectMap.values()).sort((left, right) => left.subjectName.localeCompare(right.subjectName)),
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const getStudentSubjectResults = async (req, res) => {
  try {
    const { subjectKey } = req.params;
    const decodedSubjectKey = decodeURIComponent(subjectKey || '');
    const resolved = await resolvePortalStudent(req);
    if (resolved.error) {
      return res.status(resolved.error.status).json({ message: resolved.error.message });
    }
    const { student } = resolved;
    const selectedSemId = req.query.semesterId || null;
    const { selectedYear, semester } = await resolveStudentGradeYearAndSemester(req, student, selectedSemId);
    if (!selectedYear) return res.status(404).json({ message: 'No active academic year found.' });

    // Fetch active grading weights for the student's branch (falling back to school-wide default)
    const gradingStructure = (await resolveGradingStructure(prisma, {
      academicYearId: selectedYear.id,
      branchId: student.branchId || null,
    })) || { quizWeight: 10, assignmentWeight: 20, midtermWeight: 30, finalWeight: 40 };

    const grades = await prisma.grade.findMany({
      where: {
        studentId: student.id,
        academicYearId: selectedYear.id,
        ...(semester?.id ? { semesterId: semester.id } : (selectedSemId ? { semesterId: selectedSemId } : {})),
      },
      include: {
        class: { select: { id: true, name: true, subject: true } },
        subjectRef: { select: { id: true, name: true } }
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }]
    });

    const subjectGrades = grades.filter((grade) => {
      const gradeKey = resolveGradeSubjectKey(grade);
      const gradeName = resolveGradeSubjectName(grade);
      return (
        gradeKey === decodedSubjectKey ||
        gradeName.toLowerCase() === decodedSubjectKey.toLowerCase()
      );
    });

    if (!subjectGrades.length) {
      const enrolledSubjects = await resolveEnrolledSubjectsForStudent(student, selectedYear.id);
      const matchedEnrolled = enrolledSubjects.find(
        (sub) =>
          sub.subjectKey === decodedSubjectKey ||
          sub.subjectId === decodedSubjectKey ||
          sub.subjectName.toLowerCase() === decodedSubjectKey.toLowerCase(),
      );
      if (!matchedEnrolled) {
        return res.status(404).json({ message: 'No results found for this subject.' });
      }

      const emptyAssessments = buildAssessmentRowsFromGrade({ id: `empty-${matchedEnrolled.subjectKey}`, componentScores: {} }, gradingStructure);
      return res.status(200).json({
        subject: {
          subjectKey: matchedEnrolled.subjectKey,
          subjectId: matchedEnrolled.subjectId,
          name: matchedEnrolled.subjectName,
          courseCode: 'General',
          classId: matchedEnrolled.classId,
          className: matchedEnrolled.className,
        },
        assessments: emptyAssessments,
        summary: {
          totalMarks: null,
          maxTotal: null,
          percentage: null,
          assessmentsCount: 0,
          recordsCount: 0,
          updatedAt: null,
        },
      });
    }

    const latestGrade = subjectGrades[0];
    const assessments = buildAssessmentRowsFromGrade(latestGrade, gradingStructure);

    // Total and percentage — supports dynamic componentScores + legacy columns
    const componentDefs = resolveGradingComponentDefs(gradingStructure);
    const filledComponents = componentDefs.filter(({ field }) => getGradeComponentScore(latestGrade, field) !== null);
    const totalMarks = filledComponents.reduce((sum, { field, weight }) => {
      const raw = Number(getGradeComponentScore(latestGrade, field));
      const contribution = weight > 0 && raw > weight ? (raw / 100) * weight : raw;
      return sum + contribution;
    }, 0);
    const filledWeightSum = filledComponents.reduce((s, { weight }) => s + weight, 0);
    const percentage = filledWeightSum > 0 ? Number(((totalMarks / filledWeightSum) * 100).toFixed(2)) : null;
    const latestTotalMarks = filledComponents.length > 0 ? Number(totalMarks.toFixed(2)) : null;
    const maxTotal = filledWeightSum > 0 ? filledWeightSum : 100;

    res.status(200).json({
      subject: {
        subjectKey: resolveGradeSubjectKey(latestGrade),
        subjectId: latestGrade.subjectId || latestGrade.subjectRef?.id || null,
        name: resolveGradeSubjectName(latestGrade),
        courseCode: resolveGradeCourseCode(latestGrade),
        classId: latestGrade.classId || latestGrade.class?.id || null,
        className: latestGrade.class?.name || null,
      },
      assessments,
      summary: {
        totalMarks: latestTotalMarks,
        maxTotal,
        percentage,
        assessmentsCount: filledComponents.length,
        recordsCount: subjectGrades.length,
        updatedAt: latestGrade.updatedAt || latestGrade.createdAt,
      }
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Aggregated academic + attendance performance for a single student
// @route   GET /api/students/:id/performance
// @access  Private (Teacher/Admin/SuperAdmin)
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const getStudentPerformance = async (req, res) => {
  try {
    const { id } = req.params;

    const student = await prisma.student.findUnique({
      where: { id },
      include: { user: { select: { id: true, name: true, email: true } } }
    });
    if (!student) return res.status(404).json({ message: 'Student not found.' });

    const grades = await prisma.grade.findMany({
      where: { studentId: id },
      orderBy: { createdAt: 'asc' }
    });

    // Average percentage per subject.
    const subjectMap = new Map();
    grades.forEach((g) => {
      const key = g.subject || 'General';
      const cur = subjectMap.get(key) || { subject: key, sum: 0, count: 0 };
      cur.sum += Number(g.percentage || 0);
      cur.count += 1;
      subjectMap.set(key, cur);
    });
    const subjects = Array.from(subjectMap.values()).map((s) => ({
      subject: s.subject,
      percentage: Math.round(s.sum / s.count),
      count: s.count,
    }));

    const studentAverage = grades.length
      ? Math.round(grades.reduce((sum, g) => sum + Number(g.percentage || 0), 0) / grades.length)
      : 0;
    const gpa = Number(((studentAverage / 100) * 4).toFixed(2));

    // Chronological trend, averaged per calendar month (last 6 buckets).
    const trendMap = new Map();
    grades.forEach((g) => {
      const d = new Date(g.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth()).padStart(2, '0')}`;
      const cur = trendMap.get(key) || { label: MONTH_LABELS[d.getMonth()], sum: 0, count: 0 };
      cur.sum += Number(g.percentage || 0);
      cur.count += 1;
      trendMap.set(key, cur);
    });
    const trend = Array.from(trendMap.values())
      .slice(-6)
      .map((t) => ({ label: t.label, percentage: Math.round(t.sum / t.count) }));

    // Attendance summary + recent register.
    const attendanceRecords = await prisma.attendanceRecord.findMany({
      where: { studentId: id },
      include: { attendance: { select: { date: true } } }
    });
    let present = 0;
    let late = 0;
    let absent = 0;
    attendanceRecords.forEach((r) => {
      if (r.status === 'Present') present += 1;
      else if (r.status === 'Late') late += 1;
      else if (r.status === 'Absent') absent += 1;
    });
    const totalAttendance = attendanceRecords.length;
    const attendanceRate = totalAttendance ? Number(((present / totalAttendance) * 100).toFixed(1)) : 0;
    const attendanceCalendar = attendanceRecords
      .map((r) => ({ date: r.attendance?.date, status: r.status }))
      .filter((r) => r.date)
      .sort((a, b) => new Date(a.date) - new Date(b.date))
      .slice(-35);

    // Class rank within the same grade level, by average percentage.
    const classmates = await prisma.student.findMany({
      where: { grade: student.grade },
      select: { id: true }
    });
    const classmateIds = classmates.map((c) => c.id);
    const classmateGrades = await prisma.grade.findMany({
      where: { studentId: { in: classmateIds } },
      select: { studentId: true, percentage: true }
    });
    const avgByStudent = new Map();
    classmateGrades.forEach((g) => {
      const cur = avgByStudent.get(g.studentId) || { sum: 0, count: 0 };
      cur.sum += Number(g.percentage || 0);
      cur.count += 1;
      avgByStudent.set(g.studentId, cur);
    });
    const ranked = classmateIds
      .map((sid) => {
        const a = avgByStudent.get(sid);
        return { studentId: sid, avg: a && a.count ? a.sum / a.count : 0 };
      })
      .sort((a, b) => b.avg - a.avg);
    const rankIndex = ranked.findIndex((r) => r.studentId === id);
    const classRank = { rank: rankIndex >= 0 ? rankIndex + 1 : null, total: classmateIds.length };
    const classAverage = ranked.length
      ? Math.round(ranked.reduce((sum, r) => sum + r.avg, 0) / ranked.length)
      : 0;

    const latestComment = [...grades].reverse().find((g) => g.comments)?.comments || null;

    res.status(200).json({
      student: {
        _id: student.id,
        studentId: student.studentId,
        name: student.user?.name || 'Student',
        email: student.user?.email || null,
        grade: student.grade,
      },
      gpa,
      studentAverage,
      classAverage,
      classRank,
      subjects,
      trend,
      attendance: { present, late, absent, total: totalAttendance, rate: attendanceRate },
      attendanceCalendar,
      latestComment,
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Set fee amount for a specific grade
// @route   POST /api/students/grade-fee
// @access  Private (Admin/Registrar)
const setGradeFee = async (req, res) => {
  try {
    const { grade, amount, description } = req.body;
    const gradeFee = await prisma.feeStructure.upsert({
      where: { grade },
      update: { amount: Number(amount), description },
      create: { grade, amount: Number(amount), description }
    });

    res.status(200).json({
      message: 'Grade fee configured successfully',
      gradeFee: {
        ...gradeFee,
        _id: gradeFee.id
      }
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Get all grade fee settings
// @route   GET /api/students/grade-fee
// @access  Public
const getGradeFees = async (req, res) => {
  try {
    const fees = await prisma.feeStructure.findMany();
    res.status(200).json(fees.map(f => ({ ...f, _id: f.id })));
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Class list for the registration class-placement dropdown
// @route   GET /api/students/classes
// @access  Private (student_registration permission)
const getRegistrationClasses = async (req, res) => {
  try {
    // Resolve the active academic year — reuse what middleware already fetched when possible
    const activeYear = req.activeYear || await getActiveAcademicYear({ branchId: req.branchFilter?.branchId });

    const [classes, fees] = await Promise.all([
      prisma.class.findMany({
        where: {
          ...(req.branchFilter || {}),
          // Only show classes that belong to the active academic year to avoid
          // duplicate class names from previous years showing in the dropdown.
          ...(activeYear ? { academicYearId: activeYear.id } : {}),
        },
        orderBy: { name: 'asc' },
        include: { teacher: { include: { user: { select: { name: true } } } } },
      }),
      prisma.feeStructure.findMany(),
    ]);

    const feeForGrade = (grade) => {
      const exact = fees.find((f) => f.grade === grade);
      if (exact) return exact;
      const target = normalizeLabel(grade);
      const targetNumber = target.match(/\d+/)?.[0] || '';
      return (
        fees.find((f) => {
          const label = normalizeLabel(f.grade);
          const num = label.match(/\d+/)?.[0] || '';
          if (targetNumber && num) return num === targetNumber;
          return label === target;
        }) || null
      );
    };

    res.status(200).json(
      classes.map((c) => {
        const grade = deriveGradeFromClassName(c.name);
        const fee = feeForGrade(grade);
        return {
          id: c.id,
          _id: c.id,
          name: c.name,
          subject: c.subject,
          stream: c.stream || null,
          teacherName: c.teacher?.user?.name || null,
          grade,
          feeConfigured: Boolean(fee),
          feeAmount: fee ? fee.amount : null,
        };
      }),
    );
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Delete a student and their dependent records
// @route   DELETE /api/students/:id
// @access  Private (Admin)
const updateStudent = async (req, res) => {
  try {
    const { id } = req.params;
    const validatedData = updateStudentSchema.parse(req.body);
    const {
      name,
      email,
      grade: gradeFromBody,
      stream,
      classId,
      personalDetails,
      familyBackground
    } = validatedData;
    const guardianContacts = buildGuardianContacts(req.body);

    const existingStudent = await prisma.student.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, email: true } },
        guardians: true
      }
    });

    if (!existingStudent) {
      return res.status(404).json({ message: 'Student not found' });
    }

    if (req.branchFilter && req.branchFilter.branchId && req.branchFilter.branchId !== '__none__') {
      if (existingStudent.branchId !== req.branchFilter.branchId) {
        return res.status(403).json({ message: 'Access denied. Student does not belong to your branch.' });
      }
    }

    // When a class is picked, it dictates the grade level; otherwise honour any
    // grade explicitly provided in the body.
    let selectedClass = null;
    if (classId) {
      selectedClass = await prisma.class.findUnique({ where: { id: classId } });
      if (!selectedClass) {
        return res.status(400).json({ message: 'Selected class was not found.' });
      }
    }
    const grade = selectedClass
      ? deriveGradeFromClassName(selectedClass.name)
      : gradeFromBody;

    if (email) {
      const duplicateUser = await prisma.user.findFirst({
        where: {
          email,
          NOT: { id: existingStudent.userId }
        }
      });

      if (duplicateUser) {
        return res.status(400).json({ message: 'Email already exists' });
      }
    }

    const updatedStudent = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existingStudent.userId },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(email !== undefined ? { email: email || null } : {})
        }
      });

      let nextGuardianContacts;
      if (guardianContacts.length) {
        const contact = guardianContacts[0];
        const primaryGuardian = existingStudent.guardians?.[0];

        if (primaryGuardian) {
          const updatedGuardian = await tx.parent.update({
            where: { id: primaryGuardian.id },
            data: {
              fullName: contact.fullName || primaryGuardian.fullName,
              email: normalizeEmail(contact.email) || primaryGuardian.email,
              phone: contact.phone || primaryGuardian.phone,
              relationship: contact.relationship || primaryGuardian.relationship,
              address: contact.address || primaryGuardian.address
            }
          });

          nextGuardianContacts = [{
            parent: updatedGuardian.id,
            fullName: updatedGuardian.fullName,
            email: updatedGuardian.email || '',
            phone: updatedGuardian.phone || '',
            relationship: updatedGuardian.relationship || 'Guardian',
            address: updatedGuardian.address || '',
            primary: true
          }];
        } else {
          nextGuardianContacts = guardianContacts;
        }
      }

      return tx.student.update({
        where: { id },
        data: {
          ...(grade !== undefined ? { grade } : {}),
          ...(stream !== undefined ? { stream } : {}),
          ...(personalDetails !== undefined ? { personalDetails } : {}),
          ...(familyBackground !== undefined ? { familyBackground } : {}),
          ...(nextGuardianContacts !== undefined ? { guardianContacts: nextGuardianContacts } : {})
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
          guardians: true,
          fees: true,
          enrollments: {
            include: {
              academicYear: true
            },
            orderBy: { createdAt: 'desc' }
          }
        }
      });
    });

    // Re-place the student into the chosen class (single placement: replace any
    // existing class membership) when a class is explicitly selected.
    if (selectedClass) {
      await prisma.student.update({
        where: { id },
        data: { classes: { set: [{ id: selectedClass.id }] } },
      });
    }

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(
      req.user._id,
      'Update Student',
      updatedStudent.id,
      `Updated student ${updatedStudent.studentId} (${updatedStudent.user?.name || 'Unknown'})`
    );

    res.status(200).json({
      message: 'Student updated successfully',
      student: {
        ...updatedStudent,
        _id: updatedStudent.id,
        user: updatedStudent.user ? { ...updatedStudent.user, _id: updatedStudent.user.id } : null,
        guardians: (updatedStudent.guardians || []).map((g) => ({
          ...g,
          _id: g.id
        }))
      }
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

const deleteStudent = async (req, res) => {
  try {
    const { id } = req.params;
    const student = await prisma.student.findUnique({
      where: { id },
      include: {
        user: true,
        guardians: {
          include: {
            children: true
          }
        }
      }
    });

    if (!student) {
      return res.status(404).json({ message: 'Student not found' });
    }

    if (req.user?.role !== 'SuperAdmin' && req.branchFilter && req.branchFilter.branchId && req.branchFilter.branchId !== '__none__') {
      if (student.branchId !== req.branchFilter.branchId) {
        return res.status(403).json({ message: 'Access denied. Student does not belong to your branch.' });
      }
    }

    const studentId = student.id;
    const parentIds = new Set();

    (student.guardians || []).forEach((parent) => {
      if (parent?.id) parentIds.add(parent.id);
    });

    const guardianContacts = Array.isArray(student.guardianContacts) ? student.guardianContacts : [];
    guardianContacts.forEach((contact) => {
      if (contact?.parent) parentIds.add(contact.parent);
    });

    await prisma.$transaction(async (tx) => {
      // Delete Enrollments
      await tx.enrollment.deleteMany({ where: { studentId } });

      // Delete Grades
      await tx.grade.deleteMany({ where: { studentId } });

      // Delete Fees
      await tx.fee.deleteMany({ where: { studentId } });

      // Delete Attendance Records
      await tx.attendanceRecord.deleteMany({ where: { studentId } });

      // Remove empty Attendance sessions (where no records remain)
      const emptyAttendances = await tx.attendance.findMany({
        where: {
          records: {
            none: {}
          }
        },
        select: { id: true }
      });
      if (emptyAttendances.length) {
        await tx.attendance.deleteMany({
          where: {
            id: { in: emptyAttendances.map(a => a.id) }
          }
        });
      }

      // Disconnect Student from Classes
      const studentClasses = await tx.class.findMany({
        where: {
          students: {
            some: { id: studentId }
          }
        },
        select: { id: true }
      });
      for (const klass of studentClasses) {
        await tx.class.update({
          where: { id: klass.id },
          data: {
            students: {
              disconnect: { id: studentId }
            }
          }
        });
      }

      // Disconnect Student from TeacherAssignments
      const studentAssignments = await tx.teacherAssignment.findMany({
        where: {
          students: {
            some: { id: studentId }
          }
        },
        select: { id: true }
      });
      for (const assignment of studentAssignments) {
        await tx.teacherAssignment.update({
          where: { id: assignment.id },
          data: {
            students: {
              disconnect: { id: studentId }
            }
          }
        });
      }

      // Clean up Parents if they have no other children
      for (const parentId of parentIds) {
        const parent = await tx.parent.findUnique({
          where: { id: parentId },
          include: {
            children: true
          }
        });
        if (!parent) continue;

        const otherChildren = parent.children.filter(child => child.id !== studentId);
        if (otherChildren.length === 0) {
          if (parent.userId) {
            await tx.user.delete({ where: { id: parent.userId } });
          } else {
            await tx.parent.delete({ where: { id: parent.id } });
          }
        } else {
          await tx.parent.update({
            where: { id: parent.id },
            data: {
              children: {
                disconnect: { id: studentId }
              }
            }
          });
        }
      }

      // Delete student user account (which cascades and deletes Student due to onDelete: Cascade)
      if (student.userId) {
        await tx.user.delete({
          where: { id: student.userId }
        });
      } else {
        await tx.student.delete({
          where: { id: studentId }
        });
      }
    });

    if (student.userId) {
      await bumpUserSessionVersion(student.userId);
    }

    res.status(200).json({ message: 'Student deleted successfully' });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Promote a student to next grade level / academic year
// @route   POST /api/students/promote
// @access  Private (Admin/SuperAdmin)
const promoteStudent = async (req, res) => {
  try {
    const { studentId, nextGrade, nextAcademicYearId, sectionId } = req.body || {};

    if (
      !isNonEmptyString(studentId) ||
      !isNonEmptyString(nextGrade) ||
      !isNonEmptyString(nextAcademicYearId) ||
      (sectionId !== undefined && sectionId !== null && sectionId !== '' && !isNonEmptyString(sectionId))
    ) {
      return res.status(400).json({
        message: 'studentId, nextGrade, and nextAcademicYearId are required.'
      });
    }

    const cleanStudentId = studentId.trim();
    const cleanNextGrade = nextGrade.trim();
    const cleanNextYearId = nextAcademicYearId.trim();
    const cleanSectionId = isNonEmptyString(sectionId) ? sectionId.trim() : null;

    const student = await prisma.student.findUnique({
      where: { id: cleanStudentId }
    });
    if (!student) return res.status(404).json({ message: 'Student not found.' });

    if (!hasAdminBranchAccess(req, student.branchId)) {
      return res.status(403).json({ message: 'Access denied. Student does not belong to your branch.' });
    }

    if (cleanSectionId) {
      const targetSection = await prisma.section.findUnique({
        where: { id: cleanSectionId },
        include: { class: { select: { branchId: true } } }
      });
      if (!targetSection) return res.status(404).json({ message: 'Target section not found.' });
      if (!hasAdminBranchAccess(req, targetSection.class?.branchId) || (student.branchId && targetSection.class?.branchId && targetSection.class.branchId !== student.branchId)) {
        return res.status(403).json({ message: 'Access denied. Target section belongs to another branch.' });
      }
    }

    const nextYear = await prisma.academicYear.findUnique({
      where: { id: cleanNextYearId }
    });
    if (!nextYear) return res.status(404).json({ message: 'Target academic year not found.' });

    const existingEnrollment = await prisma.enrollment.findFirst({
      where: { studentId: cleanStudentId, academicYearId: cleanNextYearId }
    });
    if (existingEnrollment) {
      return res.status(400).json({ message: 'Student already has an enrollment/promotion record for this academic year.' });
    }

    const enrollment = await prisma.enrollment.create({
      data: {
        studentId: cleanStudentId,
        academicYearId: cleanNextYearId,
        grade: cleanNextGrade,
        sectionId: cleanSectionId,
        status: 'Promoted'
      }
    });

    // Update current grade on student's permanent profile
    await prisma.student.update({
      where: { id: cleanStudentId },
      data: { grade: cleanNextGrade }
    });

    await attachStudentToGradeClass(student, cleanNextGrade);

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(req.user._id, 'Promote Student', student.id, `Promoted student ${student.studentId} to Grade ${cleanNextGrade} for year ${nextYear.year}`);

    res.status(200).json({ message: 'Student promoted successfully', enrollment });
  } catch (error) {
    return sendSafeError(res, error, { context: 'promoteStudent' });
  }
};

// @desc    Enroll a student to repeat same grade level / academic year
// @route   POST /api/students/repeat
// @access  Private (Admin/SuperAdmin)
const repeatStudent = async (req, res) => {
  try {
    const { studentId, targetAcademicYearId, sectionId } = req.body || {};

    if (
      !isNonEmptyString(studentId) ||
      !isNonEmptyString(targetAcademicYearId) ||
      (sectionId !== undefined && sectionId !== null && sectionId !== '' && !isNonEmptyString(sectionId))
    ) {
      return res.status(400).json({
        message: 'studentId and targetAcademicYearId are required.'
      });
    }

    const cleanStudentId = studentId.trim();
    const cleanTargetYearId = targetAcademicYearId.trim();
    const cleanSectionId = isNonEmptyString(sectionId) ? sectionId.trim() : null;

    const student = await prisma.student.findUnique({
      where: { id: cleanStudentId }
    });
    if (!student) return res.status(404).json({ message: 'Student not found.' });

    if (!hasAdminBranchAccess(req, student.branchId)) {
      return res.status(403).json({ message: 'Access denied. Student does not belong to your branch.' });
    }

    if (cleanSectionId) {
      const targetSection = await prisma.section.findUnique({
        where: { id: cleanSectionId },
        include: { class: { select: { branchId: true } } }
      });
      if (!targetSection) return res.status(404).json({ message: 'Target section not found.' });
      if (!hasAdminBranchAccess(req, targetSection.class?.branchId) || (student.branchId && targetSection.class?.branchId && targetSection.class.branchId !== student.branchId)) {
        return res.status(403).json({ message: 'Access denied. Target section belongs to another branch.' });
      }
    }

    const year = await prisma.academicYear.findUnique({
      where: { id: cleanTargetYearId }
    });
    if (!year) return res.status(404).json({ message: 'Target academic year not found.' });

    const existingEnrollment = await prisma.enrollment.findFirst({
      where: { studentId: cleanStudentId, academicYearId: cleanTargetYearId }
    });
    if (existingEnrollment) {
      return res.status(400).json({ message: 'Student has an enrollment record for this academic year.' });
    }

    const enrollment = await prisma.enrollment.create({
      data: {
        studentId: cleanStudentId,
        academicYearId: cleanTargetYearId,
        grade: student.grade,
        sectionId: cleanSectionId,
        status: 'Repeated'
      }
    });

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(req.user._id, 'Repeat Student', student.id, `Set student ${student.studentId} to repeat Grade ${student.grade} for year ${year.year}`);

    res.status(200).json({ message: 'Student set to repeat grade successfully', enrollment });
  } catch (error) {
    return sendSafeError(res, error, { context: 'repeatStudent' });
  }
};

// @desc    Update student/enrollment status (Transferred, Graduated, etc.)
// @route   PATCH /api/students/:id/status
// @access  Private (Admin/SuperAdmin)
const setStudentStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, enrollmentId } = req.body;

    if (!status) return res.status(400).json({ message: 'Status is required.' });

    const student = await prisma.student.findUnique({
      where: { id }
    });
    if (!student) return res.status(404).json({ message: 'Student not found.' });

    if (!hasAdminBranchAccess(req, student.branchId)) {
      return res.status(403).json({ message: 'Access denied. Student does not belong to your branch.' });
    }

    if (enrollmentId) {
      await prisma.enrollment.update({
        where: { id: enrollmentId },
        data: { status }
      });
    }

    if (student.userId && ['Inactive', 'Transferred', 'Withdrawn', 'Suspended'].includes(status)) {
      await bumpUserSessionVersion(student.userId);
    }

    const { logActivity } = require('../middleware/auditLogger');
    await logActivity(req.user._id, 'Update Student Status', student.id, `Set student status to: ${status}`);

    res.status(200).json({ message: `Student status updated to ${status}.` });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Get student academic history across all years
// @route   GET /api/students/:id/history
// @access  Private (Admin, Teacher, Student self, Parent of child)
const getStudentHistory = async (req, res) => {
  try {
    const { id } = req.params;
    const { user } = req;

    // Access control
    if (user.role === 'Student') {
      const self = await prisma.student.findUnique({ where: { userId: user._id } });
      if (!self || self.id !== id) {
        return res.status(403).json({ message: 'Access denied.' });
      }
    }
    if (user.role === 'Parent') {
      const parent = await prisma.parent.findUnique({
        where: { userId: user._id },
        include: { children: { select: { id: true } } }
      });
      const childIds = (parent?.children || []).map(c => c.id);
      if (!childIds.includes(id)) {
        return res.status(403).json({ message: 'Access denied.' });
      }
    }

    const student = await prisma.student.findUnique({
      where: { id },
      include: { user: { select: { id: true, name: true, email: true } } }
    });
    if (!student) return res.status(404).json({ message: 'Student not found.' });

    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: id },
      include: {
        academicYear: { select: { id: true, year: true, isActive: true } },
        section: {
          select: {
            id: true,
            name: true,
            class: { select: { id: true, name: true, grade: true } }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    // Build per-year history
    const history = await Promise.all(enrollments.map(async (enrollment) => {
      const yearId = enrollment.academicYearId;

      // Report cards for this year
      const reportCards = await prisma.reportCard.findMany({
        where: { studentId: id, academicYearId: yearId },
        select: {
          id: true,
          semesterId: true,
          averageScore: true,
          rank: true,
          status: true,
          workflowStatus: true,
          promotionStatus: true
        }
      });

      const publishedCompleteCard = reportCards.find(rc => rc.averageScore != null && rc.status !== 'Incomplete');
      const avgScore = publishedCompleteCard ? publishedCompleteCard.averageScore : null;

      // Attendance for this year
      const attendanceRecords = await prisma.attendanceRecord.findMany({
        where: {
          studentId: id,
          attendance: { academicYearId: yearId }
        },
        select: { status: true }
      });
      const totalAtt = attendanceRecords.length;
      const presentAtt = attendanceRecords.filter(r => r.status === 'Present' || r.status === 'Late').length;
      const attendanceRate = totalAtt ? Number(((presentAtt / totalAtt) * 100).toFixed(2)) : null;

      return {
        academicYear: enrollment.academicYear,
        grade: enrollment.grade,
        section: enrollment.section ? `${enrollment.section.class?.name || ''} - ${enrollment.section.name}` : null,
        enrollmentStatus: enrollment.status,
        averageScore: avgScore,
        attendanceRate,
        totalAttendanceSessions: totalAtt,
        reportCards
      };
    }));

    res.json({
      student: {
        id: student.id,
        name: student.user?.name,
        studentId: student.studentId,
        grade: student.grade
      },
      history
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Get student academic transcript
// @route   GET /api/students/:id/transcript
// @access  Private (Admin, SuperAdmin, Student self, Parent of child)
const getStudentTranscript = async (req, res) => {
  try {
    const { id } = req.params;
    const { user } = req;

    // Access control
    if (user.role === 'Student') {
      const self = await prisma.student.findUnique({ where: { userId: user._id } });
      if (!self || self.id !== id) return res.status(403).json({ message: 'Access denied.' });
    }
    if (user.role === 'Parent') {
      const parent = await prisma.parent.findUnique({
        where: { userId: user._id },
        include: { children: { select: { id: true } } }
      });
      const childIds = (parent?.children || []).map(c => c.id);
      if (!childIds.includes(id)) return res.status(403).json({ message: 'Access denied.' });
    }

    const student = await prisma.student.findUnique({
      where: { id },
      include: {
        user: { select: { name: true, email: true } },
        branch: { select: { name: true } }
      }
    });
    if (!student) return res.status(404).json({ message: 'Student not found.' });

    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: id },
      include: {
        academicYear: { select: { id: true, year: true } },
        section: { select: { name: true, class: { select: { name: true, grade: true } } } }
      },
      orderBy: { createdAt: 'asc' }
    });

    const academicHistory = await Promise.all(enrollments.map(async (enrollment) => {
      const yearId = enrollment.academicYearId;

      const grades = await prisma.grade.findMany({
        where: { studentId: id, academicYearId: yearId },
        select: { subject: true, percentage: true, semesterId: true }
      });

      const gpa = grades.length
        ? Number((grades.reduce((s, g) => s + Number(g.percentage || 0), 0) / grades.length).toFixed(2))
        : null;

      const reportCards = await prisma.reportCard.findMany({
        where: { studentId: id, academicYearId: yearId },
        select: { averageScore: true, rank: true, status: true, promotionStatus: true }
      });

      return {
        year: enrollment.academicYear.year,
        grade: enrollment.grade,
        section: enrollment.section ? enrollment.section.name : null,
        className: enrollment.section?.class?.name || null,
        enrollmentStatus: enrollment.status,
        gpa,
        subjectCount: [...new Set(grades.map(g => g.subject))].length,
        reportCards
      };
    }));

    const allGrades = await prisma.grade.findMany({
      where: { studentId: id },
      select: { percentage: true }
    });
    const overallGPA = allGrades.length
      ? Number((allGrades.reduce((s, g) => s + Number(g.percentage || 0), 0) / allGrades.length).toFixed(2))
      : null;

    res.json({
      student: {
        id: student.id,
        name: student.user?.name,
        email: student.user?.email,
        studentId: student.studentId,
        branch: student.branch?.name,
        currentGrade: student.grade
      },
      academicHistory,
      overallGPA,
      totalYearsEnrolled: enrollments.length,
      generatedAt: new Date()
    });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

module.exports = {
  registerStudent,
  getStudents,
  getStudentSubjectSummaries,
  getStudentSubjectResults,
  getStudentPerformance,
  setGradeFee,
  getGradeFees,
  getRegistrationClasses,
  updateStudent,
  deleteStudent,
  promoteStudent,
  repeatStudent,
  setStudentStatus,
  getStudentHistory,
  getStudentTranscript
};
