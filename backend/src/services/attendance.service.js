const prisma = require('../config/prisma');
const communityService = require('./community.service');

// Standard UUID format validator
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Service managing Manual Attendance Verification, Roster Tracking, and Student Status.
 */
class AttendanceService {
  /**
   * Helper to verify whether the authenticated user has attendance management rights for an event.
   * Rules:
   * 1. ADMIN: global access across all events.
   * 2. COMMUNITY_HEAD: access only for events belonging to their assigned community.
   * 3. STUDENT: access only if they have an active EventCoordinatorAssignment for this exact event.
   * 4. Others: rejected with 403 FORBIDDEN.
   *
   * @param {object} user - Authenticated user context
   * @param {object} event - Event record (with id and communityId)
   * @returns {Promise<boolean>} Resolves true if authorized, throws Error if unauthorized
   */
  async assertEventAttendanceAccess(user, event) {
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
        const error = new Error('Access denied: You cannot manage attendance for an event belonging to another community');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }
      return true;
    }

    if (user.role === 'STUDENT') {
      const assignment = await prisma.eventCoordinatorAssignment.findUnique({
        where: {
          eventId_userId: {
            eventId: event.id,
            userId: user.id
          }
        }
      });

      if (assignment && assignment.isActive) {
        return true;
      }

      const error = new Error('Access denied: You are not an authorized coordinator for this event');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    const error = new Error('Access denied: Unauthorized role for attendance management');
    error.code = 'FORBIDDEN';
    error.status = 403;
    throw error;
  }

  /**
   * Marks a registered student as PRESENT (or ABSENT) for an event.
   *
   * @param {object} user - Authenticated user context (ADMIN, COMMUNITY_HEAD, or event-assigned STUDENT)
   * @param {string} eventId - UUID of the target event
   * @param {string} studentId - UUID of the student user
   * @param {object} [options={}] - Optional parameters (e.g. status: 'PRESENT' | 'ABSENT')
   * @returns {Promise<object>} Verification result with attendance record
   */
  async verifyAttendance(user, eventId, studentId, options = {}) {
    // 1. Authentication Check
    if (!user) {
      const error = new Error('Authentication is required');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    // 2. Input Validation (UUID formatting)
    if (!eventId || typeof eventId !== 'string' || !UUID_REGEX.test(eventId.trim())) {
      const error = new Error('Valid event ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    if (!studentId || typeof studentId !== 'string' || !UUID_REGEX.test(studentId.trim())) {
      const error = new Error('Valid student ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const cleanEventId = eventId.trim();
    const cleanStudentId = studentId.trim();
    const desiredStatus = options.status === 'ABSENT' ? 'ABSENT' : 'PRESENT';

    // 3. Event Existence Verification
    const event = await prisma.event.findUnique({
      where: { id: cleanEventId },
      include: {
        community: {
          select: { id: true, name: true }
        }
      }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // 4. Server-side event-level authorization (Admin, Community Head, or Event Coordinator)
    await this.assertEventAttendanceAccess(user, event);

    // Event must be appropriate for attendance (PUBLISHED or COMPLETED)
    if (event.status === 'DRAFT' || event.status === 'PENDING_APPROVAL') {
      const error = new Error(`Cannot mark attendance: Event is in '${event.status}' status and has not been published`);
      error.code = 'EVENT_NOT_AVAILABLE';
      error.status = 400;
      throw error;
    }

    if (event.status === 'CANCELLED') {
      const error = new Error('Cannot mark attendance: Event has been cancelled');
      error.code = 'EVENT_CANCELLED';
      error.status = 400;
      throw error;
    }

    // 5. Student User Existence Check
    const student = await prisma.user.findUnique({
      where: { id: cleanStudentId }
    });

    if (!student) {
      const error = new Error('Student not found');
      error.code = 'STUDENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // 6. Registration Verification Check
    const registration = await prisma.eventRegistration.findUnique({
      where: {
        eventId_userId: {
          eventId: cleanEventId,
          userId: cleanStudentId
        }
      },
      include: {
        team: true
      }
    });

    if (!registration) {
      const error = new Error('Cannot mark attendance: Student is not registered for this event');
      error.code = 'STUDENT_NOT_REGISTERED';
      error.status = 400;
      throw error;
    }

    if (registration.status !== 'REGISTERED') {
      const error = new Error('Cannot mark attendance: Student registration is cancelled');
      error.code = 'REGISTRATION_CANCELLED';
      error.status = 400;
      throw error;
    }

    // Team confirmation verification: If registration is linked to a team, the team must be CONFIRMED
    if (registration.teamId) {
      const team = registration.team || (typeof prisma.team?.findUnique === 'function' ? await prisma.team.findUnique({ where: { id: registration.teamId } }) : null);

      if (!team || team.status !== 'CONFIRMED') {
        const error = new Error(
          `Cannot mark attendance: Student belongs to team '${team?.name || 'Unknown'}' with status '${team?.status || 'NOT_FOUND'}'. Attendance is only permitted for CONFIRMED teams.`
        );
        error.code = 'TEAM_NOT_CONFIRMED';
        error.status = 400;
        throw error;
      }
    }

    // 7. Idempotent Attendance Recording
    const existingAttendance = await prisma.attendance.findUnique({
      where: {
        eventId_userId: {
          eventId: cleanEventId,
          userId: cleanStudentId
        }
      },
      include: {
        student: {
          select: { id: true, name: true, email: true, role: true }
        },
        marker: {
          select: { id: true, name: true, role: true }
        }
      }
    });

    if (existingAttendance) {
      // If already recorded with the desired status, return safe idempotent response
      if (existingAttendance.status === desiredStatus) {
        return {
          attendance: existingAttendance,
          isAlreadyMarked: true,
          message: `Student is already marked ${desiredStatus}`
        };
      }

      // Update to new status (e.g. from ABSENT to PRESENT)
      const updated = await prisma.attendance.update({
        where: { id: existingAttendance.id },
        data: {
          status: desiredStatus,
          markedAt: new Date(),
          markedBy: user.id
        },
        include: {
          student: {
            select: { id: true, name: true, email: true, role: true }
          },
          marker: {
            select: { id: true, name: true, role: true }
          }
        }
      });

      return {
        attendance: updated,
        isAlreadyMarked: false,
        message: `Attendance updated to ${desiredStatus}`
      };
    }

    // Insert new attendance record
    try {
      const attendance = await prisma.attendance.create({
        data: {
          eventId: cleanEventId,
          userId: cleanStudentId,
          status: desiredStatus,
          markedAt: new Date(),
          markedBy: user.id
        },
        include: {
          student: {
            select: { id: true, name: true, email: true, role: true }
          },
          marker: {
            select: { id: true, name: true, role: true }
          }
        }
      });

      return {
        attendance,
        isAlreadyMarked: false,
        message: `Attendance marked ${desiredStatus} successfully`
      };
    } catch (err) {
      // Handle potential race-condition unique constraint violation (P2002)
      if (err.code === 'P2002') {
        const record = await prisma.attendance.findUnique({
          where: {
            eventId_userId: {
              eventId: cleanEventId,
              userId: cleanStudentId
            }
          },
          include: {
            student: { select: { id: true, name: true, email: true, role: true } },
            marker: { select: { id: true, name: true, role: true } }
          }
        });
        return {
          attendance: record,
          isAlreadyMarked: true,
          message: `Student is already marked ${record ? record.status : desiredStatus}`
        };
      }
      throw err;
    }
  }

  /**
   * Retrieves full attendance information and attendee roster check-in status for an event.
   *
   * @param {object} user - Authenticated user context (ADMIN, COMMUNITY_HEAD, or ATTENDANCE_COORDINATOR)
   * @param {string} eventId - UUID of the target event
   * @returns {Promise<object>} Event metadata, counts, attendance records, and enriched roster
   */
  async getEventAttendance(user, eventId) {
    if (!user) {
      const error = new Error('Authentication is required');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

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
        community: {
          select: { id: true, name: true }
        }
      }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // Server-side event-level authorization (Admin, Community Head, or Event Coordinator)
    await this.assertEventAttendanceAccess(user, event);

    // Query confirmed active registrations
    const registrations = await prisma.eventRegistration.findMany({
      where: {
        eventId: cleanEventId,
        status: 'REGISTERED'
      },
      orderBy: { registeredAt: 'asc' },
      include: {
        user: {
          select: { id: true, name: true, email: true, role: true }
        }
      }
    });

    // Query recorded attendance records
    const attendances = await prisma.attendance.findMany({
      where: { eventId: cleanEventId },
      orderBy: { markedAt: 'asc' },
      include: {
        student: {
          select: { id: true, name: true, email: true, role: true }
        },
        marker: {
          select: { id: true, name: true, role: true }
        }
      }
    });

    const attendanceMap = new Map();
    attendances.forEach((att) => {
      attendanceMap.set(att.userId, att);
    });

    // Build enriched roster combining registration details with real-time attendance status
    const roster = registrations.map((reg) => {
      const att = attendanceMap.get(reg.userId);
      return {
        registrationId: reg.id,
        registeredAt: reg.registeredAt,
        student: reg.user,
        attendanceStatus: att ? att.status : 'NOT_MARKED',
        markedAt: att ? att.markedAt : null,
        markedBy: att ? att.marker : null,
        attendanceId: att ? att.id : null
      };
    });

    const presentCount = attendances.filter((a) => a.status === 'PRESENT').length;

    return {
      eventId: event.id,
      eventTitle: event.title,
      community: event.community,
      capacity: event.capacity,
      totalRegistrations: registrations.length,
      presentCount,
      attendances,
      roster
    };
  }

  /**
   * Retrieves the authenticated student's attendance verification status for a specific event.
   *
   * @param {object} user - Authenticated user context (role STUDENT)
   * @param {string} eventId - UUID of the target event
   * @returns {Promise<object>} Student's personal attendance verification status
   */
  async getMyAttendanceStatus(user, eventId) {
    if (!user) {
      const error = new Error('Authentication is required to check attendance status');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    if (!eventId || typeof eventId !== 'string' || !UUID_REGEX.test(eventId.trim())) {
      const error = new Error('Valid event ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const cleanEventId = eventId.trim();

    const event = await prisma.event.findUnique({
      where: { id: cleanEventId },
      select: { id: true, title: true, status: true, startTime: true, endTime: true }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // Check student's registration
    const registration = await prisma.eventRegistration.findUnique({
      where: {
        eventId_userId: {
          eventId: cleanEventId,
          userId: user.id
        }
      }
    });

    // Check student's attendance record
    const attendance = await prisma.attendance.findUnique({
      where: {
        eventId_userId: {
          eventId: cleanEventId,
          userId: user.id
        }
      },
      include: {
        marker: {
          select: { id: true, name: true, role: true }
        }
      }
    });

    const isRegistered = Boolean(registration && registration.status === 'REGISTERED');

    return {
      eventId: event.id,
      eventTitle: event.title,
      userId: user.id,
      isRegistered,
      registrationStatus: registration ? registration.status : 'NOT_REGISTERED',
      attendanceStatus: attendance ? attendance.status : 'NOT_MARKED',
      markedAt: attendance ? attendance.markedAt : null,
      markedBy: attendance ? attendance.marker?.name : null
    };
  }
}

module.exports = new AttendanceService();
