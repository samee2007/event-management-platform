const feedbackService = require('../services/feedback.service');

/**
 * Controller handling HTTP requests for Post-Event Student Feedback and Aggregations.
 */
class FeedbackController {
  /**
   * Submits multi-attribute feedback for an event.
   * POST /api/v1/events/:eventId/feedback
   */
  async submitFeedback(req, res, next) {
    try {
      const { eventId } = req.params;
      const feedback = await feedbackService.submitFeedback(req.user, eventId, req.body);

      return res.status(201).json({
        success: true,
        message: 'Feedback submitted successfully',
        data: feedback
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'FEEDBACK_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves all feedback submitted by the authenticated student.
   * GET /api/v1/feedback/my-feedback
   */
  async getMyFeedback(req, res, next) {
    try {
      const feedbacks = await feedbackService.getMyFeedback(req.user);

      return res.status(200).json({
        success: true,
        message: 'Personal feedback retrieved successfully',
        data: feedbacks
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'FEEDBACK_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves the authenticated student's feedback for a specific event.
   * GET /api/v1/events/:eventId/feedback/my
   */
  async getMyEventFeedback(req, res, next) {
    try {
      const { eventId } = req.params;
      const feedback = await feedbackService.getMyEventFeedback(req.user, eventId);

      return res.status(200).json({
        success: true,
        message: 'Event feedback retrieved successfully',
        data: feedback
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'FEEDBACK_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Retrieves aggregate feedback statistics and anonymous comments for an event.
   * GET /api/v1/events/:eventId/feedback/summary
   * GET /api/v1/events/:eventId/feedback
   */
  async getEventFeedbackSummary(req, res, next) {
    try {
      const { eventId } = req.params;
      const summary = await feedbackService.getEventFeedbackSummary(req.user, eventId);

      return res.status(200).json({
        success: true,
        message: 'Event feedback summary retrieved successfully',
        data: summary
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'FEEDBACK_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }
}

module.exports = new FeedbackController();
