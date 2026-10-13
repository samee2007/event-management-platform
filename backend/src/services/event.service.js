const prisma = require('../config/prisma');
const communityService = require('./community.service');
const notificationService = require('./notification.service');
const { validateEventInput } = require('../utils/validation');

/**
 * Service managing Event creation, submission, approval workflow, and public discovery.
 */
class EventService {
  /**
   * Creates an event in DRAFT status.
   * Scoped to the authenticated Community Head's assigned community.
   *
   * @param {object} user - Authenticated user { id, role }
   * @param {object} eventData - Event fields
   * @returns {Promise<object>} Created event
   */
  async createEvent(user, eventData) {
    if (user.role !== 'COMMUNITY_HEAD' && user.role !== 'ADMIN') {
      const error = new Error('Only Community Heads and Admins can create events');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    // Input validation
    const validation = validateEventInput(eventData);
    if (!validation.isValid) {
      const error = new Error(validation.errors[0]?.message || 'Invalid event payload');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      error.details = validation.errors;
      throw error;
    }

    let targetCommunityId;

    if (user.role === 'COMMUNITY_HEAD') {
      // Resolve head's assigned community
      const assignedCommunity = await communityService.getCommunityForHead(user.id);

      // Prevent head from specifying or targeting another community
      if (eventData.communityId && eventData.communityId !== assignedCommunity.id) {
        const error = new Error('You cannot create events for a community other than your assigned community');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }

      targetCommunityId = assignedCommunity.id;
    } else {
      // ADMIN creating an event
      if (!eventData.communityId) {
        const error = new Error('Community ID is required when creating an event as Admin');
        error.code = 'MISSING_COMMUNITY_ID';
        error.status = 400;
        throw error;
      }

      const targetCommunity = await prisma.community.findUnique({
        where: { id: eventData.communityId }
      });

      if (!targetCommunity) {
        const error = new Error('Target community does not exist');
        error.code = 'COMMUNITY_NOT_FOUND';
        error.status = 404;
        throw error;
      }

      targetCommunityId = targetCommunity.id;
    }

    // Events always start as DRAFT
    const event = await prisma.event.create({
      data: {
        communityId: targetCommunityId,
        createdBy: user.id,
        title: eventData.title.trim(),
        description: eventData.description.trim(),
        category: eventData.category.trim(),
        venue: eventData.venue.trim(),
        startTime: new Date(eventData.startTime),
        endTime: new Date(eventData.endTime),
        capacity: Number(eventData.capacity),
        registrationDeadline: new Date(eventData.registrationDeadline),
        eligibility: eventData.eligibility ? eventData.eligibility.trim() : null,
        status: 'DRAFT',
        participationType: eventData.participationType || 'INDIVIDUAL',
        minTeamSize: eventData.minTeamSize !== undefined ? Number(eventData.minTeamSize) : (eventData.participationType === 'TEAM' ? 2 : 1),
        maxTeamSize: eventData.maxTeamSize !== undefined ? Number(eventData.maxTeamSize) : (eventData.participationType === 'TEAM' ? 2 : (eventData.participationType === 'BOTH' ? 2 : 1)),
        isCertificateEnabled: eventData.isCertificateEnabled !== undefined ? Boolean(eventData.isCertificateEnabled) : true
      },
      include: {
        community: {
          select: {
            id: true,
            name: true
          }
        }
      }
    });

    return event;
  }

  /**
   * Retrieves all events belonging to the Community Head's assigned community.
   *
   * @param {string} headUserId - Authenticated Community Head user ID
   * @returns {Promise<Array<object>>} List of community events across all lifecycle statuses
   */
  async getMyCommunityEvents(headUserId) {
    const assignedCommunity = await communityService.getCommunityForHead(headUserId);

    return prisma.event.findMany({
      where: {
        communityId: assignedCommunity.id
      },
      orderBy: {
        createdAt: 'desc'
      },
      include: {
        community: {
          select: {
            id: true,
            name: true
          }
        },
        creator: {
          select: {
            id: true,
            name: true,
            email: true
          }
        }
      }
    });
  }

  /**
   * Updates an existing event in DRAFT status.
   * Scoped to the authenticated Community Head's assigned community.
   *
   * @param {object} user - Authenticated user { id, role }
   * @param {string} eventId - Target event UUID
   * @param {object} updateData - Partial or full event fields to update
   * @returns {Promise<object>} Updated event
   */
  async updateEvent(user, eventId, updateData) {
    if (user.role !== 'COMMUNITY_HEAD' && user.role !== 'ADMIN') {
      const error = new Error('Only Community Heads and Admins can edit events');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      include: { community: true }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // Community Head resource scoping
    if (user.role === 'COMMUNITY_HEAD') {
      const assignedCommunity = await communityService.getCommunityForHead(user.id);
      if (event.communityId !== assignedCommunity.id) {
        const error = new Error('You cannot edit events for a community other than your assigned community');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }

      // Enforce status constraint: Community Head can edit DRAFT or PUBLISHED events
      if (event.status === 'PENDING_APPROVAL') {
        const error = new Error("Cannot edit event: Events in 'PENDING_APPROVAL' status cannot be edited while awaiting administrative review. If revisions are required, the event must first be returned to draft by an Administrator.");
        error.code = 'INVALID_STATUS_TRANSITION';
        error.status = 400;
        throw error;
      }

      if (event.status === 'COMPLETED') {
        const error = new Error("Cannot edit event: Concluded events with status 'COMPLETED' cannot be edited.");
        error.code = 'INVALID_STATUS_TRANSITION';
        error.status = 400;
        throw error;
      }

      if (event.status === 'CANCELLED') {
        const error = new Error("Cannot edit event: Cancelled events cannot be edited.");
        error.code = 'INVALID_STATUS_TRANSITION';
        error.status = 400;
        throw error;
      }

      if (event.status !== 'DRAFT' && event.status !== 'PUBLISHED') {
        const error = new Error(`Cannot edit event: Only events in 'DRAFT' or 'PUBLISHED' status can be edited (current status: '${event.status}')`);
        error.code = 'INVALID_STATUS_TRANSITION';
        error.status = 400;
        throw error;
      }
    }

    // Build merged final complete event values
    const mergedData = {
      title: updateData.title !== undefined ? updateData.title : event.title,
      description: updateData.description !== undefined ? updateData.description : event.description,
      category: updateData.category !== undefined ? updateData.category : event.category,
      venue: updateData.venue !== undefined ? updateData.venue : event.venue,
      startTime: updateData.startTime !== undefined ? updateData.startTime : event.startTime,
      endTime: updateData.endTime !== undefined ? updateData.endTime : event.endTime,
      capacity: updateData.capacity !== undefined ? updateData.capacity : event.capacity,
      registrationDeadline: updateData.registrationDeadline !== undefined ? updateData.registrationDeadline : event.registrationDeadline,
      eligibility: updateData.eligibility !== undefined ? updateData.eligibility : event.eligibility,
      participationType: updateData.participationType !== undefined ? updateData.participationType : event.participationType,
      minTeamSize: updateData.minTeamSize !== undefined ? Number(updateData.minTeamSize) : event.minTeamSize,
      maxTeamSize: updateData.maxTeamSize !== undefined ? Number(updateData.maxTeamSize) : event.maxTeamSize,
      isCertificateEnabled: updateData.isCertificateEnabled !== undefined ? updateData.isCertificateEnabled : event.isCertificateEnabled
    };

    // Validate the complete final event values
    const validation = validateEventInput(mergedData);
    if (!validation.isValid) {
      const error = new Error(validation.errors[0]?.message || 'Invalid event payload');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      error.details = validation.errors;
      throw error;
    }

    // Capacity safety check: new capacity cannot be lower than current active confirmed registrations count
    let activeRegisteredCount = 0;
    if (typeof prisma.eventRegistration?.count === 'function') {
      activeRegisteredCount = await prisma.eventRegistration.count({
        where: {
          eventId,
          status: 'REGISTERED'
        }
      });
    }

    if (Number(mergedData.capacity) < activeRegisteredCount) {
      const error = new Error(`Cannot reduce event capacity to ${mergedData.capacity}: Event already has ${activeRegisteredCount} active confirmed registration(s).`);
      error.code = 'CAPACITY_TOO_LOW';
      error.status = 400;
      throw error;
    }

    // Active teams safety check
    let activeTeams = [];
    if (typeof prisma.team?.findMany === 'function') {
      activeTeams = await prisma.team.findMany({
        where: {
          eventId,
          status: { not: 'CANCELLED' }
        },
        include: {
          members: {
            where: { status: 'ACCEPTED' }
          }
        }
      });
    }

    if (activeTeams.length > 0) {
      // 1. Cannot change participationType to INDIVIDUAL while active teams exist
      if (mergedData.participationType === 'INDIVIDUAL') {
        const error = new Error(
          `Cannot change participation type to INDIVIDUAL: Event currently has ${activeTeams.length} active team(s). Active teams must be disbanded before switching to individual-only participation.`
        );
        error.code = 'ACTIVE_TEAMS_EXIST';
        error.status = 400;
        throw error;
      }

      const newMin = Number(mergedData.minTeamSize);
      const newMax = Number(mergedData.maxTeamSize);

      // 2. Cannot reduce maxTeamSize below any active team's accepted members count
      for (const team of activeTeams) {
        const acceptedCount = team.members ? team.members.filter((m) => m.status === 'ACCEPTED').length : 0;
        if (acceptedCount > newMax) {
          const error = new Error(
            `Cannot reduce maximum team size to ${newMax}: Active team '${team.name}' already has ${acceptedCount} accepted member(s).`
          );
          error.code = 'TEAM_SIZE_BOUNDARY_VIOLATION';
          error.status = 400;
          throw error;
        }
      }

      // 3. Cannot increase minTeamSize above an already-CONFIRMED team's accepted count (unless granted exception)
      for (const team of activeTeams) {
        const acceptedCount = team.members ? team.members.filter((m) => m.status === 'ACCEPTED').length : 0;
        if (team.status === 'CONFIRMED' && !team.isExceptionGranted && acceptedCount < newMin) {
          const error = new Error(
            `Cannot increase minimum team size to ${newMin}: Confirmed team '${team.name}' currently has ${acceptedCount} accepted member(s).`
          );
          error.code = 'TEAM_SIZE_BOUNDARY_VIOLATION';
          error.status = 400;
          throw error;
        }
      }
    }

    // Determine target status: editing a PUBLISHED event transitions it to PENDING_APPROVAL
    const targetStatus = (user.role === 'COMMUNITY_HEAD' && event.status === 'PUBLISHED')
      ? 'PENDING_APPROVAL'
      : event.status;

    // Update in-place without duplicating
    const updated = await prisma.event.update({
      where: { id: eventId },
      data: {
        title: mergedData.title.trim(),
        description: mergedData.description.trim(),
        category: mergedData.category.trim(),
        venue: mergedData.venue.trim(),
        startTime: new Date(mergedData.startTime),
        endTime: new Date(mergedData.endTime),
        capacity: Number(mergedData.capacity),
        registrationDeadline: new Date(mergedData.registrationDeadline),
        eligibility: mergedData.eligibility ? mergedData.eligibility.trim() : null,
        participationType: mergedData.participationType,
        minTeamSize: Number(mergedData.minTeamSize),
        maxTeamSize: Number(mergedData.maxTeamSize),
        isCertificateEnabled: Boolean(mergedData.isCertificateEnabled),
        status: targetStatus
      },
      include: {
        community: {
          select: { id: true, name: true }
        }
      }
    });

    return updated;
  }

  /**
   * Submits a DRAFT event for administrative approval (DRAFT -> PENDING_APPROVAL).
   *
   * @param {object} user - Authenticated user { id, role }
   * @param {string} eventId - UUID of the target event
   * @returns {Promise<object>} Updated event in PENDING_APPROVAL status
   */
  async submitEventForApproval(user, eventId) {
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      include: { community: true }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // Verify ownership scoping for Community Head
    if (user.role === 'COMMUNITY_HEAD') {
      const assignedCommunity = await communityService.getCommunityForHead(user.id);
      if (event.communityId !== assignedCommunity.id) {
        const error = new Error('You do not have permission to manage events for this community');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }
    }

    // Strict state transition validation: only DRAFT -> PENDING_APPROVAL
    if (event.status !== 'DRAFT') {
      const error = new Error(`Cannot submit event: Only events in 'DRAFT' status can be submitted for approval (current status: '${event.status}')`);
      error.code = 'INVALID_STATUS_TRANSITION';
      error.status = 400;
      throw error;
    }

    // Validate that event dates have not lapsed into the past
    const now = new Date();
    const nowBuffer = new Date(now.getTime() - 60 * 1000);
    const eventStart = new Date(event.startTime);
    const eventDeadline = new Date(event.registrationDeadline);

    if (eventStart < nowBuffer || eventDeadline < nowBuffer) {
      const error = new Error('Cannot submit event: Event start time or registration deadline has already passed. Please update the event dates before submitting.');
      error.code = 'INVALID_EVENT_DATES';
      error.status = 400;
      throw error;
    }

    const updated = await prisma.event.update({
      where: { id: eventId },
      data: { status: 'PENDING_APPROVAL' },
      include: {
        community: {
          select: { id: true, name: true }
        }
      }
    });

    return updated;
  }

  /**
   * Retrieves all events awaiting Admin review and approval (Admin only).
   *
   * @returns {Promise<Array<object>>} List of pending events with creator and community metadata
   */
  async getPendingEvents() {
    return prisma.event.findMany({
      where: { status: 'PENDING_APPROVAL' },
      orderBy: { createdAt: 'asc' },
      include: {
        community: {
          select: {
            id: true,
            name: true,
            description: true
          }
        },
        creator: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true
          }
        }
      }
    });
  }

