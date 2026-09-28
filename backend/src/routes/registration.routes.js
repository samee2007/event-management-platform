const express = require('express');
const registrationController = require('../controllers/registration.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');

const router = express.Router();

// GET /api/v1/registrations/my-registrations - Authenticated Student registrations ("My Events")
router.get(
  '/my-registrations',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => registrationController.getMyRegistrations(req, res, next)
);

// GET /api/v1/registrations/my-events - Alias for contract flexibility
router.get(
  '/my-events',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => registrationController.getMyRegistrations(req, res, next)
);

module.exports = router;
