'use strict';

const { z } = require('zod');
const Post = require('../models/Post');
const RealProfile = require('../models/RealProfile');
const AnonProfile = require('../models/AnonProfile');
const VisibilityMeta = require('../models/VisibilityMeta');
const validateRequest = require('../middleware/validateRequest');
const { sanitizePost } = require('../middleware/sanitizeAnonPost');

// ─── Schemas ─────────────────────────────────────────────────────────────────

const createPostSchema = z.object({
  content: z.string().max(280).optional().default(''),
  identityType: z.enum(['real', 'anon']),
});

const feedQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  country: z.string().optional(), // Optional country filter
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Builds a sanitized author block for a real-identity post.
 * @param {string} userId
 */
const buildRealAuthor = async (userId) => {
  const profile = await RealProfile.findOne({ userId }).lean();
  if (!profile) return { identityType: 'real', username: 'unknown', displayName: 'Unknown' };
  return {
    identityType: 'real',
    username: profile.username,
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl,
    bio: profile.bio,
  };
};

/**
 * Builds a sanitized author block for an anon-identity post.
 * ONLY country is included — real identity is never leaked.
 * @param {string} userId
 */
const buildAnonAuthor = async (userId) => {
  const profile = await AnonProfile.findOne({ userId }).lean();
  return {
    identityType: 'anon',
    country: profile?.country ?? 'Unknown',
  };
};

/**
 * Resolves and sanitizes the author block depending on identityType.
 * This is called for every post before sending to the client.
 */
const resolveAuthor = (userId, identityType) =>
  identityType === 'anon' ? buildAnonAuthor(userId) : buildRealAuthor(userId);

/**
 * Formats a lean post document for the API response.
 * Strips authorId, resolves author block, sanitizes comments.
 */
