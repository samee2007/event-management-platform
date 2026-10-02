const prisma = require('../config/prisma');
const communityService = require('./community.service');
const { validateFeedbackInput } = require('../utils/validation');

// Standard UUID format validator
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Service managing Multi-Attribute Post-Event Student Feedback and Aggregations.
 */
class FeedbackService {
  /**
   * Submits multi-attribute feedback for a concluded event.
   *
   * Eligibility Criteria:
   * 1. Caller must be an authenticated STUDENT.
   * 2. Student must have an active registration (status === 'REGISTERED').
   * 3. Student attendance must be verified as PRESENT.
   * 4. Event must be completed (status === 'COMPLETED' or conclusion timestamp passed).
   * 5. Student must not have already submitted feedback for this event (composite unique constraint).
   *
   * @param {object} user - Authenticated user context (STUDENT)
   * @param {string} eventId - UUID of the target event
   * @param {object} payload - Feedback data (ratings 1-5 and optional comments)
   * @returns {Promise<object>} Created feedback record
   */
  async submitFeedback(user, eventId, payload = {}) {
    // 1. Role-based Access Control Check
    if (!user) {
      const error = new Error('Authentication is required to submit feedback');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    if (user.role !== 'STUDENT') {
      const error = new Error('Access denied: Only students can submit event feedback');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    // 2. Input Validation (UUID formatting)
    if (!eventId || typeof eventId !== 'string' || !UUID_REGEX.test(eventId.trim())) {
      const error = new Error('Valid event ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const cleanEventId = eventId.trim();

    // 3. Payload Validation
    const validation = validateFeedbackInput(payload);
    if (!validation.isValid) {
      const error = new Error(validation.errors[0]?.message || 'Invalid feedback payload');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      error.details = validation.errors;
      throw error;
    }

    // 4. Event Existence & Concluded Lifecycle Verification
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

    if (event.status === 'DRAFT' || event.status === 'PENDING_APPROVAL') {
      const error = new Error(`Cannot submit feedback: Event is in '${event.status}' status and has not been published or concluded`);
      error.code = 'EVENT_NOT_AVAILABLE';
      error.status = 400;
      throw error;
    }

    if (event.status === 'CANCELLED') {
      const error = new Error('Cannot submit feedback: Event has been cancelled');
      error.code = 'EVENT_CANCELLED';
      error.status = 400;
      throw error;
    }

    // Completed state verification: event must be status COMPLETED or endTime has concluded
    const now = new Date();
    const isConcluded = event.status === 'COMPLETED' || (event.endTime && now >= new Date(event.endTime));
    if (!isConcluded) {
      const error = new Error('Cannot submit feedback: Event has not concluded yet. Feedback forms open after the event has completed or ended.');
      error.code = 'EVENT_NOT_COMPLETED';
      error.status = 400;
      throw error;
    }

    // 5. Student Registration Verification
    const registration = await prisma.eventRegistration.findUnique({
      where: {
        eventId_userId: {
          eventId: cleanEventId,
          userId: user.id
        }
      }
    });

    if (!registration) {
      const error = new Error('Cannot submit feedback: You are not registered for this event');
      error.code = 'STUDENT_NOT_REGISTERED';
      error.status = 400;
      throw error;
    }

    if (registration.status !== 'REGISTERED') {
      const error = new Error('Cannot submit feedback: Your registration for this event was cancelled');
      error.code = 'REGISTRATION_CANCELLED';
      error.status = 400;
      throw error;
    }

    // 6. Verified Attendance Check (Prerequisite: status === 'PRESENT')
    const attendance = await prisma.attendance.findUnique({
      where: {
        eventId_userId: {
          eventId: cleanEventId,
          userId: user.id
        }
      }
    });

    if (!attendance) {
      const error = new Error('Cannot submit feedback: You do not have an attendance record for this event');
      error.code = 'ATTENDANCE_REQUIRED';
      error.status = 400;
      throw error;
    }

    if (attendance.status !== 'PRESENT') {
      const error = new Error('Cannot submit feedback: Only attendees marked as PRESENT can submit feedback');
      error.code = 'ATTENDANCE_NOT_PRESENT';
      error.status = 400;
      throw error;
    }

    // 7. Duplicate Submission Prevention
    const existingFeedback = await prisma.feedback.findUnique({
      where: {
        eventId_userId: {
          eventId: cleanEventId,
          userId: user.id
        }
      }
    });

    if (existingFeedback) {
      const error = new Error('You have already submitted feedback for this event');
      error.code = 'DUPLICATE_FEEDBACK';
      error.status = 409;
      throw error;
    }

    // 8. Persist Feedback Record
    try {
      const feedback = await prisma.feedback.create({
        data: {
          eventId: cleanEventId,
          userId: user.id,
          overallRating: Number(payload.overallRating),
          organizationRating:
            payload.organizationRating !== undefined &&
            payload.organizationRating !== null &&
            payload.organizationRating !== ''
              ? Number(payload.organizationRating)
              : null,
          venueRating:
            payload.venueRating !== undefined && payload.venueRating !== null && payload.venueRating !== ''
              ? Number(payload.venueRating)
              : null,
          contentQualityRating:
            payload.contentQualityRating !== undefined &&
            payload.contentQualityRating !== null &&
            payload.contentQualityRating !== ''
              ? Number(payload.contentQualityRating)
              : null,
          managementRating:
            payload.managementRating !== undefined &&
            payload.managementRating !== null &&
            payload.managementRating !== ''
              ? Number(payload.managementRating)
              : null,
          comments:
            payload.comments && typeof payload.comments === 'string' ? payload.comments.trim() : null
        },
        include: {
          event: {
            select: { id: true, title: true }
          }
        }
      });

      return feedback;
    } catch (err) {
      if (err.code === 'P2002') {
        const error = new Error('You have already submitted feedback for this event');
        error.code = 'DUPLICATE_FEEDBACK';
        error.status = 409;
        throw error;
      }
      throw err;
    }
  }

  /**
   * Retrieves all feedback submitted by the authenticated student.
   *
   * @param {object} user - Authenticated user context (STUDENT)
   * @returns {Promise<Array<object>>} List of feedback submissions
   */
  async getMyFeedback(user) {
    if (!user) {
      const error = new Error('Authentication is required to view feedback');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    if (user.role !== 'STUDENT') {
      const error = new Error('Access denied: Only students can access personal feedback records');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    const feedbacks = await prisma.feedback.findMany({
      where: { userId: user.id },
      orderBy: { submittedAt: 'desc' },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            category: true,
            venue: true,
            startTime: true,
            endTime: true,
            community: {
              select: { id: true, name: true }
            }
          }
        }
      }
    });

    return feedbacks;
  }

  /**
   * Retrieves the authenticated student's feedback for a specific event.
   *
   * @param {object} user - Authenticated user context (STUDENT)
   * @param {string} eventId - UUID of the target event
   * @returns {Promise<object|null>} Student's feedback or null
   */
  async getMyEventFeedback(user, eventId) {
    if (!user) {
      const error = new Error('Authentication is required to view feedback');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    if (user.role !== 'STUDENT') {
      const error = new Error('Access denied: Only students can check personal event feedback');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    if (!eventId || typeof eventId !== 'string' || !UUID_REGEX.test(eventId.trim())) {
      const error = new Error('Valid event ID (UUID) is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const cleanEventId = eventId.trim();

    const feedback = await prisma.feedback.findUnique({
      where: {
        eventId_userId: {
          eventId: cleanEventId,
          userId: user.id
        }
      },
      include: {
        event: {
          select: { id: true, title: true }
        }
      }
    });

    return feedback;
  }

  /**
   * Retrieves aggregate feedback statistics and anonymous qualitative comments for an event.
   * Access: ADMIN (platform-wide) and COMMUNITY_HEAD (assigned community only).
   *
   * @param {object} user - Authenticated user context (ADMIN or COMMUNITY_HEAD)
   * @param {string} eventId - UUID of the target event
   * @returns {Promise<object>} Aggregate feedback metrics and comments
   */
  async getEventFeedbackSummary(user, eventId) {
    if (!user) {
      const error = new Error('Authentication is required to access feedback summary');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    if (user.role !== 'ADMIN' && user.role !== 'COMMUNITY_HEAD') {
      const error = new Error('Access denied: Only Admins and Community Heads can view event feedback summaries');
      error.code = 'FORBIDDEN';
      error.status = 403;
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

    // Community Head resource scoping
    if (user.role === 'COMMUNITY_HEAD') {
      const assignedCommunity = await communityService.getCommunityForHead(user.id);
      if (!assignedCommunity || assignedCommunity.id !== event.communityId) {
        const error = new Error('Access denied: You cannot view feedback for an event belonging to another community');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }
    }

    const feedbacks = await prisma.feedback.findMany({
      where: { eventId: cleanEventId },
      orderBy: { submittedAt: 'desc' },
      select: {
        id: true,
        overallRating: true,
        organizationRating: true,
        venueRating: true,
        contentQualityRating: true,
        managementRating: true,
        comments: true,
        submittedAt: true
      }
    });

    const responseCount = feedbacks.length;
    const calcAverage = (key) => {
      const nums = feedbacks
        .map((f) => f[key])
        .filter((v) => v !== null && v !== undefined && !isNaN(v));
      if (nums.length === 0) return 0;
      const sum = nums.reduce((a, b) => a + b, 0);
      return Number((sum / nums.length).toFixed(2));
    };

    return {
      eventId: event.id,
      eventTitle: event.title,
      community: event.community,
      responseCount,
      averageOverallRating: calcAverage('overallRating'),
      averageOrganizationRating: calcAverage('organizationRating'),
      averageVenueRating: calcAverage('venueRating'),
      averageContentQualityRating: calcAverage('contentQualityRating'),
      averageManagementRating: calcAverage('managementRating'),
      comments: feedbacks
        .filter((f) => Boolean(f.comments && f.comments.trim()))
        .map((f) => ({
          id: f.id,
          comments: f.comments,
          overallRating: f.overallRating,
          submittedAt: f.submittedAt
        }))
    };
  }
}

module.exports = new FeedbackService();
