'use strict';

const multer = require('multer');
const { Readable } = require('stream');
const cloudinary = require('../config/cloudinary');

// ─── Multer — memory storage (no disk writes) ────────────────────────────────

const ALLOWED_MIME = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'video/webm',
];

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB

const multerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(
        Object.assign(new Error('Unsupported file type. Allowed: JPEG, PNG, GIF, WebP, MP4, MOV, WebM'), {
          status: 415,
        })
      );
    }
  },
});

// ─── Cloudinary upload helper ─────────────────────────────────────────────────

/**
 * Streams a buffer to Cloudinary and resolves with the upload result.
 * @param {Buffer} buffer
 * @param {object} options  Cloudinary upload options
 * @returns {Promise<object>} Cloudinary upload result
 */
const uploadBufferToCloudinary = (buffer, options = {}) =>
  new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: 'knock',
        resource_type: 'auto', // handles both image and video
        ...options,
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );

    const readable = new Readable();
    readable.push(buffer);
    readable.push(null);
    readable.pipe(uploadStream);
  });

// ─── Express Middleware ───────────────────────────────────────────────────────

/**
 * upload.single('media')  — accepts one file under the field name "media"
 *
 * After multer runs, this middleware:
 *  1. If no file was uploaded → continues with req.cloudinaryUrl = null
 *  2. If a file was uploaded → uploads to Cloudinary → attaches result to req
 *
 * req.cloudinaryResult = {
 *   url, secureUrl, publicId, resourceType, width, height, format, bytes
 * }
 */
const handleUpload = [
  multerUpload.single('media'),
  async (req, res, next) => {
    if (!req.file) {
      req.cloudinaryResult = null;
      return next();
    }

    try {
      const result = await uploadBufferToCloudinary(req.file.buffer, {
        // Use original filename (without extension) as public_id hint
        public_id: `${Date.now()}-${req.file.originalname.replace(/\.[^.]+$/, '')}`,
      });

      req.cloudinaryResult = {
        url: result.secure_url,
        publicId: result.public_id,
        resourceType: result.resource_type,
        format: result.format,
        bytes: result.bytes,
        width: result.width || null,
        height: result.height || null,
        duration: result.duration || null, // for videos
      };

      next();
    } catch (err) {
      next(
        Object.assign(new Error('Media upload failed: ' + err.message), { status: 502 })
      );
    }
  },
];

/**
 * upload.array('media', 4)  — accepts up to 4 files under the field "media"
 * Useful for multi-image posts (Twitter-style).
 */
const handleMultiUpload = [
  multerUpload.array('media', 4),
  async (req, res, next) => {
    if (!req.files || req.files.length === 0) {
      req.cloudinaryResults = [];
      return next();
    }

    try {
      const results = await Promise.all(
        req.files.map((file, i) =>
          uploadBufferToCloudinary(file.buffer, {
            public_id: `${Date.now()}-${i}-${file.originalname.replace(/\.[^.]+$/, '')}`,
          })
        )
      );

      req.cloudinaryResults = results.map((result) => ({
        url: result.secure_url,
        publicId: result.public_id,
        resourceType: result.resource_type,
        format: result.format,
        bytes: result.bytes,
        width: result.width || null,
        height: result.height || null,
        duration: result.duration || null,
      }));

      next();
    } catch (err) {
      next(
        Object.assign(new Error('Media upload failed: ' + err.message), { status: 502 })
      );
    }
  },
];

module.exports = { handleUpload, handleMultiUpload, uploadBufferToCloudinary };
