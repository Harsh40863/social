'use strict';

const router = require('express').Router();
const authenticate = require('../middleware/authenticate');
const { handleMultiUpload } = require('../middleware/upload');
const {
  createPostValidate,
  createPost,
  getFeed,
  getPostById,
  deletePost,
  toggleLike,
  addComment,
} = require('../controllers/postController');

// GET /api/posts/feed  — paginated, optional ?country=XX filter
router.get('/feed', authenticate, getFeed);

// GET /api/posts/:id
router.get('/:id', authenticate, getPostById);

// POST /api/posts — multipart/form-data with optional media (up to 4 files)
// Flow: authenticate → upload to Cloudinary → validate text fields → create post
router.post('/', authenticate, ...handleMultiUpload, createPostValidate, createPost);

// DELETE /api/posts/:id
router.delete('/:id', authenticate, deletePost);

// POST /api/posts/:id/like (toggle)
router.post('/:id/like', authenticate, toggleLike);

// POST /api/posts/:id/comments
router.post('/:id/comments', authenticate, addComment);

module.exports = router;