  /**
   * Approves an event for publication (PENDING_APPROVAL -> PUBLISHED). Admin only.
   *
   * @param {string} adminUserId - Authenticated Admin user ID
   * @param {string} eventId - UUID of the target event
   * @returns {Promise<object>} Updated event in PUBLISHED status
   */
  async approveEvent(adminUserId, eventId) {
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      include: { community: true }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // Strict state transition validation: only PENDING_APPROVAL -> PUBLISHED
    if (event.status !== 'PENDING_APPROVAL') {
      const error = new Error(`Cannot approve event: Only events in 'PENDING_APPROVAL' status can be approved (current status: '${event.status}')`);
      error.code = 'INVALID_STATUS_TRANSITION';
      error.status = 400;
      throw error;
    }

    // Atomic transaction: update event to PUBLISHED and dispatch EVENT_CHANGE notifications
    // for previously registered active students if this is an edited event re-approval
    return prisma.$transaction(async (tx) => {
      const updated = await tx.event.update({
        where: { id: eventId },
        data: { status: 'PUBLISHED' },
        include: {
          community: {
            select: { id: true, name: true }
          }
        }
      });

      await notificationService.createEventChangeNotifications(eventId, updated.title, tx);

      return updated;
    });
  }

  /**
   * Rejects an event back to DRAFT or CANCELLED with optional note (Admin only).
   *
   * @param {string} adminUserId - Authenticated Admin user ID
   * @param {string} eventId - UUID of the target event
   * @param {string} [reason] - Rejection rationale
   * @returns {Promise<object>} Updated event in DRAFT status
   */
  async rejectEvent(adminUserId, eventId, reason) {
    const event = await prisma.event.findUnique({
      where: { id: eventId }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (event.status !== 'PENDING_APPROVAL') {
      const error = new Error(`Cannot reject event: Only events in 'PENDING_APPROVAL' status can be returned to draft (current status: '${event.status}')`);
      error.code = 'INVALID_STATUS_TRANSITION';
      error.status = 400;
      throw error;
    }

    const updated = await prisma.event.update({
      where: { id: eventId },
      data: { status: 'DRAFT' },
      include: {
        community: {
          select: { id: true, name: true }
        }
      }
    });

    return updated;
  }

  /**
   * Student and public discovery: Retrieves ONLY events with status PUBLISHED.
   * Drafts and pending approval events are strictly excluded.
   *
   * @param {object} [filters={}] - Optional filters (category, communityId)
   * @returns {Promise<Array<object>>} List of published events
   */
  async getPublishedEvents(filters = {}) {
    const where = {
      status: 'PUBLISHED'
    };

    if (filters.category) {
      where.category = filters.category;
    }

    if (filters.communityId) {
      where.communityId = filters.communityId;
    }

    const events = await prisma.event.findMany({
      where,
      orderBy: { startTime: 'asc' },
      include: {
        community: {
          select: {
            id: true,
            name: true,
            description: true,
            themeConfig: true
          }
        },
        registrations: {
          where: { status: 'REGISTERED' },
          select: { id: true }
        }
      }
    });

    return events.map((evt) => {
      const count = Array.isArray(evt.registrations) ? evt.registrations.length : 0;
      const { registrations, ...rest } = evt;
      return {
        ...rest,
        registeredCount: count,
        availableSeats: Math.max(0, evt.capacity - count)
      };
    });
  }

  /**
   * Retrieves single event details with visibility and scoping checks.
   *
   * @param {string} eventId - Event UUID
   * @param {object|null} user - Authenticated user or null for public/anonymous
   * @returns {Promise<object>} Event record
   */
  async getEventById(eventId, user = null) {
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      include: {
        community: {
          select: {
            id: true,
            name: true,
            description: true,
            themeConfig: true
          }
        },
        creator: {
          select: {
            id: true,
            name: true,
            email: true
          }
        }
      }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // Determine active registered count if available
    let registeredCount = 0;
    const isUuid = typeof eventId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId);
    if (isUuid && typeof prisma.eventRegistration?.count === 'function') {
      try {
        registeredCount = await prisma.eventRegistration.count({
          where: { eventId, status: 'REGISTERED' }
        });
      } catch {
        registeredCount = 0;
      }
    }

    const enrichedEvent = {
      ...event,
      registeredCount,
      availableSeats: Math.max(0, event.capacity - registeredCount)
    };

    // If published, publicly visible
    if (event.status === 'PUBLISHED') {
      return enrichedEvent;
    }

    // If unapproved (DRAFT or PENDING_APPROVAL), restrict visibility
    if (!user) {
      const error = new Error('Access denied: Event is not published');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    if (user.role === 'ADMIN') {
      return enrichedEvent;
    }

    if (user.role === 'COMMUNITY_HEAD') {
      const assignedCommunity = await communityService.getCommunityForHead(user.id);
      if (assignedCommunity && assignedCommunity.id === event.communityId) {
        return enrichedEvent;
      }
    }

    const error = new Error('Access denied: You do not have permission to view this unapproved event');
    error.code = 'FORBIDDEN';
    error.status = 403;
    throw error;
  }
}

module.exports = new EventService();
