const multer = require('multer');
const path = require('path');

const allowedTypes = new Map([
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024, files: 1, fields: 1 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const expectedMimeType = allowedTypes.get(extension);
    if (!expectedMimeType || file.mimetype !== expectedMimeType) {
      const error = new Error('Only matching JPG, JPEG, PNG, and WebP files are allowed.');
      error.name = 'WebsiteImageTypeError';
      return callback(error);
    }
    return callback(null, true);
  },
});

function uploadWebsiteImage(req, res, next) {
  upload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: 'Image exceeds the 4 MB upload limit.' });
    }
    return res.status(400).json({ message: error.message || 'Image upload request is invalid.' });
  });
}

module.exports = { uploadWebsiteImage };
