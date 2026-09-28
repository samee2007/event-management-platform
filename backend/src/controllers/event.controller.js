const eventService = require('../services/event.service');

/**
 * Controller handling Event HTTP endpoints.
 */
class EventController {
  /**
   * Creates an event draft. Scoped to the Community Head's assigned community.
   * POST /api/v1/events
   */
  async createEvent(req, res, next) {
    try {
      const event = await eventService.createEvent(req.user, req.body);

      return res.status(201).json({
        success: true,
        message: 'Event created successfully in DRAFT status',
        data: event
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'EVENT_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Updates an existing event in DRAFT status.
   * PATCH /api/v1/events/:eventId
   * PUT /api/v1/events/:eventId
   */
  async updateEvent(req, res, next) {
    try {
      const { eventId } = req.params;
      const event = await eventService.updateEvent(req.user, eventId, req.body);

      return res.status(200).json({
        success: true,
        message: 'Event updated successfully',
        data: event
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'EVENT_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves all events for the Community Head's assigned community.
   * GET /api/v1/events/my-community
   */
  async getMyCommunityEvents(req, res, next) {
    try {
      const events = await eventService.getMyCommunityEvents(req.user.id);

      return res.status(200).json({
        success: true,
        data: events
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'EVENT_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Submits a DRAFT event for administrative approval (DRAFT -> PENDING_APPROVAL).
   * POST /api/v1/events/:eventId/submit
   */
  async submitEvent(req, res, next) {
    try {
      const { eventId } = req.params;
      const event = await eventService.submitEventForApproval(req.user, eventId);

      return res.status(200).json({
        success: true,
        message: 'Event submitted for administrative approval successfully',
        data: event
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'SUBMIT_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves events awaiting administrative approval. Admin only.
   * GET /api/v1/events/pending-approval
   */
  async getPendingEvents(req, res, next) {
    try {
      const events = await eventService.getPendingEvents();

      return res.status(200).json({
        success: true,
        data: events
      });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * Approves an event for publication (PENDING_APPROVAL -> PUBLISHED). Admin only.
   * POST /api/v1/events/:eventId/approve
   */
  async approveEvent(req, res, next) {
    try {
      const { eventId } = req.params;
      const event = await eventService.approveEvent(req.user.id, eventId);

      return res.status(200).json({
        success: true,
        message: 'Event approved and published successfully',
        data: event
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'APPROVE_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Rejects an event back to DRAFT. Admin only.
   * POST /api/v1/events/:eventId/reject
   */
  async rejectEvent(req, res, next) {
    try {
      const { eventId } = req.params;
      const { reason } = req.body || {};
      const event = await eventService.rejectEvent(req.user.id, eventId, reason);

      return res.status(200).json({
        success: true,
        message: 'Event rejected and returned to draft status',
        data: event
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'REJECT_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Generic status update for contract compliance. Admin only.
   * PATCH /api/v1/events/:eventId/status
   */
  async updateStatus(req, res, next) {
    try {
      const { eventId } = req.params;
      const { status, reason } = req.body || {};

      if (status === 'PUBLISHED') {
        const event = await eventService.approveEvent(req.user.id, eventId);
        return res.status(200).json({
          success: true,
          message: 'Event approved and published',
          data: event
        });
      }

      if (status === 'DRAFT') {
        const event = await eventService.rejectEvent(req.user.id, eventId, reason);
        return res.status(200).json({
          success: true,
          message: 'Event returned to draft',
          data: event
        });
      }

      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_STATUS',
          message: `Unsupported status update '${status}'. Supported transitions are PUBLISHED or DRAFT.`
        }
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'STATUS_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Student and public discovery: Retrieves strictly PUBLISHED events.
   * GET /api/v1/events/published
   * GET /api/v1/events (when called by non-admin or public)
   */
  async getPublishedEvents(req, res, next) {
    try {
      const events = await eventService.getPublishedEvents(req.query);

      return res.status(200).json({
        success: true,
        data: events
      });
    } catch (err) {
      return next(err);
    }
  }

  /**
   * Retrieves single event details with visibility rules.
   * GET /api/v1/events/:eventId
   */
  async getEventById(req, res, next) {
    try {
      const { eventId } = req.params;
      const event = await eventService.getEventById(eventId, req.user || null);

      return res.status(200).json({
        success: true,
        data: event
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'EVENT_ERROR',
            message: err.message
          }
        });
      }
      return next(err);
    }
  }
}

module.exports = new EventController();
