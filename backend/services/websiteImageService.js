const path = require('path');
const prisma = require('../prisma');
const imageStorage = require('../utils/websiteImageStorage');

const MAX_IMAGE_SIZE_BYTES = 4 * 1024 * 1024;
const allowedFormats = {
  jpg: { mimeType: 'image/jpeg', extensions: ['.jpg', '.jpeg'] },
  png: { mimeType: 'image/png', extensions: ['.png'] },
  webp: { mimeType: 'image/webp', extensions: ['.webp'] },
};

class InvalidWebsiteImageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidWebsiteImageError';
  }
}

class WebsiteImageStorageConfigurationError extends Error {
  constructor() {
    super('CMS image storage is not configured.');
    this.name = 'WebsiteImageStorageConfigurationError';
  }
}

class WebsiteImageReferencedError extends Error {
  constructor() {
    super('This image is in use by the current draft or published website, or a retained version. Replace or remove it from that content before deleting it.');
    this.name = 'WebsiteImageReferencedError';
  }
}

class WebsiteImageNotFoundError extends Error {
  constructor() {
    super('Website image was not found.');
    this.name = 'WebsiteImageNotFoundError';
  }
}

class WebsiteImageCleanupError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'WebsiteImageCleanupError';
    this.status = status;
  }
}

function detectImageFormat(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (buffer.length >= 8
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'png';
  }
  if (buffer.length >= 12
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'webp';
  }
  return null;
}

function validateWebsiteImageFile(file) {
  if (!file?.buffer || !file.originalname || !file.mimetype) {
    throw new InvalidWebsiteImageError('An image file is required.');
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES || file.buffer.length > MAX_IMAGE_SIZE_BYTES) {
    throw new InvalidWebsiteImageError('Image exceeds the 4 MB upload limit.');
  }

  const format = detectImageFormat(file.buffer);
  const extension = path.extname(file.originalname).toLowerCase();
  const detectedFormat = format && allowedFormats[format];
  if (
    !detectedFormat
    || !detectedFormat.extensions.includes(extension)
    || detectedFormat.mimeType !== file.mimetype
  ) {
    throw new InvalidWebsiteImageError('Only valid JPG, JPEG, PNG, and WebP image files are allowed.');
  }
  return { format, mimeType: detectedFormat.mimeType };
}

function sanitizeOriginalFilename(filename) {
  return path.basename(filename).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 255);
}

function assetResponse(asset) {
  return {
    id: asset.id,
    secureUrl: asset.secureUrl,
    originalFilename: asset.originalFilename,
    defaultAltText: asset.defaultAltText,
    mimeType: asset.mimeType,
    format: asset.format,
    width: asset.width,
    height: asset.height,
    fileSizeBytes: asset.fileSizeBytes,
    status: asset.status,
    createdAt: asset.createdAt.toISOString(),
  };
}

async function uploadImage({ file, altText, actorId }) {
  const fileMetadata = validateWebsiteImageFile(file);
  let uploaded;
  try {
    uploaded = await imageStorage.uploadWebsiteImage(file);
  } catch (error) {
    if (error.name === 'WebsiteImageStorageConfigurationError') {
      throw new WebsiteImageStorageConfigurationError();
    }
    throw new WebsiteImageCleanupError('Image storage upload failed.', 502);
  }

  const assetData = {
    storageProvider: 'cloudinary',
    storageKey: uploaded.public_id,
    secureUrl: uploaded.secure_url,
    originalFilename: sanitizeOriginalFilename(file.originalname),
    defaultAltText: altText,
    mimeType: fileMetadata.mimeType,
    format: fileMetadata.format,
    width: uploaded.width,
    height: uploaded.height,
    fileSizeBytes: uploaded.bytes,
    uploadedById: actorId,
    status: 'active',
  };

  try {
    const asset = await prisma.websiteAsset.create({ data: assetData });
    return assetResponse(asset);
  } catch (persistenceError) {
    try {
      await imageStorage.deleteWebsiteImage(uploaded.public_id);
    } catch (cleanupError) {
      try {
        await prisma.websiteAsset.create({
          data: { ...assetData, status: 'cleanup_failed' },
        });
      } catch (trackingError) {
        console.error('[website image orphan cleanup tracking failed]', {
          persistenceError: persistenceError?.message,
          cleanupError: cleanupError?.message,
          trackingError: trackingError?.message,
        });
        throw new WebsiteImageCleanupError(
          'Image metadata could not be saved and storage cleanup requires operator attention.',
          503,
        );
      }
      console.error('[website image upload cleanup failed]', cleanupError?.message || cleanupError);
      throw new WebsiteImageCleanupError(
        'Image metadata could not be saved; storage cleanup is pending.',
        503,
      );
    }
    throw new WebsiteImageCleanupError('Image metadata could not be saved; uploaded image was cleaned up.', 503);
  }
}