const formatPost = async (post) => {
  const author = await resolveAuthor(post.authorId.toString(), post.identityType);

  // Sanitize comments
  const comments = await Promise.all(
    (post.comments || []).map(async (c) => {
      const commentAuthor = await resolveAuthor(c.authorId.toString(), c.identityType);
      return {
        _id: c._id,
        content: c.content,
        identityType: c.identityType,
        author: commentAuthor,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      };
    })
  );

  return {
    _id: post._id,
    identityType: post.identityType,
    content: post.content,
    mediaItems: post.mediaItems || [],
    author,
    likes: post.likes,
    likesCount: post.likes?.length ?? 0,
    commentsCount: comments.length,
    comments,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
};

// ─── Handlers ────────────────────────────────────────────────────────────────

/**
 * POST /api/posts
 * body (multipart/form-data): { content?, identityType, media? (up to 4 files) }
 *
 * - content is optional if media is provided
 * - media files are uploaded to Cloudinary by the upload middleware before this runs
 */
const createPost = async (req, res, next) => {
  try {
    const { content, identityType } = req.body;

    // Defensive: req.cloudinaryResults is always set by handleMultiUpload, but
    // guard here in case someone calls this endpoint without the upload middleware.
    const rawResults = Array.isArray(req.cloudinaryResults) ? req.cloudinaryResults : [];

    // cloudinaryResults is set by handleMultiUpload middleware
    const mediaItems = rawResults.map((r) => ({
      url: r.url,
      publicId: r.publicId,
      resourceType: r.resourceType,
      format: r.format,
      bytes: r.bytes,
      width: r.width,
      height: r.height,
      duration: r.duration,
    }));

    // Must have at least text OR media
    if (!content && mediaItems.length === 0) {
      return res.status(422).json({
        success: false,
        message: 'Post must have content or at least one media file',
      });
    }

    const post = await Post.create({
      authorId: req.user._id,
      identityType,
      content: content || '',
      mediaItems,
    });

    // Create VisibilityMeta for country-based filtering
    await VisibilityMeta.create({
      postId: post._id,
      country: req.user.country,
    });

    const formatted = await formatPost(post.toObject());

    return res.status(201).json({
      success: true,
      message: 'Post created',
      data: { post: formatted },
    });
  } catch (err) {
    next(err);
  }
};


/**
 * GET /api/posts/feed
 * query: { page, limit, country }
 *
 * Feed logic:
 *  - Real-identity posts → visible to everyone, full profile shown
 *  - Anon-identity posts → visible to everyone, only country shown
 *  - Optional ?country=XX filter uses VisibilityMeta to filter by author country
 */
const getFeed = async (req, res, next) => {
  try {
    const parseResult = feedQuerySchema.safeParse(req.query);
    if (!parseResult.success) {
      return res.status(422).json({ success: false, message: 'Invalid query params' });
    }
    const { page, limit, country } = parseResult.data;

    let postIds;
    if (country) {
      const metas = await VisibilityMeta.find({ country: new RegExp(`^${country}$`, 'i') })
        .select('postId')
        .lean();
      postIds = metas.map((m) => m.postId);
    }

    const query = postIds ? { _id: { $in: postIds } } : {};

    const [posts, total] = await Promise.all([
      Post.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Post.countDocuments(query),
    ]);

    const formatted = await Promise.all(posts.map(formatPost));

    return res.status(200).json({
      success: true,
      data: {
        posts: formatted,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/posts/:id
 */
const getPostById = async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id).lean();

    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }

    const formatted = await formatPost(post);

    return res.status(200).json({ success: true, data: { post: formatted } });
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/posts/:id
 * Only the post owner can delete.
 * Also removes associated Cloudinary assets.
 */
const deletePost = async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id);

    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }

    if (post.authorId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    // Delete Cloudinary assets in the background (non-blocking)
    if (post.mediaItems && post.mediaItems.length > 0) {
      const cloudinary = require('../config/cloudinary');
      Promise.all(
        post.mediaItems.map((item) =>
          cloudinary.uploader.destroy(item.publicId, { resource_type: item.resourceType })
        )
      ).catch((err) => console.error('Cloudinary cleanup error:', err.message));
    }

    await Promise.all([post.deleteOne(), VisibilityMeta.deleteOne({ postId: post._id })]);

    return res.status(200).json({ success: true, message: 'Post deleted' });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/posts/:id/like
 * Toggle like on a post.
 */
const toggleLike = async (req, res, next) => {
  try {
    const post = await Post.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }

    const alreadyLiked = post.likes.some(
      (l) => l.userId.toString() === req.user._id.toString()
    );

    if (alreadyLiked) {
      post.likes = post.likes.filter((l) => l.userId.toString() !== req.user._id.toString());
    } else {
      post.likes.push({ userId: req.user._id });
    }

    await post.save();

    return res.status(200).json({
      success: true,
      data: { liked: !alreadyLiked, likesCount: post.likes.length },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/posts/:id/comments
 * body: { content, identityType }
 * Add a comment to a post using real or anon identity.
 */
const addComment = async (req, res, next) => {
  try {
    const commentSchema = z.object({
      content: z.string().min(1).max(280),
      identityType: z.enum(['real', 'anon']),
    });

    const result = commentSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(422).json({ success: false, message: 'Validation failed', errors: result.error.issues ?? result.error.errors ?? [] });
    }

    const { content, identityType } = result.data;

    const post = await Post.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }

    post.comments.push({ authorId: req.user._id, identityType, content });
    await post.save();

    const newComment = post.comments[post.comments.length - 1];
    const commentAuthor = await resolveAuthor(req.user._id.toString(), identityType);

    return res.status(201).json({
      success: true,
      data: {
        comment: {
          _id: newComment._id,
          content: newComment.content,
          identityType: newComment.identityType,
          author: commentAuthor,
          createdAt: newComment.createdAt,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createPostValidate: validateRequest(createPostSchema),
  createPost,
  getFeed,
  getPostById,
  deletePost,
  toggleLike,
  addComment,
};
