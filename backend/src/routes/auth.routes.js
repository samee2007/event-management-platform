const express = require('express');
const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');

const router = express.Router();

// -----------------------------------------------------------------------------
// Core Authentication Endpoints
// -----------------------------------------------------------------------------

/**
 * @route   POST /api/v1/auth/login
 * @desc    Authenticate user with email and password, return JWT access token and safe profile
 * @access  Public
 */
router.post('/login', (req, res, next) => authController.login(req, res, next));

/**
 * @route   GET /api/v1/auth/me
 * @desc    Get current authenticated user's safe identity and role
 * @access  Private (Authenticated Active User)
 */
router.get('/me', authenticate, (req, res, next) => authController.getMe(req, res, next));

// -----------------------------------------------------------------------------
// RBAC Test Verification Endpoints (Development / Review MVP)
// Used to verify server-side authorization boundaries before full module implementation.
// These endpoints are clearly isolated for easy removal/replacement in later phases.
// -----------------------------------------------------------------------------

/**
 * @route   GET /api/v1/auth/test/admin
 * @desc    Protected test endpoint restricted strictly to ADMIN role
 * @access  Private (ADMIN only)
 */
router.get('/test/admin', authenticate, requireRole('ADMIN'), (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Access granted: You are authorized as an ADMIN',
    data: {
      user: {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role
      }
    }
  });
});

/**
 * @route   GET /api/v1/auth/test/community-head
 * @desc    Protected test endpoint restricted strictly to COMMUNITY_HEAD role
 * @access  Private (COMMUNITY_HEAD only)
 */
router.get('/test/community-head', authenticate, requireRole('COMMUNITY_HEAD'), (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Access granted: You are authorized as a COMMUNITY_HEAD',
    data: {
      user: {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role
      }
    }
  });
});

/**
 * @route   GET /api/v1/auth/test/student
 * @desc    Protected test endpoint restricted strictly to STUDENT role
 * @access  Private (STUDENT only)
 */
router.get('/test/student', authenticate, requireRole('STUDENT'), (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Access granted: You are authorized as a STUDENT',
    data: {
      user: {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role
      }
    }
  });
});

/**
 * @route   GET /api/v1/auth/test/attendance-coordinator
 * @desc    Protected test endpoint restricted strictly to ATTENDANCE_COORDINATOR role
 * @access  Private (ATTENDANCE_COORDINATOR only)
 */
router.get('/test/attendance-coordinator', authenticate, requireRole('ATTENDANCE_COORDINATOR'), (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Access granted: You are authorized as an ATTENDANCE_COORDINATOR',
    data: {
      user: {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role
      }
    }
  });
});

module.exports = router;
