const notificationService = require('../services/notification.service');

/**
 * Controller handling HTTP requests for In-App Notifications.
 */
class NotificationController {
  /**
   * Retrieves all notifications for the authenticated user.
   * GET /api/v1/notifications
   */
  async getUserNotifications(req, res, next) {
    try {
      const notifications = await notificationService.getUserNotifications(req.user.id);

      return res.status(200).json({
        success: true,
        message: 'Notifications retrieved successfully',
        data: notifications
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'NOTIFICATION_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Marks a single notification as read.
   * PATCH /api/v1/notifications/:id/read
   */
  async markAsRead(req, res, next) {
    try {
      const { id } = req.params;
      const updated = await notificationService.markAsRead(req.user.id, id);

      return res.status(200).json({
        success: true,
        message: 'Notification marked as read',
        data: updated
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'NOTIFICATION_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }

  /**
   * Marks all unread notifications for the authenticated user as read.
   * PATCH /api/v1/notifications/read-all
   */
  async markAllAsRead(req, res, next) {
    try {
      const result = await notificationService.markAllAsRead(req.user.id);

      return res.status(200).json({
        success: true,
        message: 'All notifications marked as read',
        data: result
      });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({
          success: false,
          error: {
            code: err.code || 'NOTIFICATION_ERROR',
            message: err.message,
            ...(err.details ? { details: err.details } : {})
          }
        });
      }
      return next(err);
    }
  }
}

module.exports = new NotificationController();
