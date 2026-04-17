'use strict';

const AnonProfile = require('../models/AnonProfile');

/**
 * sanitizeAnonPost
 *
 * Must be used as a response-level utility (not Express middleware) because
 * it needs async DB access per post.  It takes a raw Post document and
 * returns a sanitized plain object safe to send to any client.
 *
 * Rules:
 *  - If identityType === 'anon':
 *      • authorId is replaced with { country } from AnonProfile
 *      • All real-identity fields (username, displayName, avatarUrl, bio) are stripped
 *  - If identityType === 'real':
 *      • Post is returned as-is (populated normally by the caller)
 *  - Comments follow the same rule per their own identityType
 *
 * @param {object} post - Lean post object (already .toObject()-ed or lean)
 * @param {Map<string,object>} anonProfileCache - Cache of userId → AnonProfile
 * @returns {object} sanitized post plain object
 */
const sanitizePost = async (post, anonProfileCache = new Map()) => {
  const sanitized = { ...post };

  // --- Sanitize top-level author ---
  if (post.identityType === 'anon') {
    const userId = post.authorId?._id?.toString() || post.authorId?.toString();

    let anonProfile = anonProfileCache.get(userId);
    if (!anonProfile) {
      anonProfile = await AnonProfile.findOne({ userId }).lean();
      if (userId) anonProfileCache.set(userId, anonProfile);
    }

    sanitized.author = {
      identityType: 'anon',
      country: anonProfile?.country ?? 'Unknown',
    };
    // Remove the raw populated authorId — real identity must not leak
    delete sanitized.authorId;
  }

  // --- Sanitize embedded comments ---
  if (Array.isArray(post.comments)) {
    sanitized.comments = await Promise.all(
      post.comments.map(async (comment) => {
        if (comment.identityType === 'anon') {
          const cUserId =
            comment.authorId?._id?.toString() || comment.authorId?.toString();

          let anonProfile = anonProfileCache.get(cUserId);
          if (!anonProfile) {
            anonProfile = await AnonProfile.findOne({ userId: cUserId }).lean();
            if (cUserId) anonProfileCache.set(cUserId, anonProfile);
          }

          return {
            _id: comment._id,
            identityType: 'anon',
            content: comment.content,
            country: anonProfile?.country ?? 'Unknown',
            createdAt: comment.createdAt,
            updatedAt: comment.updatedAt,
          };
        }
        return comment;
      })
    );
  }

  return sanitized;
};

/**
 * Express middleware version — sanitizes res.locals.posts (array) or
 * res.locals.post (single) and calls next().
 * Used only when the controller sets those locals before calling next().
 */
const sanitizeAnonPostMiddleware = async (req, res, next) => {
  try {
    const cache = new Map();

    if (Array.isArray(res.locals.posts)) {
      res.locals.posts = await Promise.all(
        res.locals.posts.map((p) => sanitizePost(p, cache))
      );
    }

    if (res.locals.post) {
      res.locals.post = await sanitizePost(res.locals.post, cache);
    }

    next();
  } catch (err) {
    next(err);
  }
};

// Export both the utility and the middleware
sanitizeAnonPostMiddleware.sanitizePost = sanitizePost;
module.exports = sanitizeAnonPostMiddleware;
