const { v2: cloudinary } = require('cloudinary');
const { randomUUID } = require('crypto');

function getCloudinaryCredentials() {
  const cloudinaryUrl = process.env.CLOUDINARY_URL;
  const urlCloudName = cloudinaryUrl?.match(/@([^/?]+)/)?.[1];

  return {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || urlCloudName,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  };
}

function assertCloudinaryConfigured() {
  const credentials = getCloudinaryCredentials();
  if (!credentials.cloudName || !credentials.apiKey || !credentials.apiSecret) {
    const error = new Error('CMS image storage is not configured.');
    error.name = 'WebsiteImageStorageConfigurationError';
    throw error;
  }

  cloudinary.config({
    cloud_name: credentials.cloudName,
    api_key: credentials.apiKey,
    api_secret: credentials.apiSecret,
  });
}

function uploadWebsiteImage(file) {
  assertCloudinaryConfigured();
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'biyyaf-website',
        public_id: `asset-${randomUUID()}`,
        resource_type: 'image',
        overwrite: false,
        unique_filename: false,
      },
      (error, result) => {
        if (error) return reject(error);
        if (!result?.public_id || !result.secure_url || !result.format
          || !Number.isInteger(result.width) || !Number.isInteger(result.height)
          || !Number.isInteger(result.bytes)) {
          return reject(new Error('Cloudinary returned incomplete image metadata.'));
        }
        return resolve(result);
      },
    );
    stream.end(file.buffer);
  });
}

async function deleteWebsiteImage(storageKey) {
  assertCloudinaryConfigured();
  return cloudinary.uploader.destroy(storageKey, {
    resource_type: 'image',
    invalidate: true,
  });
}

module.exports = {
  uploadWebsiteImage,
  deleteWebsiteImage,
};
