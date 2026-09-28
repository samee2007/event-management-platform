const express = require('express');
const communityController = require('../controllers/community.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');

const router = express.Router();

// -----------------------------------------------------------------------------
// Community Head Scoped Route
// -----------------------------------------------------------------------------

// GET /api/v1/communities/my-community
router.get(
  '/my-community',
  authenticate,
  requireRole('COMMUNITY_HEAD'),
  (req, res, next) => communityController.getMyCommunity(req, res, next)
);

// -----------------------------------------------------------------------------
// Admin Management Routes
// -----------------------------------------------------------------------------

// POST /api/v1/communities
router.post(
  '/',
  authenticate,
  requireRole('ADMIN'),
  (req, res, next) => communityController.createCommunity(req, res, next)
);

// POST /api/v1/communities/:communityId/heads
router.post(
  '/:communityId/heads',
  authenticate,
  requireRole('ADMIN'),
  (req, res, next) => communityController.assignHead(req, res, next)
);

// -----------------------------------------------------------------------------
// Public / Student Discovery Routes
// -----------------------------------------------------------------------------

// GET /api/v1/communities
router.get(
  '/',
  (req, res, next) => communityController.getAllCommunities(req, res, next)
);

// GET /api/v1/communities/:id
router.get(
  '/:id',
  (req, res, next) => communityController.getCommunityById(req, res, next)
);

module.exports = router;
