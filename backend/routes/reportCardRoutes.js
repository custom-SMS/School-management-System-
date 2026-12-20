const express = require('express');

const { globalCacheMiddleware } = require('../middleware/globalCacheMiddleware');
const { setCacheResource, invalidateResource } = require('../middleware/cacheMiddleware');

const router = express.Router();
const {
  compileReportCards,
  getReportCard,
  publishReportCards,
  unpublishReportCards,
  togglePublishOne,
  updateReportComments,
  updateHomeroomReview,
  submitToAdmin,
  recallFromAdmin,
  setPromotionStatus,
  getReportCardsByClass,
  upsertHomeroomReview,
  getDynamicReportCard,
  updateDynamicReportCard,
} = require('../controllers/reportCardController');
const { verifyToken, checkRole, checkScope, injectBranchFilter } = require('../middleware/authMiddleware');
const { sensitiveLimiter } = require('../middleware/rateLimiter');

// Full Dynamic Report Card Endpoints
router.get('/full/:studentId/:academicYearId', verifyToken, checkRole(['SuperAdmin', 'Admin', 'Teacher', 'Student', 'Parent']), injectBranchFilter, getDynamicReportCard);
router.put('/full/:studentId/:academicYearId', verifyToken, checkRole(['SuperAdmin', 'Admin', 'Teacher']), injectBranchFilter, invalidateResource('report-cards'), updateDynamicReportCard);

// Compile (Admin/SuperAdmin/BranchAdmin/Teacher)
router.post('/compile', verifyToken, checkScope({ allowedScopes: ['SchoolAdmin', 'BranchAdmin', 'LevelAdmin'], allowedRoles: ['SuperAdmin', 'Admin', 'Teacher'] }), injectBranchFilter, sensitiveLimiter, invalidateResource('report-cards'), compileReportCards);

// Publish all / unpublish all (Admin/SuperAdmin/BranchAdmin)
router.post('/publish', verifyToken, checkScope({ allowedScopes: ['SchoolAdmin', 'BranchAdmin', 'LevelAdmin'], allowedRoles: ['SuperAdmin', 'Admin'] }), injectBranchFilter, sensitiveLimiter, invalidateResource('report-cards'), publishReportCards);
router.post('/unpublish', verifyToken, checkScope({ allowedScopes: ['SchoolAdmin', 'BranchAdmin', 'LevelAdmin'], allowedRoles: ['SuperAdmin', 'Admin'] }), injectBranchFilter, sensitiveLimiter, invalidateResource('report-cards'), unpublishReportCards);

// Homeroom teacher: bulk submit to Admin
router.post('/submit-to-admin', verifyToken, checkRole(['SuperAdmin', 'Admin', 'Teacher']), injectBranchFilter, sensitiveLimiter, invalidateResource('report-cards'), submitToAdmin);

// SuperAdmin: recall submitted report cards from Branch Admin back to Homeroom Review
router.post('/recall-from-admin', verifyToken, checkRole(['SuperAdmin']), invalidateResource('report-cards'), recallFromAdmin);

// Get report cards by class (Teacher/Admin/SuperAdmin)
// MUST be before /:studentId/:academicYearId to avoid route conflict
router.get('/class/:classId/:academicYearId', verifyToken, checkRole(['SuperAdmin', 'Admin', 'Teacher']), injectBranchFilter, setCacheResource('report-cards'), globalCacheMiddleware, getReportCardsByClass);

// Get one report card (Teacher/Admin/SuperAdmin only)
router.get('/:studentId/:academicYearId', verifyToken, checkRole(['SuperAdmin', 'Admin', 'Teacher']), injectBranchFilter, setCacheResource('report-cards'), globalCacheMiddleware, getReportCard);

// Toggle publish for a single report card (Admin/SuperAdmin/BranchAdmin)
router.patch('/:id/publish', verifyToken, checkScope({ allowedScopes: ['SchoolAdmin', 'BranchAdmin', 'LevelAdmin'], allowedRoles: ['SuperAdmin', 'Admin'] }), injectBranchFilter, invalidateResource('report-cards'), togglePublishOne);

// Teacher comments
router.patch('/:id/comments', verifyToken, checkRole(['SuperAdmin', 'Admin', 'Teacher']), injectBranchFilter, invalidateResource('report-cards'), updateReportComments);

// Homeroom teacher review (remarks + conduct + promotion per card)
router.patch('/homeroom-review/upsert', verifyToken, checkRole(['SuperAdmin', 'Admin', 'Teacher']), injectBranchFilter, invalidateResource('report-cards'), upsertHomeroomReview);
router.patch('/:id/homeroom-review', verifyToken, checkRole(['SuperAdmin', 'Admin', 'Teacher']), injectBranchFilter, invalidateResource('report-cards'), updateHomeroomReview);

// Promotion status
router.patch('/:id/promote', verifyToken, checkRole(['SuperAdmin', 'Admin', 'Teacher']), injectBranchFilter, invalidateResource('report-cards'), setPromotionStatus);

module.exports = router;
