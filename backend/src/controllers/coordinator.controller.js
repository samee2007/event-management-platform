const coordinatorService = require('../services/coordinator.service');

/**
 * Controller handling Event Coordinator assignments and querying.
 */
class CoordinatorController {
  /**
   * Assigns a STUDENT user as an Event Coordinator.
   * POST /api/v1/events/:eventId/coordinators
   */
  async assignCoordinator(req, res, next) {
    try {
      const { eventId } = req.params;
      const targetUserId = req.body.userId || req.body.targetUserId;

      if (!targetUserId) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Target user ID (userId) is required'
          }
        });
      }

      const result = await coordinatorService.assignCoordinator(req.user, eventId, targetUserId);
      const statusCode = (result.isAlreadyAssigned || result.reactivated) ? 200 : 201;

      return res.status(statusCode).json({
        success: true,
        message: result.message,
        data: result.assignment,
        isAlreadyAssigned: result.isAlreadyAssigned
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'COORDINATOR_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves all coordinators for an event.
   * GET /api/v1/events/:eventId/coordinators
   */
  async getEventCoordinators(req, res, next) {
    try {
      const { eventId } = req.params;
      const data = await coordinatorService.getEventCoordinators(req.user, eventId);

      return res.status(200).json({
        success: true,
        data
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'COORDINATOR_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Revokes/deactivates a coordinator assignment for an event.
   * DELETE /api/v1/events/:eventId/coordinators/:userId
   */
  async revokeCoordinator(req, res, next) {
    try {
      const { eventId, userId } = req.params;
      const result = await coordinatorService.revokeCoordinator(req.user, eventId, userId);

      return res.status(200).json({
        success: true,
        message: result.message,
        data: result.assignment
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'COORDINATOR_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves events where the authenticated student has an active coordinator assignment.
   * GET /api/v1/events/my-coordinated-events
   */
  async getMyCoordinatedEvents(req, res, next) {
    try {
      const events = await coordinatorService.getMyCoordinatedEvents(req.user);

      return res.status(200).json({
        success: true,
        data: events
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'COORDINATOR_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }
}

module.exports = new CoordinatorController();
