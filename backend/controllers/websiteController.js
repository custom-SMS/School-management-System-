const websiteService = require('../services/websiteService');
const websiteImageService = require('../services/websiteImageService');
const {
  publicWebsiteResponseSchema,
  websiteDraftResponseSchema,
  websitePreviewResponseSchema,
  websitePublishResponseSchema,
  websiteVersionDetailResponseSchema,
  websiteVersionsResponseSchema,
  websiteAssetsResponseSchema,
} = require('../utils/websiteValidation');

function sendValidatedResponse(res, schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const error = new Error('CMS response failed validation');
    error.status = 500;
    throw error;
  }
  return res.json(result.data);
}

async function getPublicWebsite(req, res, next) {
  try {
    const content = await websiteService.getPublishedWebsite();
    res.set('Cache-Control', 'no-cache, must-revalidate');
    return sendValidatedResponse(res, publicWebsiteResponseSchema, content);
  } catch (error) {
    return next(error);
  }
}

async function getWebsiteDraft(req, res, next) {
  try {
    const draft = await websiteService.ensureWebsiteDraft();
    res.set('Cache-Control', 'no-store');
    return sendValidatedResponse(res, websiteDraftResponseSchema, {
      ...draft,
      updatedAt: draft.updatedAt.toISOString(),
    });
  } catch (error) {
    return next(error);
  }
}

