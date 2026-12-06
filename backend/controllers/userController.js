const prisma = require('../prisma');
const bcrypt = require('bcryptjs');
const { logActivity } = require('../middleware/auditLogger');
const { parsePagination } = require('../utils/validation');
const { sendSafeError } = require('../utils/errorHandler');
const { bumpUserSessionVersion } = require('../utils/sessionRevocation');

// Helper to check if a target user is within the requesting admin's branch scope
const isUserInScope = async (reqUser, targetUserId) => {
  if (reqUser.role === 'SuperAdmin') return true;
  if (reqUser.role !== 'Admin') return false;

  const { branchId } = reqUser;

  // All admins below SuperAdmin must have a branchId
  if (!branchId) return false;

  const targetUser = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      id: true,
      role: true,
      studentProfile: { select: { branchId: true } },
      teacherProfile: { select: { branchId: true } },
      parentProfile: {
        select: {
          children: { select: { branchId: true } }
        }
      },
      userScope: { select: { branchId: true } }
    }
  });

  if (!targetUser) return false;

  // Normal admins cannot manage or view SuperAdmins
  if (targetUser.role === 'SuperAdmin') return false;

  // Check branch membership
  if (targetUser.studentProfile?.branchId === branchId) return true;
  if (targetUser.teacherProfile?.branchId === branchId) return true;
  if (targetUser.parentProfile?.children?.some(c => c.branchId === branchId)) return true;
  if (targetUser.userScope?.some(s => s.branchId === branchId)) return true;

  return false;
};

