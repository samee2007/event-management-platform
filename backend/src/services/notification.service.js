const prisma = require('../config/prisma');

/**
 * Service managing in-app student and organizer notifications.
 */
class NotificationService {
  /**
   * Retrieves all notifications for the authenticated user, ordered by creation date descending.
   *
   * @param {string} userId - Authenticated user UUID
   * @returns {Promise<Array<object>>} List of notifications
   */
  async getUserNotifications(userId) {
    return prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            status: true
          }
        }
      }
    });
  }

  /**
   * Marks a single notification as read by its recipient.
   *
   * @param {string} userId - Authenticated user UUID (for ownership check)
   * @param {string} notificationId - UUID of the target notification
   * @returns {Promise<object>} Updated notification record
   */
  async markAsRead(userId, notificationId) {
    const notification = await prisma.notification.findUnique({
      where: { id: notificationId }
    });

    if (!notification) {
      const error = new Error('Notification not found');
      error.code = 'NOTIFICATION_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (notification.userId !== userId) {
      const error = new Error('Access denied: You do not own this notification');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    if (notification.isRead) {
      return notification;
    }

    return prisma.notification.update({
      where: { id: notificationId },
      data: {
        isRead: true,
        readAt: new Date()
      }
    });
  }

  /**
   * Marks all unread notifications for a user as read.
   *
   * @param {string} userId - Authenticated user UUID
   * @returns {Promise<object>} Count of updated notifications
   */
  async markAllAsRead(userId) {
    const now = new Date();
    const result = await prisma.notification.updateMany({
      where: {
        userId,
        isRead: false
      },
      data: {
        isRead: true,
        readAt: now
      }
    });

    return { updatedCount: result.count };
  }

  /**
   * Creates EVENT_CHANGE in-app notifications for active registered students
   * when an edited PUBLISHED event is re-approved by Admin.
   *
   * @param {string} eventId - UUID of the approved event
   * @param {string} eventTitle - Title of the approved event
   * @param {object} [tx] - Optional Prisma transaction client
   * @returns {Promise<Array<object>>} Created notification objects or empty array
   */
  async createEventChangeNotifications(eventId, eventTitle, tx = prisma) {
    // Identify eligible active students registered for this event before approval
    const eligibleRegistrations = await tx.eventRegistration.findMany({
      where: {
        eventId,
        status: 'REGISTERED',
        user: {
          isActive: true
        }
      },
      select: {
        userId: true
      }
    });

    if (!eligibleRegistrations || eligibleRegistrations.length === 0) {
      return [];
    }

    // Deduplicate user IDs to ensure exactly one notification per student
    const uniqueUserIds = [...new Set(eligibleRegistrations.map((r) => r.userId))];

    const notificationRecords = uniqueUserIds.map((userId) => ({
      userId,
      eventId,
      type: 'EVENT_CHANGE',
      title: `Event Update: ${eventTitle}`,
      message: `${eventTitle} has been updated and approved by the administrator.`,
      isRead: false
    }));

    await tx.notification.createMany({
      data: notificationRecords
    });

    return notificationRecords;
  }

  /**
   * Creates an in-app notification for a student invited to a team.
   *
   * @param {string} inviteeUserId - User ID of the invitee
   * @param {string} teamName - Name of the team
   * @param {string} eventTitle - Title of the event
   * @param {string} inviterName - Name of the user sending the invite
   * @param {string} eventId - UUID of the event
   * @param {object} [tx] - Optional Prisma client or transaction
   */
  async createTeamInvitationNotification(inviteeUserId, teamName, eventTitle, inviterName, eventId, tx = prisma) {
    return tx.notification.create({
      data: {
        userId: inviteeUserId,
        eventId,
        type: 'ANNOUNCEMENT',
        title: 'Team Invitation',
        message: `You have been invited by ${inviterName} to join team "${teamName}" for event "${eventTitle}".`,
        isRead: false
      }
    });
  }

  /**
   * Creates a single team-related notification for a user.
   *
   * @param {string} userId - Target user UUID
   * @param {string} title - Notification title
   * @param {string} message - Notification message body
   * @param {string} eventId - Related event UUID
   * @param {object} [tx] - Optional Prisma client or transaction
   */
  async createTeamNotification(userId, title, message, eventId, tx = prisma) {
    return tx.notification.create({
      data: {
        userId,
        eventId,
        type: 'ANNOUNCEMENT',
        title,
        message,
        isRead: false
      }
    });
  }

  /**
   * Creates team-related notifications for multiple users.
   *
   * @param {Array<string>} userIds - Target user UUIDs
   * @param {string} title - Notification title
   * @param {string} message - Notification message body
   * @param {string} eventId - Related event UUID
   * @param {object} [tx] - Optional Prisma client or transaction
   */
  async createTeamManyNotifications(userIds, title, message, eventId, tx = prisma) {
    if (!userIds || userIds.length === 0) return [];
    const uniqueUserIds = [...new Set(userIds)];
    const records = uniqueUserIds.map((userId) => ({
      userId,
      eventId,
      type: 'ANNOUNCEMENT',
      title,
      message,
      isRead: false
    }));

    await tx.notification.createMany({
      data: records
    });
    return records;
  }
}

module.exports = new NotificationService();
