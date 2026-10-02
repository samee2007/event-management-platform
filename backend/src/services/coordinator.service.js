const prisma = require('../config/prisma');
const communityService = require('./community.service');

// Standard UUID format validator
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Service managing Event Coordinator assignments and scoping.
 */
class CoordinatorService {
  /**
   * Helper to verify if the requesting caller has authority to manage coordinators for an event.
   * - ADMIN: Global authority across all events.
   * - COMMUNITY_HEAD: Authority restricted to events belonging to their assigned community.
   * - STUDENT / Others: Strictly forbidden.
   *
   * @param {object} user - Authenticated user context
   * @param {object} event - Event record (with communityId)
   */
  async assertCoordinatorManagementAccess(user, event) {
    if (!user || !user.isActive) {
      const error = new Error('Authentication is required');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    if (user.role === 'ADMIN') {
      return true;
    }

    if (user.role === 'COMMUNITY_HEAD') {
      const assignedCommunity = await communityService.getCommunityForHead(user.id);
      if (!assignedCommunity || assignedCommunity.id !== event.communityId) {
        const error = new Error('Access denied: You can only manage coordinators for events belonging to your assigned community');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }
      return true;
    }

    const error = new Error('Access denied: Only Admins and Community Heads can manage event coordinators');
    error.code = 'FORBIDDEN';
    error.status = 403;
    throw error;
  }

  /**
   * Assigns a STUDENT user as an Event Coordinator for an event.
   *
   * Validation Rules:
   * 1. Event must exist.
   * 2. Requesting user must have authority (ADMIN or COMMUNITY_HEAD of event's community).
   * 3. Target coordinator user must exist and be active.
   * 4. Target user role must be STUDENT.
   * 5. If already active, returns existing assignment idempotently.
   * 6. If previously revoked (isActive === false), reactivates assignment.
   *
   * @param {object} requestingUser - Authenticated user making the request
   * @param {string} eventId - UUID of the target event
   * @param {string} targetUserId - UUID of the student to assign as coordinator
   * @returns {Promise<object>} Created or reactivated coordinator assignment
   */
  async assignCoordinator(requestingUser, eventId, targetUserId) {
    // 1. Validate UUID formatting
    if (!eventId || typeof eventId !== 'string' || !UUID_REGEX.test(eventId.trim())) {
      const error = new Error('Valid event ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    if (!targetUserId || typeof targetUserId !== 'string' || !UUID_REGEX.test(targetUserId.trim())) {
      const error = new Error('Valid target user ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const cleanEventId = eventId.trim();
    const cleanTargetUserId = targetUserId.trim();

    // 2. Fetch event
    const event = await prisma.event.findUnique({
      where: { id: cleanEventId },
      include: {
        community: { select: { id: true, name: true } }
      }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // 3. Verify requesting user management authority
    await this.assertCoordinatorManagementAccess(requestingUser, event);

    // 4. Fetch and validate target user
    const targetUser = await prisma.user.findUnique({
      where: { id: cleanTargetUserId }
    });

    if (!targetUser) {
      const error = new Error('Target user not found');
      error.code = 'USER_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (!targetUser.isActive) {
      const error = new Error('Cannot assign coordinator: Target user account is inactive');
      error.code = 'USER_INACTIVE';
      error.status = 400;
      throw error;
    }

    // Rule: Only active STUDENT users may be assigned as event coordinators
    if (targetUser.role !== 'STUDENT') {
      const error = new Error(`Cannot assign coordinator: Only users with role 'STUDENT' can be appointed as event coordinators. User has role '${targetUser.role}'.`);
      error.code = 'INVALID_COORDINATOR_ROLE';
      error.status = 400;
      throw error;
    }

    // 5. Check existing assignment
    const existing = await prisma.eventCoordinatorAssignment.findUnique({
      where: {
        eventId_userId: {
          eventId: cleanEventId,
          userId: cleanTargetUserId
        }
      },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
        assigner: { select: { id: true, name: true, role: true } }
      }
    });

    if (existing) {
      if (existing.isActive) {
        return {
          assignment: existing,
          isAlreadyAssigned: true,
          reactivated: false,
          message: 'Student is already an active coordinator for this event'
        };
      }

      // Reactivate revoked assignment
      const reactivated = await prisma.eventCoordinatorAssignment.update({
        where: { id: existing.id },
        data: {
          isActive: true,
          assignedBy: requestingUser.id,
          assignedAt: new Date()
        },
        include: {
          user: { select: { id: true, name: true, email: true, role: true } },
          assigner: { select: { id: true, name: true, role: true } }
        }
      });

      return {
        assignment: reactivated,
        isAlreadyAssigned: false,
        reactivated: true,
        message: 'Coordinator assignment reactivated successfully'
      };
    }

    // 6. Create new assignment
    const created = await prisma.eventCoordinatorAssignment.create({
      data: {
        eventId: cleanEventId,
        userId: cleanTargetUserId,
        assignedBy: requestingUser.id,
        isActive: true
      },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
        assigner: { select: { id: true, name: true, role: true } }
      }
    });

    return {
      assignment: created,
      isAlreadyAssigned: false,
      reactivated: false,
      message: 'Coordinator assigned successfully'
    };
  }

  /**
   * Retrieves all coordinators assigned to an event.
   * Allowed: ADMIN and COMMUNITY_HEAD (for own community).
   *
   * @param {object} requestingUser - Authenticated user context
   * @param {string} eventId - UUID of the target event
   * @returns {Promise<Array<object>>} List of coordinators for the event
   */
  async getEventCoordinators(requestingUser, eventId) {
    if (!eventId || typeof eventId !== 'string' || !UUID_REGEX.test(eventId.trim())) {
      const error = new Error('Valid event ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const cleanEventId = eventId.trim();

    const event = await prisma.event.findUnique({
      where: { id: cleanEventId },
      include: {
        community: { select: { id: true, name: true } }
      }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    await this.assertCoordinatorManagementAccess(requestingUser, event);

    const coordinators = await prisma.eventCoordinatorAssignment.findMany({
      where: { eventId: cleanEventId },
      orderBy: { assignedAt: 'asc' },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
        assigner: { select: { id: true, name: true, role: true } }
      }
    });

    return {
      eventId: event.id,
      eventTitle: event.title,
      community: event.community,
      coordinators
    };
  }

  /**
   * Deactivates/revokes a coordinator assignment for an event (soft deactivation).
   * Allowed: ADMIN and COMMUNITY_HEAD (for own community).
   *
   * @param {object} requestingUser - Authenticated user context
   * @param {string} eventId - UUID of the target event
   * @param {string} targetUserId - UUID of the coordinator to revoke
   * @returns {Promise<object>} Deactivated assignment record
   */
  async revokeCoordinator(requestingUser, eventId, targetUserId) {
    if (!eventId || typeof eventId !== 'string' || !UUID_REGEX.test(eventId.trim())) {
      const error = new Error('Valid event ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    if (!targetUserId || typeof targetUserId !== 'string' || !UUID_REGEX.test(targetUserId.trim())) {
      const error = new Error('Valid target user ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const cleanEventId = eventId.trim();
    const cleanTargetUserId = targetUserId.trim();

    const event = await prisma.event.findUnique({
      where: { id: cleanEventId },
      include: {
        community: { select: { id: true, name: true } }
      }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    await this.assertCoordinatorManagementAccess(requestingUser, event);

    const assignment = await prisma.eventCoordinatorAssignment.findUnique({
      where: {
        eventId_userId: {
          eventId: cleanEventId,
          userId: cleanTargetUserId
        }
      }
    });

    if (!assignment) {
      const error = new Error('Coordinator assignment not found for this event');
      error.code = 'COORDINATOR_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (!assignment.isActive) {
      return {
        assignment,
        message: 'Coordinator assignment is already inactive'
      };
    }

    const updated = await prisma.eventCoordinatorAssignment.update({
      where: { id: assignment.id },
      data: {
        isActive: false
      },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } }
      }
    });

    return {
      assignment: updated,
      message: 'Coordinator assignment revoked successfully'
    };
  }

  /**
   * Retrieves all events where the authenticated STUDENT has an active coordinator assignment.
   *
   * @param {object} user - Authenticated user context (must be STUDENT)
   * @returns {Promise<Array<object>>} List of assigned events
   */
  async getMyCoordinatedEvents(user) {
    if (!user || !user.isActive) {
      const error = new Error('Authentication is required');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    if (user.role !== 'STUDENT') {
      const error = new Error('Access denied: Only students can retrieve their personal coordinated events');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    const assignments = await prisma.eventCoordinatorAssignment.findMany({
      where: {
        userId: user.id,
        isActive: true
      },
      orderBy: { assignedAt: 'desc' },
      include: {
        event: {
          include: {
            community: { select: { id: true, name: true } }
          }
        }
      }
    });

    return assignments.map((a) => ({
      ...a.event,
      assignmentId: a.id,
      assignedAt: a.assignedAt
    }));
  }

  /**
   * Evaluates whether a user is an active coordinator for a specific event.
   *
   * @param {string} userId - UUID of user
   * @param {string} eventId - UUID of event
   * @returns {Promise<boolean>} True if active coordinator assignment exists
   */
  async isUserActiveCoordinator(userId, eventId) {
    if (!userId || !eventId) return false;

    const assignment = await prisma.eventCoordinatorAssignment.findUnique({
      where: {
        eventId_userId: {
          eventId,
          userId
        }
      },
      select: { isActive: true }
    });

    return Boolean(assignment && assignment.isActive);
  }
}

module.exports = new CoordinatorService();
