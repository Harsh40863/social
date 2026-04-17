'use strict';

const router = require('express').Router();
const authenticate = require('../middleware/authenticate');
const {
  registerValidate,
  loginValidate,
  refreshValidate,
  logoutValidate,
  register,
  login,
  logout,
  refresh,
} = require('../controllers/authController');

// POST /api/auth/register
router.post('/register', registerValidate, register);

// POST /api/auth/login
router.post('/login', loginValidate, login);

// POST /api/auth/logout  (requires access token to identify the session)
router.post('/logout', authenticate, logoutValidate, logout);

// POST /api/auth/refresh
router.post('/refresh', refreshValidate, refresh);

module.exports = router;
