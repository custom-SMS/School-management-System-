const prisma = require('../prisma');
const { parsePagination } = require('../utils/validation');
const { sendSafeError } = require('../utils/errorHandler');

// @desc    Get all audit logs (paginated, filterable)
// @route   GET /api/audit-logs
// @access  SuperAdmin, Admin
const getAuditLogs = async (req, res) => {
  try {
    const { userId, action } = req.query;
    const pagination = parsePagination(req.query, { defaultPage: 1, defaultLimit: 8 });
    if (pagination.error) {
      return res.status(400).json({ message: pagination.error });
    }

    if (userId !== undefined && typeof userId !== 'string') {
      return res.status(400).json({ message: 'Invalid userId filter.' });
    }
    if (action !== undefined && typeof action !== 'string') {
      return res.status(400).json({ message: 'Invalid action filter.' });
    }

    const { page, limit, skip } = pagination;
    const where = {};
    if (userId && userId.trim()) where.userId = userId.trim();
    if (action && action.trim()) where.action = { contains: action.trim(), mode: 'insensitive' };

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true, role: true } }
        },
        orderBy: { timestamp: 'desc' },
        skip,
        take: limit
      }),
      prisma.auditLog.count({ where })
    ]);

    res.status(200).json({
      logs,
      total,
      page,
      totalPages: Math.ceil(total / limit)
    });
  } catch (error) {
    return sendSafeError(res, error, { context: 'getAuditLogs' });
  }
};

module.exports = { getAuditLogs };
