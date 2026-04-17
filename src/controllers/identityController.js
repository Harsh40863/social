'use strict';

const { z } = require('zod');
const RealProfile = require('../models/RealProfile');
const AnonProfile = require('../models/AnonProfile');
const validateRequest = require('../middleware/validateRequest');

// ─── Schemas ─────────────────────────────────────────────────────────────────

const switchSchema = z.object({
  identity: z.enum(['real', 'anon']),
});

// ─── Handlers ────────────────────────────────────────────────────────────────

/**
 * GET /api/identity/me
 * Returns both real and anon profiles for the authenticated user.
 */
const getMyIdentities = async (req, res, next) => {
  try {
    const [realProfile, anonProfile] = await Promise.all([
      RealProfile.findOne({ userId: req.user._id }).lean(),
      AnonProfile.findOne({ userId: req.user._id }).lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        realProfile: realProfile
          ? {
              id: realProfile._id,
              username: realProfile.username,
              displayName: realProfile.displayName,
              avatarUrl: realProfile.avatarUrl,
              bio: realProfile.bio,
            }
          : null,
        anonProfile: anonProfile
          ? {
              id: anonProfile._id,
              country: anonProfile.country,
            }
          : null,
        activeIdentity: req.user.activeIdentity || 'real',
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/identity/switch
 * body: { identity: "real" | "anon" }
 *
 * Stores the chosen identity in the session (here: updates the user's
 * activeIdentity field).  The frontend should reflect this and send the right
 * identityType when creating posts.
 */
const switchIdentity = async (req, res, next) => {
  try {
    const { identity } = req.body;

    // Persist active identity on the user document for convenience
    req.user.activeIdentity = identity;
    await req.user.save();

    const profile =
      identity === 'real'
        ? await RealProfile.findOne({ userId: req.user._id }).lean()
        : await AnonProfile.findOne({ userId: req.user._id }).lean();

    const profileData =
      identity === 'real'
        ? {
            id: profile._id,
            username: profile.username,
            displayName: profile.displayName,
            avatarUrl: profile.avatarUrl,
            bio: profile.bio,
          }
        : {
            id: profile._id,
            country: profile.country,
          };

    return res.status(200).json({
      success: true,
      message: `Switched to ${identity} identity`,
      data: {
        activeIdentity: identity,
        profile: profileData,
      },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  switchValidate: validateRequest(switchSchema),
  getMyIdentities,
  switchIdentity,
};
