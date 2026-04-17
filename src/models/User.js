'use strict';

const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Invalid email format'],
    },
    passwordHash: {
      type: String,
      required: true,
      select: false, // never returned in queries by default
    },
    country: {
      type: String,
      required: [true, 'Country is required'],
      trim: true,
    },
    realProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RealProfile',
    },
    anonProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AnonProfile',
    },
    // Tracks the user's currently active identity
    activeIdentity: {
      type: String,
      enum: ['real', 'anon'],
      default: 'real',
    },
    // Stored refresh tokens for rotation / revocation
    refreshTokens: {
      type: [String],
      select: false,
      default: [],
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
