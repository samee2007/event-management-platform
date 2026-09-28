const registrationService = require('../services/registration.service');

/**
 * Controller handling Event Registration HTTP endpoints.
 */
class RegistrationController {
  /**
   * Registers the authenticated student for an event.
   * POST /api/v1/events/:eventId/register
   */
  async register(req, res, next) {
    try {
      const { eventId } = req.params;
      const registration = await registrationService.registerForEvent(req.user, eventId);

      return res.status(201).json({
        success: true,
        message: 'Successfully registered for event',
        data: registration
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'REGISTRATION_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Cancels an active registration for the authenticated student.
   * POST /api/v1/events/:eventId/cancel
   */
  async cancel(req, res, next) {
    try {
      const { eventId } = req.params;
      const cancelled = await registrationService.cancelRegistration(req.user, eventId);

      return res.status(200).json({
        success: true,
        message: 'Registration successfully cancelled',
        data: cancelled
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'CANCELLATION_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves all registrations for the authenticated student ("My Events").
   * GET /api/v1/registrations/my-registrations
   */
  async getMyRegistrations(req, res, next) {
    try {
      const registrations = await registrationService.getMyRegistrations(req.user);

      return res.status(200).json({
        success: true,
        message: 'Registrations retrieved successfully',
        data: registrations
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'REGISTRATION_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves attendee roster for an event (Community Head & Admin only).
   * GET /api/v1/events/:eventId/roster
   */
  async getEventRoster(req, res, next) {
    try {
      const { eventId } = req.params;
      const roster = await registrationService.getEventRoster(req.user, eventId);

      return res.status(200).json({
        success: true,
        message: 'Event roster retrieved successfully',
        data: roster
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'ROSTER_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }
}

module.exports = new RegistrationController();
