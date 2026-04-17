'use strict';

const router = require('express').Router();
const authenticate = require('../middleware/authenticate');
const {
  switchValidate,
  getMyIdentities,
  switchIdentity,
} = require('../controllers/identityController');

// All identity routes require authentication
router.use(authenticate);

// GET /api/identity/me
router.get('/me', getMyIdentities);

// POST /api/identity/switch
router.post('/switch', switchValidate, switchIdentity);

module.exports = router;
