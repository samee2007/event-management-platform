const express = require('express');
const teamController = require('../controllers/team.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole } = require('../middleware/rbac.middleware');

const router = express.Router();

// -----------------------------------------------------------------------------
// Explicit static student paths first (prevent parameter shadowing)
// -----------------------------------------------------------------------------

// GET /api/v1/teams/my-teams - Authenticated student teams
router.get(
  '/my-teams',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => teamController.getMyTeams(req, res, next)
);

// GET /api/v1/teams/my-invitations - Authenticated student invitations
router.get(
  '/my-invitations',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => teamController.getMyInvitations(req, res, next)
);

// POST /api/v1/teams/join - Join team using 6-character code
router.post(
  '/join',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => teamController.joinByCode(req, res, next)
);

// POST /api/v1/teams - Create team (eventId in body)
router.post(
  '/',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => teamController.createTeam(req, res, next)
);

// -----------------------------------------------------------------------------
// Team-specific parameterized routes
// -----------------------------------------------------------------------------

// GET /api/v1/teams/:teamId - Get team details
router.get(
  '/:teamId',
  authenticate,
  (req, res, next) => teamController.getTeamById(req, res, next)
);

// POST /api/v1/teams/:teamId/invite - Invite teammates (Leader only)
router.post(
  '/:teamId/invite',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => teamController.inviteMembers(req, res, next)
);

// POST /api/v1/teams/:teamId/respond - Accept or decline invitation
router.post(
  '/:teamId/respond',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => teamController.respondToInvitation(req, res, next)
);

// POST /api/v1/teams/:teamId/accept - Accept invitation alias
router.post(
  '/:teamId/accept',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => teamController.acceptInvitation(req, res, next)
);

// POST /api/v1/teams/:teamId/decline - Decline invitation alias
router.post(
  '/:teamId/decline',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => teamController.declineInvitation(req, res, next)
);

// POST /api/v1/teams/:teamId/withdraw - Withdraw from team (Member only)
router.post(
  '/:teamId/withdraw',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => teamController.withdraw(req, res, next)
);

// POST /api/v1/teams/:teamId/disband - Disband team (Leader only)
router.post(
  '/:teamId/disband',
  authenticate,
  requireRole('STUDENT'),
  (req, res, next) => teamController.disband(req, res, next)
);

// PATCH /api/v1/teams/:teamId/exception - Grant incomplete-team exception (COMMUNITY_HEAD, ADMIN)
router.patch(
  '/:teamId/exception',
  authenticate,
  requireRole('COMMUNITY_HEAD', 'ADMIN'),
  (req, res, next) => teamController.grantException(req, res, next)
);

// POST /api/v1/teams/:teamId/exception - Grant exception alias
router.post(
  '/:teamId/exception',
  authenticate,
  requireRole('COMMUNITY_HEAD', 'ADMIN'),
  (req, res, next) => teamController.grantException(req, res, next)
);

module.exports = router;
