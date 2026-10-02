const express = require('express');
const feedbackController = require('../controllers/feedback.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');

const router = express.Router({ mergeParams: true });

// -----------------------------------------------------------------------------
// Feedback Routes (/api/v1/feedback)
// -----------------------------------------------------------------------------

// GET /api/v1/feedback/my-feedback - Authenticated student feedback history
router.get(
  '/my-feedback',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => feedbackController.getMyFeedback(req, res, next)
);

// POST /api/v1/feedback/events/:eventId - Alias for submitting event feedback
router.post(
  '/events/:eventId',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => feedbackController.submitFeedback(req, res, next)
);

// GET /api/v1/feedback/events/:eventId/summary - Event feedback summary alias
router.get(
  '/events/:eventId/summary',
  authenticate,
  requireRole('ADMIN', 'COMMUNITY_HEAD'),
  (req, res, next) => feedbackController.getEventFeedbackSummary(req, res, next)
);

module.exports = router;
