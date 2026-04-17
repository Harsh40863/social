'use strict';

const mongoose = require('mongoose');

/**
 * VisibilityMeta stores country-based visibility rules for posts.
 * Used for country-filtered feed queries without touching the Post document.
 */
const visibilityMetaSchema = new mongoose.Schema(
  {
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Post',
      required: true,
      unique: true,
      index: true,
    },
    country: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('VisibilityMeta', visibilityMetaSchema);
