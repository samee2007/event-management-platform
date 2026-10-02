const express = require('express');
const certificateController = require('../controllers/certificate.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');

const router = express.Router({ mergeParams: true });

// -----------------------------------------------------------------------------
// Certificate Routes (/api/v1/certificates)
// -----------------------------------------------------------------------------

// GET /api/v1/certificates/my-certificates - Student "My Certificates" repository
router.get(
  '/my-certificates',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => certificateController.getMyCertificates(req, res, next)
);

// GET /api/v1/certificates/:certificateId/download - Authorized certificate download / view
router.get(
  '/:certificateId/download',
  authenticate,
  (req, res, next) => certificateController.downloadCertificate(req, res, next)
);

// POST /api/v1/certificates/events/:eventId/generate - Direct event certificate generation alias
router.post(
  '/events/:eventId/generate',
  authenticate,
  requireRole('ADMIN', 'COMMUNITY_HEAD'),
  (req, res, next) => certificateController.generateCertificates(req, res, next)
);

// GET /api/v1/certificates/events/:eventId - Event certificates overview
router.get(
  '/events/:eventId',
  authenticate,
  requireRole('ADMIN', 'COMMUNITY_HEAD'),
  (req, res, next) => certificateController.getEventCertificates(req, res, next)
);

module.exports = router;
