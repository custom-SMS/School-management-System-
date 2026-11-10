const express = require('express');
const { verifyToken, checkRole } = require('../middleware/authMiddleware');
const {
  getPublicWebsite,
  getWebsiteDraft,
  saveWebsiteDraft,
  previewWebsiteDraft,
  getWebsiteVersions,
  publishWebsite,
  getWebsiteVersion,
  restoreWebsiteVersion,
  uploadWebsiteImage,
  listWebsiteImages,
  updateDraftImageReference,
  softDeleteWebsiteImage,
  permanentlyDeleteWebsiteImage,
} = require('../controllers/websiteController');
const { uploadWebsiteImage: receiveWebsiteImage } = require('../middleware/websiteImageUpload');
const {
  validateWebsiteDraftBody,
  validatePublishWebsiteBody,
  validateRestoreWebsiteBody,
  validateWebsiteVersionsQuery,
  validateWebsiteVersionParams,
  validateWebsiteAssetParams,
  validateWebsiteImageUpload,
  validateWebsiteImageReference,
} = require('../utils/websiteValidation');

const router = express.Router();

router.get('/website/public', getPublicWebsite);
router.get(
  '/admin/website/draft',
  verifyToken,
  checkRole(['SuperAdmin']),
  getWebsiteDraft,
);
router.put(
  '/admin/website/draft',
  verifyToken,
  checkRole(['SuperAdmin']),
  validateWebsiteDraftBody,
  saveWebsiteDraft,
);
router.get(
  '/admin/website/draft/preview',
  verifyToken,
  checkRole(['SuperAdmin']),
  previewWebsiteDraft,
);
router.get(
  '/admin/website/versions',
  verifyToken,
  checkRole(['SuperAdmin']),
  validateWebsiteVersionsQuery,
  getWebsiteVersions,
);
router.get(
  '/admin/website/versions/:versionId',
  verifyToken,
  checkRole(['SuperAdmin']),
  validateWebsiteVersionParams,
  getWebsiteVersion,
);
router.post(
  '/admin/website/versions/:versionId/restore',
  verifyToken,
  checkRole(['SuperAdmin']),
  validateWebsiteVersionParams,
  validateRestoreWebsiteBody,
  restoreWebsiteVersion,
);
router.post(
  '/admin/website/publish',
  verifyToken,
  checkRole(['SuperAdmin']),
  validatePublishWebsiteBody,
  publishWebsite,
);
router.get(
  '/admin/website/images',
  verifyToken,
  checkRole(['SuperAdmin']),
  listWebsiteImages,
);
router.post(
  '/admin/website/images',
  verifyToken,
  checkRole(['SuperAdmin']),
  receiveWebsiteImage,
  validateWebsiteImageUpload,
  uploadWebsiteImage,
);
router.put(
  '/admin/website/draft/images/reference',
  verifyToken,
  checkRole(['SuperAdmin']),
  validateWebsiteImageReference,
  updateDraftImageReference,
);
router.delete(
  '/admin/website/images/:assetId/permanent',
  verifyToken,
  checkRole(['SuperAdmin']),
  validateWebsiteAssetParams,
  permanentlyDeleteWebsiteImage,
);
router.delete(
  '/admin/website/images/:assetId',
  verifyToken,
  checkRole(['SuperAdmin']),
  validateWebsiteAssetParams,
  softDeleteWebsiteImage,
);

module.exports = router;
