const prisma = require('../config/prisma');
const communityService = require('./community.service');

// Process-level event mutex to serialize concurrent registration attempts
// on the same event within the application instance, complementing database row-level locking.
const eventLocks = new Map();

async function withEventLock(eventId, fn) {
  let prevLock = eventLocks.get(eventId) || Promise.resolve();
  let release;
  const currentLock = new Promise((resolve) => {
    release = resolve;
  });
  eventLocks.set(eventId, currentLock);

  try {
    await prevLock;
    return await fn();
  } finally {
    release();
    if (eventLocks.get(eventId) === currentLock) {
      eventLocks.delete(eventId);
    }
  }
}

/**
 * Service managing Event Registrations, Seat Capacity, Time-Conflict checks, and Rosters.
 */
class RegistrationService {
  /**
   * Registers an authenticated Student for a published event.
   *
   * @param {object} user - Authenticated user context (must be role STUDENT)
   * @param {string} eventId - UUID of the target event
   * @returns {Promise<object>} Created or reinstated EventRegistration record
   */
  async registerForEvent(user, eventId) {
    if (!user || user.role !== 'STUDENT') {
      const error = new Error('Access denied: Only students can register for events');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    if (!eventId) {
      const error = new Error('Event ID is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    // Execute through event lock to eliminate race conditions under concurrent registration attempts
    return withEventLock(eventId, async () => {
      // 1. Fetch target event with community metadata
      const event = await prisma.event.findUnique({
        where: { id: eventId },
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

      // 2. Event lifecycle state verification: Only PUBLISHED events accept registrations
      if (event.status !== 'PUBLISHED') {
        const error = new Error(`Cannot register for event: Event is not published (current status: '${event.status}')`);
        error.code = 'EVENT_NOT_AVAILABLE';
        error.status = 400;
        throw error;
      }

      // 3. Registration deadline verification
      const now = new Date();
      if (now > new Date(event.registrationDeadline)) {
        const error = new Error('Registration deadline has passed');
        error.code = 'REGISTRATION_CLOSED';
        error.status = 400;
        throw error;
      }

      // 4. Event conclusion verification: Cannot register for an event that has already concluded
      if (now >= new Date(event.endTime)) {
        const error = new Error('Cannot register for an event that has already concluded');
        error.code = 'REGISTRATION_CLOSED';
        error.status = 400;
        throw error;
      }

      // 5. Duplicate registration check: Check existing registration record for this user
      const existingRegistration = await prisma.eventRegistration.findUnique({
        where: {
          eventId_userId: {
            eventId,
            userId: user.id
          }
        }
      });

      if (existingRegistration && existingRegistration.status === 'REGISTERED') {
        const error = new Error('You are already registered for this event');
        error.code = 'ALREADY_REGISTERED';
        error.status = 409;
        throw error;
      }

      // 6. Time-Conflict Check: Check all ACTIVE/REGISTERED events for overlapping time ranges
      // Condition: existing.startTime < newEvent.endTime AND existing.endTime > newEvent.startTime
      const studentActiveRegistrations = await prisma.eventRegistration.findMany({
        where: {
          userId: user.id,
          status: 'REGISTERED'
        },
        include: {
          event: true
        }
      });

      const newStart = new Date(event.startTime);
      const newEnd = new Date(event.endTime);

      const conflictingRegistration = studentActiveRegistrations.find((reg) => {
        if (!reg.event || reg.eventId === eventId) return false;
        const existStart = new Date(reg.event.startTime);
        const existEnd = new Date(reg.event.endTime);
        return existStart < newEnd && existEnd > newStart;
      });

      if (conflictingRegistration) {
        const error = new Error('You are already registered for an event at an overlapping time');
        error.code = 'EVENT_TIME_CONFLICT';
        error.status = 409;
        error.details = [
          {
            conflictingEventId: conflictingRegistration.event.id,
            conflictingEventTitle: conflictingRegistration.event.title,
            startTime: conflictingRegistration.event.startTime,
            endTime: conflictingRegistration.event.endTime
          }
        ];
        throw error;
      }

      // 7. Atomic Capacity Check & Reservation Insertion via Transaction
      const executeTransaction = async (tx) => {
        // In PostgreSQL environments, acquire a row-level lock on the event row
        if (typeof tx.$queryRaw === 'function') {
          try {
            await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;
          } catch {
            // In unit/mock testing environments where raw SQL is not available, proceed safely
          }
        }

        // Count current active confirmed registrations
        const activeCount = await tx.eventRegistration.count({
          where: {
            eventId,
            status: 'REGISTERED'
          }
        });

        if (activeCount >= event.capacity) {
          const error = new Error('Event has reached maximum capacity');
          error.code = 'CAPACITY_REACHED';
          error.status = 409;
          throw error;
        }

        // If user had previously cancelled this registration, reinstate it (satisfying DB unique constraint)
        if (existingRegistration && existingRegistration.status === 'CANCELLED') {
          return tx.eventRegistration.update({
            where: { id: existingRegistration.id },
            data: {
              status: 'REGISTERED',
              registeredAt: new Date(),
              cancelledAt: null
            },
            include: {
              event: {
                select: {
                  id: true,
                  title: true,
                  startTime: true,
                  endTime: true,
                  venue: true,
                  capacity: true
                }
              }
            }
          });
        }

        // Otherwise insert new registration record
        return tx.eventRegistration.create({
          data: {
            eventId,
            userId: user.id,
            status: 'REGISTERED'
          },
          include: {
            event: {
              select: {
                id: true,
                title: true,
                startTime: true,
                endTime: true,
                venue: true,
                capacity: true
              }
            }
          }
        });
      };

      // Wrap in prisma.$transaction if available
      if (typeof prisma.$transaction === 'function') {
        return prisma.$transaction(executeTransaction);
      }
      return executeTransaction(prisma);
    });
  }

  /**
   * Cancels a student's active event registration to release seat capacity.
   *
   * @param {object} user - Authenticated user context (must be role STUDENT)
   * @param {string} eventId - UUID of the event
   * @returns {Promise<object>} Updated EventRegistration record in CANCELLED status
   */
  async cancelRegistration(user, eventId) {
    if (!user || user.role !== 'STUDENT') {
      const error = new Error('Access denied: Only students can cancel their registrations');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    const registration = await prisma.eventRegistration.findUnique({
      where: {
        eventId_userId: {
          eventId,
          userId: user.id
        }
      },
      include: { event: true }
    });

    if (!registration || registration.status !== 'REGISTERED') {
      const error = new Error('Active registration not found for this event');
      error.code = 'REGISTRATION_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // Business rule: Cannot cancel registration after event start time
    const now = new Date();
    if (registration.event && now >= new Date(registration.event.startTime)) {
      const error = new Error('Cannot cancel registration: Event has already started');
      error.code = 'CANCELLATION_NOT_PERMITTED';
      error.status = 400;
      throw error;
    }

    const updated = await prisma.eventRegistration.update({
      where: { id: registration.id },
      data: {
        status: 'CANCELLED',
        cancelledAt: now
      },
      include: {
        event: {
          select: {
            id: true,
            title: true
          }
        }
      }
    });

    return updated;
  }

  /**
   * Retrieves all event registrations for the logged-in student ("My Events").
   *
   * @param {object} user - Authenticated user context (must be role STUDENT)
   * @returns {Promise<Array<object>>} List of student's registrations
   */
  async getMyRegistrations(user) {
    if (!user || user.role !== 'STUDENT') {
      const error = new Error('Access denied: Only students have a personal registrations list');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    const registrations = await prisma.eventRegistration.findMany({
      where: { userId: user.id },
      orderBy: { registeredAt: 'desc' },
      include: {
        event: {
          include: {
            community: {
              select: {
                id: true,
                name: true
              }
            }
          }
        }
      }
    });

    // Query student's recorded attendance records to enrich registrations
    const attendances = await prisma.attendance.findMany({
      where: { userId: user.id }
    });
    const attMap = new Map();
    attendances.forEach((a) => attMap.set(a.eventId, a));

    return registrations.map((reg) => {
      const att = attMap.get(reg.eventId);
      return {
        ...reg,
        attendanceStatus: att ? att.status : 'NOT_MARKED',
        attendance: att ? {
          id: att.id,
          status: att.status,
          markedAt: att.markedAt
        } : null
      };
    });
  }

  /**
   * Retrieves the registered attendee roster for an event.
   * Access: COMMUNITY_HEAD (for own community events only) and ADMIN (platform-wide).
   *
   * @param {object} user - Authenticated user context
   * @param {string} eventId - UUID of the event
   * @returns {Promise<object>} Event metadata and attendee roster list
   */
  async getEventRoster(user, eventId) {
    if (!user || (user.role !== 'COMMUNITY_HEAD' && user.role !== 'ADMIN' && user.role !== 'ATTENDANCE_COORDINATOR')) {
      const error = new Error('Access denied: Only Community Heads, Admins, and Attendance Coordinators can view attendee rosters');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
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

    // RBAC Scoping: Community Head can only view rosters for their assigned community
    if (user.role === 'COMMUNITY_HEAD') {
      const assignedCommunity = await communityService.getCommunityForHead(user.id);
      if (!assignedCommunity || assignedCommunity.id !== event.communityId) {
        const error = new Error('Access denied: You cannot access rosters for events belonging to another community');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }
    }

    const registrations = await prisma.eventRegistration.findMany({
      where: { eventId },
      orderBy: { registeredAt: 'asc' },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true
          }
        }
      }
    });

    const attendances = await prisma.attendance.findMany({
      where: { eventId }
    });
    const attMap = new Map();
    attendances.forEach((a) => attMap.set(a.userId, a));

    const activeCount = registrations.filter((r) => r.status === 'REGISTERED').length;

    const enrichedRegistrations = registrations.map((reg) => {
      const att = attMap.get(reg.userId);
      return {
        ...reg,
        attendanceStatus: att ? att.status : 'NOT_MARKED',
        markedAt: att ? att.markedAt : null
      };
    });

    return {
      eventId: event.id,
      eventTitle: event.title,
      community: event.community,
      capacity: event.capacity,
      activeCount,
      availableSeats: Math.max(0, event.capacity - activeCount),
      registrations: enrichedRegistrations
    };
  }
}

module.exports = new RegistrationService();
