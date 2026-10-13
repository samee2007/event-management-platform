const teamService = require('../services/team.service');

/**
 * Controller handling Team Registration, Membership, and Exception HTTP endpoints.
 */
class TeamController {
  /**
   * Creates a team for an event with the authenticated student as leader.
   * POST /api/v1/events/:eventId/teams OR POST /api/v1/teams
   */
  async createTeam(req, res, next) {
    try {
      const eventId = req.params.eventId || req.body.eventId;
      const team = await teamService.createTeam(req.user, eventId, req.body);

      return res.status(201).json({
        success: true,
        message: 'Team successfully created',
        data: team
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'TEAM_CREATION_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Invites one or more students to a team by email.
   * POST /api/v1/teams/:teamId/invite
   */
  async inviteMembers(req, res, next) {
    try {
      const { teamId } = req.params;
      const emails = req.body.emails || req.body.email || req.body.inviteeEmails;
      const updatedTeam = await teamService.inviteMembers(req.user, teamId, emails);

      return res.status(200).json({
        success: true,
        message: 'Invitations sent successfully',
        data: updatedTeam
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'INVITATION_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Responds to an invitation (ACCEPT or DECLINE).
   * POST /api/v1/teams/:teamId/respond
   */
  async respondToInvitation(req, res, next) {
    try {
      const { teamId } = req.params;
      const action = req.body.action || (req.body.accept ? 'ACCEPT' : req.body.accept === false ? 'DECLINE' : null);
      const result = await teamService.respondToInvitation(req.user, teamId, action);

      return res.status(200).json({
        success: true,
        message: result.message || 'Invitation response recorded',
        data: result
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'INVITATION_RESPONSE_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Accepts an invitation.
   * POST /api/v1/teams/:teamId/accept
   */
  async acceptInvitation(req, res, next) {
    try {
      const { teamId } = req.params;
      const result = await teamService.respondToInvitation(req.user, teamId, 'ACCEPT');

      return res.status(200).json({
        success: true,
        message: 'Successfully accepted team invitation',
        data: result
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'INVITATION_ACCEPT_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Declines an invitation.
   * POST /api/v1/teams/:teamId/decline
   */
  async declineInvitation(req, res, next) {
    try {
      const { teamId } = req.params;
      const result = await teamService.respondToInvitation(req.user, teamId, 'DECLINE');

      return res.status(200).json({
        success: true,
        message: 'Successfully declined team invitation',
        data: result
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'INVITATION_DECLINE_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Joins a team using its 6-character code.
   * POST /api/v1/teams/join
   */
  async joinByCode(req, res, next) {
    try {
      const { code } = req.body;
      const team = await teamService.joinTeamByCode(req.user, code);

      return res.status(200).json({
        success: true,
        message: 'Successfully joined team',
        data: team
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'JOIN_TEAM_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Withdraws from a team.
   * POST /api/v1/teams/:teamId/withdraw
   */
  async withdraw(req, res, next) {
    try {
      const { teamId } = req.params;
      const result = await teamService.withdrawFromTeam(req.user, teamId);

      return res.status(200).json({
        success: true,
        message: 'Successfully withdrawn from team',
        data: result
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'WITHDRAWAL_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Disbands a team (leader only).
   * POST /api/v1/teams/:teamId/disband
   */
  async disband(req, res, next) {
    try {
      const { teamId } = req.params;
      const result = await teamService.disbandTeam(req.user, teamId);

      return res.status(200).json({
        success: true,
        message: 'Team successfully disbanded',
        data: result
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'DISBAND_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Grants an incomplete-team exception (Community Head or Admin only).
   * PATCH /api/v1/teams/:teamId/exception OR POST /api/v1/teams/:teamId/exception
   */
  async grantException(req, res, next) {
    try {
      const { teamId } = req.params;
      const updatedTeam = await teamService.grantTeamException(req.user, teamId, req.body);

      return res.status(200).json({
        success: true,
        message: 'Incomplete-team exception granted successfully',
        data: updatedTeam
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'EXCEPTION_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves authenticated student's teams ("My Teams").
   * GET /api/v1/teams/my-teams
   */
  async getMyTeams(req, res, next) {
    try {
      const teams = await teamService.getMyTeams(req.user);

      return res.status(200).json({
        success: true,
        message: 'Student teams retrieved successfully',
        data: teams
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'TEAM_FETCH_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves authenticated student's pending invitations.
   * GET /api/v1/teams/my-invitations
   */
  async getMyInvitations(req, res, next) {
    try {
      const invitations = await teamService.getMyInvitations(req.user);

      return res.status(200).json({
        success: true,
        message: 'Pending team invitations retrieved successfully',
        data: invitations
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'INVITATION_FETCH_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves team details by ID.
   * GET /api/v1/teams/:teamId
   */
  async getTeamById(req, res, next) {
    try {
      const { teamId } = req.params;
      const team = await teamService.getTeamById(req.user, teamId);

      return res.status(200).json({
        success: true,
        message: 'Team details retrieved successfully',
        data: team
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'TEAM_FETCH_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves all teams for a specific event.
   * GET /api/v1/events/:eventId/teams
   */
  async getTeamsForEvent(req, res, next) {
    try {
      const { eventId } = req.params;
      const teams = await teamService.getTeamsForEvent(req.user, eventId);

      return res.status(200).json({
        success: true,
        message: 'Event teams retrieved successfully',
        data: teams
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'EVENT_TEAMS_FETCH_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }
}

module.exports = new TeamController();
