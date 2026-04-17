'use strict';

const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema(
  {
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    identityType: {
      type: String,
      enum: ['real', 'anon'],
      required: true,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 280,
    },
  },
  { timestamps: true }
);

const postSchema = new mongoose.Schema(
  {
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    identityType: {
      type: String,
      enum: ['real', 'anon'],
      required: true,
    },
    content: {
      type: String,
      trim: true,
      maxlength: 280,
      default: '',
    },
    // Cloudinary media attachments (up to 4, like Twitter)
    mediaItems: [
      {
        url: { type: String, required: true },
        publicId: { type: String, required: true },
        resourceType: { type: String, enum: ['image', 'video', 'raw'], default: 'image' },
        format: { type: String },
        bytes: { type: Number },
        width: { type: Number },
        height: { type: Number },
        duration: { type: Number }, // seconds, for video
      },
    ],
    likes: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        likedAt: { type: Date, default: Date.now },
      },
    ],
    comments: [commentSchema],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Post', postSchema);