async function saveWebsiteDraft(req, res, next) {
  try {
    const draft = await websiteService.saveWebsiteDraft({
      ...req.websiteDraft,
      actorId: req.user?._id || req.user?.id || null,
    });
    res.set('Cache-Control', 'no-store');
    return sendValidatedResponse(res, websiteDraftResponseSchema, {
      ...draft,
      updatedAt: draft.updatedAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof websiteService.StaleWebsiteDraftError) {
      return res.status(409).json({ message: error.message });
    }
    if (error instanceof websiteService.InvalidWebsiteAssetError) {
      return res.status(400).json({ message: error.message });
    }
    if (error instanceof websiteService.InvalidWebsiteSnapshotError) {
      return res.status(400).json({ message: error.message });
    }
    return next(error);
  }
}

async function previewWebsiteDraft(req, res, next) {
  try {
    const draft = await websiteService.ensureWebsiteDraft();
    res.set('Cache-Control', 'no-store');
    return sendValidatedResponse(res, websitePreviewResponseSchema, {
      draftRevision: draft.draftRevision,
      content: draft.content,
    });
  } catch (error) {
    return next(error);
  }
}

async function getWebsiteVersions(req, res, next) {
  try {
    const versions = await websiteService.getWebsiteVersions(req.websiteQuery.limit);
    res.set('Cache-Control', 'no-store');
    return sendValidatedResponse(res, websiteVersionsResponseSchema, versions);
  } catch (error) {
    return next(error);
  }
}

async function publishWebsite(req, res, next) {
  try {
    const result = await websiteService.publishWebsite({
      ...req.websitePublish,
      actorId: req.user?._id || req.user?.id || null,
    });
    res.set('Cache-Control', 'no-store');
    return sendValidatedResponse(res, websitePublishResponseSchema, result);
  } catch (error) {
    if (error instanceof websiteService.StaleWebsiteDraftError) {
      return res.status(409).json({ message: error.message });
    }
    if (error instanceof websiteService.InvalidWebsiteAssetError) {
      return res.status(400).json({ message: error.message });
    }
    if (error instanceof websiteService.InvalidWebsiteSnapshotError) {
      return next(error);
    }
    return next(error);
  }
}

async function getWebsiteVersion(req, res, next) {
  try {
    const version = await websiteService.getWebsiteVersion(
      req.websiteVersionParams.versionId,
    );
    res.set('Cache-Control', 'no-store');
    return sendValidatedResponse(res, websiteVersionDetailResponseSchema, version);
  } catch (error) {
    if (error instanceof websiteService.WebsiteVersionNotFoundError) {
      return res.status(404).json({ message: error.message });
    }
    return next(error);
  }
}

async function restoreWebsiteVersion(req, res, next) {
  try {
    const draft = await websiteService.restoreWebsiteVersion({
      versionId: req.websiteVersionParams.versionId,
      expectedDraftRevision: req.websiteRestore.expectedDraftRevision,
      actorId: req.user?._id || req.user?.id || null,
    });
    res.set('Cache-Control', 'no-store');
    return sendValidatedResponse(res, websiteDraftResponseSchema, {
      ...draft,
      updatedAt: draft.updatedAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof websiteService.StaleWebsiteDraftError) {
      return res.status(409).json({ message: error.message });
    }
    if (error instanceof websiteService.WebsiteVersionNotFoundError) {
      return res.status(404).json({ message: error.message });
    }
    if (error instanceof websiteService.InvalidWebsiteAssetError) {
      return res.status(400).json({ message: error.message });
    }
    return next(error);
  }
}

async function uploadWebsiteImage(req, res, next) {
  try {
    const asset = await websiteImageService.uploadImage({
      file: req.file,
      altText: req.websiteImage.altText,
      actorId: req.user?._id || req.user?.id || null,
    });
    res.set('Cache-Control', 'no-store');
    return res.status(201).json(asset);
  } catch (error) {
    if (error instanceof websiteImageService.InvalidWebsiteImageError) {
      return res.status(400).json({ message: error.message });
    }
    if (error instanceof websiteImageService.WebsiteImageStorageConfigurationError) {
      return res.status(503).json({ message: error.message });
    }
    if (error instanceof websiteImageService.WebsiteImageCleanupError) {
      return res.status(error.status).json({ message: error.message });
    }
    return next(error);
  }
}

async function listWebsiteImages(req, res, next) {
  try {
    const result = await websiteImageService.listAssets();
    res.set('Cache-Control', 'no-store');
    return sendValidatedResponse(res, websiteAssetsResponseSchema, result);
  } catch (error) {
    return next(error);
  }
}

async function updateDraftImageReference(req, res, next) {
  try {
    const draft = await websiteService.updateDraftImageReference({
      ...req.websiteImageReference,
      actorId: req.user?._id || req.user?.id || null,
    });
    res.set('Cache-Control', 'no-store');
    return sendValidatedResponse(res, websiteDraftResponseSchema, {
      ...draft,
      updatedAt: draft.updatedAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof websiteService.StaleWebsiteDraftError) {
      return res.status(409).json({ message: error.message });
    }
    if (error instanceof websiteService.InvalidWebsiteAssetError) {
      return res.status(400).json({ message: error.message });
    }
    if (error instanceof websiteService.InvalidWebsiteSnapshotError) {
      return res.status(409).json({ message: 'Save a complete draft before changing image references.' });
    }
    return next(error);
  }
}

async function softDeleteWebsiteImage(req, res, next) {
  try {
    const result = await websiteImageService.softDeleteImage({
      assetId: req.websiteAssetParams.assetId,
      actorId: req.user?._id || req.user?.id || null,
    });
    res.set('Cache-Control', 'no-store');
    return res.json(result);
  } catch (error) {
    if (error instanceof websiteImageService.WebsiteImageNotFoundError) {
      return res.status(404).json({ message: error.message });
    }
    if (error instanceof websiteImageService.WebsiteImageCleanupError) {
      return res.status(error.status).json({ message: error.message });
    }
    return next(error);
  }
}

async function permanentlyDeleteWebsiteImage(req, res, next) {
  try {
    const result = await websiteImageService.permanentDeleteImage({
      assetId: req.websiteAssetParams.assetId,
      actorId: req.user?._id || req.user?.id || null,
    });
    res.set('Cache-Control', 'no-store');
    return res.json({ id: result.id, status: 'deleted' });
  } catch (error) {
    if (error instanceof websiteImageService.WebsiteImageNotFoundError) {
      return res.status(404).json({ message: error.message });
    }
    if (error instanceof websiteImageService.WebsiteImageReferencedError) {
      return res.status(409).json({ message: error.message });
    }
    if (error instanceof websiteImageService.WebsiteImageCleanupError) {
      return res.status(error.status).json({ message: error.message });
    }
    return next(error);
  }
}

module.exports = {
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
};
