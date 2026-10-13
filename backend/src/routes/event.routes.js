const express = require('express');
const eventController = require('../controllers/event.controller');
const registrationController = require('../controllers/registration.controller');
const coordinatorController = require('../controllers/coordinator.controller');
const attendanceRoutes = require('./attendance.routes');
const certificateController = require('../controllers/certificate.controller');
const feedbackController = require('../controllers/feedback.controller');
const teamController = require('../controllers/team.controller');
const { authenticate, optionalAuthenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');

const router = express.Router();

// -----------------------------------------------------------------------------
// Explicit Workflow & Specific Sub-Paths First (to prevent route parameter shadowing)
// -----------------------------------------------------------------------------

// GET /api/v1/events/my-coordinated-events - Events assigned to authenticated student coordinator
router.get(
  '/my-coordinated-events',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => coordinatorController.getMyCoordinatedEvents(req, res, next)
);

// GET /api/v1/events/published - Student & Public Discovery
router.get(
  '/published',
  optionalAuthenticate,
  (req, res, next) => eventController.getPublishedEvents(req, res, next)
);

// GET /api/v1/events/pending-approval - Admin Review Queue
router.get(
  '/pending-approval',
  authenticate,
  requireRole('ADMIN'),
  (req, res, next) => eventController.getPendingEvents(req, res, next)
);

// GET /api/v1/events/my-community - Community Head View Own Events
router.get(
  '/my-community',
  authenticate,
  requireRole('COMMUNITY_HEAD'),
  (req, res, next) => eventController.getMyCommunityEvents(req, res, next)
);

// -----------------------------------------------------------------------------
// Event Creation (COMMUNITY_HEAD or ADMIN)
// -----------------------------------------------------------------------------

// POST /api/v1/events - Create new event draft
router.post(
  '/',
  authenticate,
  requireRole('COMMUNITY_HEAD', 'ADMIN'),
  (req, res, next) => eventController.createEvent(req, res, next)
);

// -----------------------------------------------------------------------------
// Event State Transition Routes
// -----------------------------------------------------------------------------

// POST /api/v1/events/:eventId/submit - Community Head submits DRAFT for approval
router.post(
  '/:eventId/submit',
  authenticate,
  requireRole('COMMUNITY_HEAD'),
  (req, res, next) => eventController.submitEvent(req, res, next)
);

// POST /api/v1/events/:eventId/approve - Admin approves PENDING_APPROVAL -> PUBLISHED
router.post(
  '/:eventId/approve',
  authenticate,
  requireRole('ADMIN'),
  (req, res, next) => eventController.approveEvent(req, res, next)
);

// POST /api/v1/events/:eventId/reject - Admin returns PENDING_APPROVAL -> DRAFT
router.post(
  '/:eventId/reject',
  authenticate,
  requireRole('ADMIN'),
  (req, res, next) => eventController.rejectEvent(req, res, next)
);

// POST /api/v1/events/:eventId/return-to-draft - Admin return to draft alias
router.post(
  '/:eventId/return-to-draft',
  authenticate,
  requireRole('ADMIN'),
  (req, res, next) => eventController.rejectEvent(req, res, next)
);

// PATCH /api/v1/events/:eventId - Community Head / Admin edit DRAFT event
router.patch(
  '/:eventId',
  authenticate,
  requireRole('COMMUNITY_HEAD', 'ADMIN'),
  (req, res, next) => eventController.updateEvent(req, res, next)
);

// PUT /api/v1/events/:eventId - Community Head / Admin edit DRAFT event (alias)
router.put(
  '/:eventId',
  authenticate,
  requireRole('COMMUNITY_HEAD', 'ADMIN'),
  (req, res, next) => eventController.updateEvent(req, res, next)
);

// PATCH /api/v1/events/:eventId/status - Admin status update (Contract compliance)
router.patch(
  '/:eventId/status',
  authenticate,
  requireRole('ADMIN'),
  (req, res, next) => eventController.updateStatus(req, res, next)
);

// -----------------------------------------------------------------------------
// Event Registration Routes (STUDENT) & Roster Routes (COMMUNITY_HEAD, ADMIN)
// -----------------------------------------------------------------------------

// POST /api/v1/events/:eventId/register - Student event signup
router.post(
  '/:eventId/register',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => registrationController.register(req, res, next)
);

// POST /api/v1/events/:eventId/cancel - Student cancel registration
router.post(
  '/:eventId/cancel',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => registrationController.cancel(req, res, next)
);

// GET /api/v1/events/:eventId/roster - Attendee roster (Community Head own community, Event Coordinator assigned event, Admin all)
router.get(
  '/:eventId/roster',
  authenticate,
  requireRole('COMMUNITY_HEAD', 'ADMIN', 'STUDENT'),
  (req, res, next) => registrationController.getEventRoster(req, res, next)
);

// -----------------------------------------------------------------------------
// Team Registration Routes (STUDENT) & Event Teams List
// -----------------------------------------------------------------------------

// POST /api/v1/events/:eventId/teams - Student create team for event
router.post(
  '/:eventId/teams',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => teamController.createTeam(req, res, next)
);

// GET /api/v1/events/:eventId/teams - List teams for event
router.get(
  '/:eventId/teams',
  authenticate,
  (req, res, next) => teamController.getTeamsForEvent(req, res, next)
);

// -----------------------------------------------------------------------------
// Event Coordinator Management Routes
// -----------------------------------------------------------------------------

// POST /api/v1/events/:eventId/coordinators - Assign student coordinator (COMMUNITY_HEAD or ADMIN)
router.post(
  '/:eventId/coordinators',
  authenticate,
  requireRole('COMMUNITY_HEAD', 'ADMIN'),
  (req, res, next) => coordinatorController.assignCoordinator(req, res, next)
);

// GET /api/v1/events/:eventId/coordinators - List event coordinators (COMMUNITY_HEAD or ADMIN)
router.get(
  '/:eventId/coordinators',
  authenticate,
  requireRole('COMMUNITY_HEAD', 'ADMIN'),
  (req, res, next) => coordinatorController.getEventCoordinators(req, res, next)
);

// DELETE /api/v1/events/:eventId/coordinators/:userId - Revoke coordinator assignment (COMMUNITY_HEAD or ADMIN)
router.delete(
  '/:eventId/coordinators/:userId',
  authenticate,
  requireRole('COMMUNITY_HEAD', 'ADMIN'),
  (req, res, next) => coordinatorController.revokeCoordinator(req, res, next)
);

// -----------------------------------------------------------------------------
// Attendance Routes
// -----------------------------------------------------------------------------
router.use('/', attendanceRoutes);

// -----------------------------------------------------------------------------
// Certificate Routes
// -----------------------------------------------------------------------------

// POST /api/v1/events/:eventId/certificates/generate - Generate certificates for eligible attendees
router.post(
  '/:eventId/certificates/generate',
  authenticate,
  requireRole('ADMIN', 'COMMUNITY_HEAD'),
  (req, res, next) => certificateController.generateCertificates(req, res, next)
);

// GET /api/v1/events/:eventId/certificates - View certificates issued for event
router.get(
  '/:eventId/certificates',
  authenticate,
  requireRole('ADMIN', 'COMMUNITY_HEAD'),
  (req, res, next) => certificateController.getEventCertificates(req, res, next)
);

// -----------------------------------------------------------------------------
// Feedback Routes
// -----------------------------------------------------------------------------

// POST /api/v1/events/:eventId/feedback - Submit post-event feedback (Student)
router.post(
  '/:eventId/feedback',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => feedbackController.submitFeedback(req, res, next)
);

// GET /api/v1/events/:eventId/feedback/my - Personal feedback for event (Student)
router.get(
  '/:eventId/feedback/my',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => feedbackController.getMyEventFeedback(req, res, next)
);

// GET /api/v1/events/:eventId/feedback/summary - Aggregate feedback metrics (Community Head & Admin)
router.get(
  '/:eventId/feedback/summary',
  authenticate,
  requireRole('ADMIN', 'COMMUNITY_HEAD'),
  (req, res, next) => feedbackController.getEventFeedbackSummary(req, res, next)
);

// GET /api/v1/events/:eventId/feedback - Alias to summary (per API contract)
router.get(
  '/:eventId/feedback',
  authenticate,
  requireRole('ADMIN', 'COMMUNITY_HEAD'),
  (req, res, next) => feedbackController.getEventFeedbackSummary(req, res, next)
);

// -----------------------------------------------------------------------------
// General Event Discovery & Detail Routes
// -----------------------------------------------------------------------------

// GET /api/v1/events - Public list of published events (or filtered)
router.get(
  '/',
  optionalAuthenticate,
  (req, res, next) => eventController.getPublishedEvents(req, res, next)
);

// GET /api/v1/events/:eventId - Detail view
router.get(
  '/:eventId',
  optionalAuthenticate,
  (req, res, next) => eventController.getEventById(req, res, next)
);

module.exports = router;