// @desc    Get all users (with optional pagination, search, role filter)
// @route   GET /api/users
// @access  Private (SuperAdmin)
const getUsers = async (req, res) => {
  try {
    const { role, scopeType, schoolId, branchId } = req.user || {};

    let baseWhere = {};

    if (role === 'Admin') {
      if (branchId) {
        baseWhere = {
          OR: [
            { studentProfile: { branchId } },
            { teacherProfile: { branchId } },
            { parentProfile: { children: { some: { branchId } } } },
            { userScope: { some: { branchId } } }
          ]
        };
      } else {
        // Admin without a branch scope sees nothing
        baseWhere = { id: '__none__' };
      }
    }

    const isPaginated = req.query.paginate === 'true' || req.query.page || req.query.limit || req.query.search || req.query.role;

    if (isPaginated) {
      const pagination = parsePagination(req.query, { defaultPage: 1, defaultLimit: 15 });
      if (pagination.error) {
        return res.status(400).json({ message: pagination.error });
      }
      const pageNum = pagination.page;
      const limitNum = pagination.limit;
      const search = req.query.search?.trim();
      const filterRole = req.query.role?.trim();

      const whereConditions = [baseWhere];

      if (filterRole) {
        whereConditions.push({ role: filterRole });
      }

      if (search) {
        whereConditions.push({
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } }
          ]
        });
      }

      const where = whereConditions.length > 1 ? { AND: whereConditions } : baseWhere;

      // Group role counts across baseWhere scope for top summary cards
      const roleGroupCounts = await prisma.user.groupBy({
        by: ['role'],
        where: baseWhere,
        _count: { role: true }
      });

      const roleCounts = {
        SuperAdmin: 0,
        Admin: 0,
        Teacher: 0,
        Cashier: 0,
        Student: 0,
        Parent: 0
      };
      roleGroupCounts.forEach(item => {
        if (roleCounts[item.role] !== undefined) {
          roleCounts[item.role] = item._count.role;
        }
      });

      const [total, users] = await Promise.all([
        prisma.user.count({ where }),
        prisma.user.findMany({
          where,
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
            userScope: {
              select: {
                scopeType: true,
                schoolId: true,
                branchId: true,
                levelId: true
              }
            }
          },
          skip: (pageNum - 1) * limitNum,
          take: limitNum,
          orderBy: { createdAt: 'desc' }
        })
      ]);

      return res.status(200).json({
        users,
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum) || 1,
        roleCounts
      });
    }

    const users = await prisma.user.findMany({
      where: baseWhere,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        userScope: {
          select: {
            scopeType: true,
            schoolId: true,
            branchId: true,
            levelId: true
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    return res.status(200).json(users);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Get single user details
// @route   GET /api/users/:id
// @access  Private (SuperAdmin)
const getUserById = async (req, res) => {
  try {
    const { id } = req.params;

    const hasScope = await isUserInScope(req.user, id);
    if (!hasScope) {
      return res.status(403).json({ message: 'Access Denied. User is outside your scope.' });
    }

    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        studentProfile: {
          select: {
            id: true,
            studentId: true,
            grade: true,
            enrollmentDate: true,
            personalDetails: true,
            familyBackground: true,
            guardianContacts: true,
            guardians: {
              select: {
                id: true,
                parentId: true,
                fullName: true,
                email: true,
                phone: true,
                relationship: true,
                address: true
              }
            },
            enrollments: {
              orderBy: { createdAt: 'desc' },
              select: {
                id: true,
                grade: true,
                status: true,
                createdAt: true,
                academicYear: {
                  select: {
                    year: true
                  }
                },
                section: {
                  select: {
                    name: true,
                    class: {
                      select: {
                        name: true
                      }
                    }
                  }
                }
              }
            }
          }
        },
        parentProfile: {
          select: {
            id: true,
            parentId: true,
            fullName: true,
            email: true,
            phone: true,
            relationship: true,
            address: true,
            createdAt: true,
            children: {
              select: {
                id: true,
                studentId: true,
                grade: true,
                personalDetails: true,
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    isActive: true
                  }
                }
              }
            }
          }
        },
        teacherProfile: {
          select: {
            id: true,
            teacherId: true,
            subject: true,
            qualification: true,
            department: true,
            status: true,
            hireDate: true,
            classes: {
              select: {
                id: true,
                name: true,
                subject: true,
                schedule: true
              }
            },
            assignments: {
              select: {
                id: true,
                assignmentType: true,
                notes: true,
                createdAt: true,
                class: {
                  select: {
                    name: true,
                    subject: true
                  }
                },
                subject: {
                  select: {
                    name: true,
                    department: true
                  }
                },
                students: {
                  select: {
                    id: true,
                    studentId: true,
                    grade: true,
                    user: {
                      select: {
                        id: true,
                        name: true
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const systemId =
      user.studentProfile?.studentId ||
      user.parentProfile?.parentId ||
      user.teacherProfile?.teacherId ||
      null;

    res.status(200).json({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      systemId,
      studentProfile: user.studentProfile,
      parentProfile: user.parentProfile,
      teacherProfile: user.teacherProfile
    });
  } catch (error) {
    console.error('[getUserById] Error:', error);
    return sendSafeError(res, error);
  }
};

// @desc    Activate or deactivate a user
// @route   PATCH /api/users/:id/status
// @access  Private (SuperAdmin)
const updateUserStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    const hasScope = await isUserInScope(req.user, id);
    if (!hasScope) {
      return res.status(403).json({ message: 'Access Denied. User is outside your scope.' });
    }

    if (isActive === undefined) {
      return res.status(400).json({ message: 'isActive status is required.' });
    }

    // Protect from deactivating oneself
    if (id === req.user._id) {
      return res.status(400).json({ message: 'You cannot deactivate your own account.' });
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: { isActive: Boolean(isActive) },
      select: { id: true, name: true, email: true, role: true, isActive: true }
    });

    if (!updatedUser.isActive) {
      await bumpUserSessionVersion(updatedUser.id);
    }

    if (updatedUser.role === 'Teacher' && !updatedUser.isActive) {
      const teacherProfile = await prisma.teacher.findUnique({
        where: { userId: updatedUser.id },
        select: { id: true }
      });

      if (teacherProfile) {
        await prisma.section.updateMany({
          where: { homeroomTeacherId: teacherProfile.id },
          data: { homeroomTeacherId: null }
        });
      }
    }

    await logActivity(
      req.user._id,
      'Update User Status',
      updatedUser.id,
      `User ${updatedUser.name} (${updatedUser.email}) status changed to ${isActive ? 'Active' : 'Inactive'}`
    );

    res.status(200).json({ message: `User status updated to ${isActive ? 'Active' : 'Inactive'}`, user: updatedUser });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Assign/Update user role
// @route   PATCH /api/users/:id/role
// @access  Private (SuperAdmin)
const updateUserRole = async (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    if (!role) {
      return res.status(400).json({ message: 'Role is required.' });
    }

    if (id === req.user._id) {
      return res.status(400).json({ message: 'You cannot change your own role.' });
    }

    const user = await prisma.user.findUnique({
      where: { id }
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    // Only allow toggling between Admin and SuperAdmin
    const validRoles = ['Admin', 'SuperAdmin'];
    if (!validRoles.includes(user.role) || !validRoles.includes(role)) {
      return res.status(403).json({
        message: 'Role change is only permitted between Admin and SuperAdmin.'
      });
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: { role }
    });

    await bumpUserSessionVersion(updatedUser.id);

    res.json(updatedUser);
  } catch (error) {
    return sendSafeError(res, error);
  }
};

// @desc    Reset user password
// @route   POST /api/users/:id/reset-password
// @access  Private (SuperAdmin)
const resetUserPassword = async (req, res) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body;

    const hasScope = await isUserInScope(req.user, id);
    if (!hasScope) {
      return res.status(403).json({ message: 'Access Denied. User is outside your scope.' });
    }

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters long.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    const updatedUser = await prisma.user.update({
      where: { id },
      data: { password: hashedPassword },
      select: { id: true, name: true, email: true }
    });

    await bumpUserSessionVersion(updatedUser.id);

    await logActivity(
      req.user._id,
      'Reset User Password',
      updatedUser.id,
      `Password reset for user ${updatedUser.name} (${updatedUser.email})`
    );

    res.status(200).json({ message: 'Password reset successfully.' });
  } catch (error) {
    return sendSafeError(res, error);
  }
};

module.exports = {
  getUsers,
  getUserById,
  updateUserStatus,
  updateUserRole,
  resetUserPassword
};