async function listAssets() {
  const assets = await prisma.websiteAsset.findMany({
    where: { status: 'active' },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      secureUrl: true,
      originalFilename: true,
      defaultAltText: true,
      mimeType: true,
      format: true,
      width: true,
      height: true,
      fileSizeBytes: true,
      status: true,
      createdAt: true,
    },
  });
  return { assets: assets.map(assetResponse) };
}

async function getAssetForUpdate(transaction, assetId) {
  await transaction.$queryRaw`SELECT "id" FROM website_cms."WebsiteAsset" WHERE "id" = ${assetId} FOR UPDATE`;
  const asset = await transaction.websiteAsset.findUnique({
    where: { id: assetId },
    select: {
      id: true,
      storageProvider: true,
      storageKey: true,
      status: true,
    },
  });
  if (!asset) throw new WebsiteImageNotFoundError();
  return asset;
}

async function ensureWebsiteDocument(transaction) {
  return transaction.websiteDocument.upsert({
    where: { slug: 'biyyaf-landing-page' },
    update: {},
    create: { slug: 'biyyaf-landing-page' },
    select: { id: true },
  });
}

async function softDeleteImage({ assetId, actorId }) {
  return prisma.$transaction(async (transaction) => {
    const asset = await getAssetForUpdate(transaction, assetId);
    if (asset.status === 'deleting' || asset.status === 'cleanup_failed') {
      throw new WebsiteImageCleanupError('Image cleanup is already pending; retry permanent deletion.', 409);
    }
    if (asset.status !== 'soft_deleted') {
      await transaction.websiteAsset.update({
        where: { id: assetId },
        data: { status: 'soft_deleted', softDeletedAt: new Date() },
      });
      const document = await ensureWebsiteDocument(transaction);
      await transaction.websiteAuditLog.create({
        data: {
          documentId: document.id,
          actorId,
          action: 'image_soft_deleted',
          outcome: 'success',
          summary: 'Website image soft-deleted.',
          metadata: { assetId },
        },
      });
    }
    return { id: assetId, status: 'soft_deleted' };
  });
}

async function permanentDeleteImage({ assetId, actorId }) {
  const asset = await prisma.$transaction(async (transaction) => {
    const lockedAsset = await getAssetForUpdate(transaction, assetId);
    const referenceCount = await transaction.websiteContentImageReference.count({
      where: { assetId },
    });
    if (referenceCount > 0) throw new WebsiteImageReferencedError();

    await transaction.websiteAsset.update({
      where: { id: assetId },
      data: { status: 'deleting' },
    });
    const document = await ensureWebsiteDocument(transaction);
    await transaction.websiteAuditLog.create({
      data: {
        documentId: document.id,
        actorId,
        action: 'image_permanent_delete_started',
        outcome: 'success',
        summary: 'Website image permanent deletion started.',
        metadata: { assetId },
      },
    });
    return lockedAsset;
  });

  try {
    if (asset.storageProvider !== 'cloudinary') {
      throw new Error('Unsupported CMS image storage provider.');
    }
    const result = await imageStorage.deleteWebsiteImage(asset.storageKey);
    if (!['ok', 'not found'].includes(result?.result)) {
      throw new Error('Cloudinary did not confirm image deletion.');
    }
  } catch (error) {
    await prisma.websiteAsset.update({
      where: { id: assetId },
      data: { status: 'cleanup_failed' },
    });
    console.error('[website image permanent deletion failed]', error?.message || error);
    throw new WebsiteImageCleanupError(
      'Image remains recorded and storage cleanup can be retried.',
      502,
    );
  }

  try {
    await prisma.$transaction(async (transaction) => {
      const lockedAsset = await getAssetForUpdate(transaction, assetId);
      if (lockedAsset.status !== 'deleting') {
        throw new WebsiteImageCleanupError('Image is not in a deletable state.', 409);
      }
      const referenceCount = await transaction.websiteContentImageReference.count({
        where: { assetId },
      });
      if (referenceCount > 0) throw new WebsiteImageReferencedError();
      await transaction.websiteAsset.delete({ where: { id: assetId } });
      const document = await ensureWebsiteDocument(transaction);
      await transaction.websiteAuditLog.create({
        data: {
          documentId: document.id,
          actorId,
          action: 'image_permanently_deleted',
          outcome: 'success',
          summary: 'Website image permanently deleted.',
          metadata: { assetId },
        },
      });
    });
  } catch (error) {
    console.error('[website image database cleanup failed]', error?.message || error);
    if (error instanceof WebsiteImageReferencedError) throw error;
    throw new WebsiteImageCleanupError(
      'Storage deletion completed, but database cleanup is pending and can be retried.',
      503,
    );
  }
  return { id: assetId };
}

module.exports = {
  uploadImage,
  listAssets,
  softDeleteImage,
  permanentDeleteImage,
  validateWebsiteImageFile,
  assetResponse,
  InvalidWebsiteImageError,
  WebsiteImageStorageConfigurationError,
  WebsiteImageReferencedError,
  WebsiteImageNotFoundError,
  WebsiteImageCleanupError,
};
