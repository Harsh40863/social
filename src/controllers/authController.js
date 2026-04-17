'use strict';

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');

const env = require('../config/env');
const User = require('../models/User');
const RealProfile = require('../models/RealProfile');
const AnonProfile = require('../models/AnonProfile');
const validateRequest = require('../middleware/validateRequest');

// ─── Schemas ────────────────────────────────────────────────────────────────

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  country: z.string().min(2).max(60),
  username: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[a-z0-9_]+$/, 'Username may only contain lowercase letters, numbers and underscores'),
  displayName: z.string().min(1).max(60),
  bio: z.string().max(280).optional().default(''),
  avatarUrl: z.string().url().optional().default(''),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

// ─── Token helpers ───────────────────────────────────────────────────────────

const signAccessToken = (userId) =>
  jwt.sign({ sub: userId }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
  });

const signRefreshToken = (userId) =>
  jwt.sign({ sub: userId }, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN,
  });

// ─── Handlers ────────────────────────────────────────────────────────────────

/**
 * POST /api/auth/register
 */
const register = async (req, res, next) => {
  try {
    const { email, password, country, username, displayName, bio, avatarUrl } = req.body;

    // Check email uniqueness
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({ success: false, message: 'Email already registered' });
    }

    // Check username uniqueness
    const existingUsername = await RealProfile.findOne({ username });
    if (existingUsername) {
      return res.status(409).json({ success: false, message: 'Username already taken' });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    // Create the user first (without profile refs)
    const user = await User.create({ email, passwordHash, country });

    // Create both profiles
    const [realProfile, anonProfile] = await Promise.all([
      RealProfile.create({ userId: user._id, username, displayName, bio, avatarUrl }),
      AnonProfile.create({ userId: user._id, country }),
    ]);

    // Link profiles back to user
    user.realProfileId = realProfile._id;
    user.anonProfileId = anonProfile._id;
    await user.save();

    const accessToken = signAccessToken(user._id);
    const refreshToken = signRefreshToken(user._id);

    // Store refresh token
    await User.findByIdAndUpdate(user._id, { $push: { refreshTokens: refreshToken } });

    return res.status(201).json({
      success: true,
      message: 'Account created',
      data: {
        accessToken,
        refreshToken,
        user: {
          id: user._id,
          email: user.email,
          country: user.country,
          realProfile: {
            id: realProfile._id,
            username: realProfile.username,
            displayName: realProfile.displayName,
            avatarUrl: realProfile.avatarUrl,
            bio: realProfile.bio,
          },
          anonProfile: {
            id: anonProfile._id,
            country: anonProfile.country,
          },
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/auth/login
 */
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email })
      .select('+passwordHash +refreshTokens')
      .populate('realProfileId')
      .populate('anonProfileId');

    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const accessToken = signAccessToken(user._id);
    const refreshToken = signRefreshToken(user._id);

    // Append the new refresh token
    user.refreshTokens.push(refreshToken);
    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        accessToken,
        refreshToken,
        user: {
          id: user._id,
          email: user.email,
          country: user.country,
          realProfile: user.realProfileId,
          anonProfile: user.anonProfileId,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/auth/logout
 * Requires: { refreshToken } in body
 */
const logout = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;

    if (refreshToken) {
      // Remove this specific refresh token from DB (token rotation / revocation)
      await User.findByIdAndUpdate(req.user._id, {
        $pull: { refreshTokens: refreshToken },
      });
    }

    return res.status(200).json({ success: true, message: 'Logged out' });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/auth/refresh
 * Issues a new access token using a valid refresh token.
 */
const refresh = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;

    let payload;
    try {
      payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET);
    } catch {
      return res.status(401).json({ success: false, message: 'Invalid or expired refresh token' });
    }

    const user = await User.findById(payload.sub).select('+refreshTokens');
    if (!user || !user.refreshTokens.includes(refreshToken)) {
      return res.status(401).json({ success: false, message: 'Refresh token revoked' });
    }

    // Rotate: remove old token, issue new pair
    const newAccess = signAccessToken(user._id);
    const newRefresh = signRefreshToken(user._id);

    user.refreshTokens = user.refreshTokens.filter((t) => t !== refreshToken);
    user.refreshTokens.push(newRefresh);
    await user.save();

    return res.status(200).json({
      success: true,
      data: { accessToken: newAccess, refreshToken: newRefresh },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  // Validation middleware baked in for clean router definition
  registerValidate: validateRequest(registerSchema),
  loginValidate: validateRequest(loginSchema),
  refreshValidate: validateRequest(refreshSchema),
  logoutValidate: validateRequest(z.object({ refreshToken: z.string().optional() })),
  register,
  login,
  logout,
  refresh,
};
