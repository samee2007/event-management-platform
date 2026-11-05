const crypto = require('crypto');
const prisma = require('../config/prisma');
const communityService = require('./community.service');
const notificationService = require('./notification.service');
const { validateTeamInput } = require('../utils/validation');

// Process-level event mutex to serialize concurrent registration / team reservation attempts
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
 * Generates an uppercase 6-character alphanumeric team join code.
 *
 * @returns {string} 6-character code
 */
function generateTeamCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

/**
 * Service managing Team Registrations, Member Invitations, Team Lifecycle,
 * Capacity OCC, and Society Head Exceptions.
 */
class TeamService {
  /**
   * Asserts that a student has no overlapping active event registrations.
   *
   * @param {string} userId - Student user UUID
   * @param {object} event - Target event object with id, startTime, endTime
   * @param {object} [tx] - Optional transaction client
   */
  async assertNoTimeConflict(userId, event, tx = prisma) {
    const studentActiveRegistrations = await tx.eventRegistration.findMany({
      where: {
        userId,
        status: 'REGISTERED'
      },
      include: {
        event: true
      }
    });

    const newStart = new Date(event.startTime);
    const newEnd = new Date(event.endTime);

    const conflicting = studentActiveRegistrations.find((reg) => {
      if (!reg.event || reg.eventId === event.id) return false;
      const existStart = new Date(reg.event.startTime);
      const existEnd = new Date(reg.event.endTime);
      return existStart < newEnd && existEnd > newStart;
    });

    if (conflicting) {
      const error = new Error('You are already registered for an event at an overlapping time');
      error.code = 'EVENT_TIME_CONFLICT';
      error.status = 409;
      error.details = [
        {
          conflictingEventId: conflicting.event.id,
          conflictingEventTitle: conflicting.event.title,
          startTime: conflicting.event.startTime,
          endTime: conflicting.event.endTime
        }
      ];
      throw error;
    }
  }

  /**
   * Asserts that a user has role STUDENT and is active.
   *
   * @param {object} user - User object
   */
  assertStudent(user) {
    if (!user || user.role !== 'STUDENT') {
      const error = new Error('Access denied: Only students can participate in team registrations');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }
  }

  /**
   * Creates a team for an eligible published event, automatically registers the leader,
   * claims exactly 1 seat via OCC transaction, and sends invitations if invitees were supplied.
   *
   * @param {object} user - Authenticated student (leader)
   * @param {string} eventId - UUID of the target event
   * @param {object} payload - { name, inviteeEmails }
   * @returns {Promise<object>} Created team with leader, members, and event info
   */
  async createTeam(user, eventId, payload = {}) {
    this.assertStudent(user);

    if (!eventId) {
      const error = new Error('Event ID is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const validation = validateTeamInput(payload);
    if (!validation.isValid) {
      const error = new Error(validation.errors[0]?.message || 'Invalid team payload');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      error.details = validation.errors;
      throw error;
    }

    const teamName = payload.name.trim();
    const inviteeEmails = Array.isArray(payload.inviteeEmails)
      ? payload.inviteeEmails.map((e) => e.trim().toLowerCase()).filter(Boolean)
      : [];

    return withEventLock(eventId, async () => {
      // 1. Fetch target event
      const event = await prisma.event.findUnique({
        where: { id: eventId },
        include: { community: { select: { id: true, name: true } } }
      });

      if (!event) {
        const error = new Error('Event not found');
        error.code = 'EVENT_NOT_FOUND';
        error.status = 404;
        throw error;
      }

      // 2. Validate participation type
      if (event.participationType !== 'TEAM' && event.participationType !== 'BOTH') {
        const error = new Error(`Team registration is not permitted for an event with participation type '${event.participationType}'`);
        error.code = 'PARTICIPATION_TYPE_MISMATCH';
        error.status = 400;
        throw error;
      }

      // 3. Event lifecycle check
      if (event.status !== 'PUBLISHED') {
        const error = new Error(`Cannot register for event: Event is not published (current status: '${event.status}')`);
        error.code = 'EVENT_NOT_AVAILABLE';
        error.status = 400;
        throw error;
      }

      // 4. Registration deadline check
      const now = new Date();
      if (now > new Date(event.registrationDeadline)) {
        const error = new Error('Registration deadline has passed');
        error.code = 'REGISTRATION_CLOSED';
        error.status = 400;
        throw error;
      }

      // 5. Event conclusion check
      if (now >= new Date(event.endTime)) {
        const error = new Error('Cannot register for an event that has already concluded');
        error.code = 'REGISTRATION_CLOSED';
        error.status = 400;
        throw error;
      }

      // 6. Check if team name already exists for this event
      const existingTeamWithName = await prisma.team.findFirst({
        where: {
          eventId,
          name: teamName,
          status: { not: 'CANCELLED' }
        }
      });

      if (existingTeamWithName) {
        const error = new Error(`A team named '${teamName}' already exists for this event`);
        error.code = 'TEAM_NAME_EXISTS';
        error.status = 409;
        throw error;
      }

      // 7. Check if leader already has an active registration for this event
      const existingLeaderReg = await prisma.eventRegistration.findUnique({
        where: {
          eventId_userId: {
            eventId,
            userId: user.id
          }
        }
      });

      if (existingLeaderReg && existingLeaderReg.status === 'REGISTERED') {
        const error = new Error('You are already registered for this event');
        error.code = 'ALREADY_REGISTERED';
        error.status = 409;
        throw error;
      }

      // 8. Check if leader is already in an active team for this event
      const existingLeaderMembership = await prisma.teamMember.findFirst({
        where: {
          userId: user.id,
          status: { in: ['INVITED', 'ACCEPTED'] },
          team: {
            eventId,
            status: { not: 'CANCELLED' }
          }
        }
      });

      if (existingLeaderMembership) {
        const error = new Error('You are already a member or leader of an active team for this event');
        error.code = 'STUDENT_ALREADY_IN_TEAM';
        error.status = 409;
        throw error;
      }

      // 9. Time conflict check for leader
      await this.assertNoTimeConflict(user.id, event);

      // 10. Validate invitees if provided
      const totalInitialCount = 1 + inviteeEmails.length;
      if (totalInitialCount > event.maxTeamSize) {
        const error = new Error(`Initial team size (${totalInitialCount}) exceeds event maximum team size of ${event.maxTeamSize}`);
        error.code = 'TEAM_SIZE_EXCEEDED';
        error.status = 400;
        throw error;
      }

      const validatedInvitees = [];
      const seenEmails = new Set([user.email.toLowerCase()]);

      for (const inviteEmail of inviteeEmails) {
        if (seenEmails.has(inviteEmail)) {
          const error = new Error(`Cannot invite duplicate email: ${inviteEmail}`);
          error.code = 'DUPLICATE_INVITATION';
          error.status = 400;
          throw error;
        }
        seenEmails.add(inviteEmail);

        const inviteeUser = await prisma.user.findUnique({
          where: { email: inviteEmail }
        });

        if (!inviteeUser || !inviteeUser.isActive || inviteeUser.role !== 'STUDENT') {
          const error = new Error(`Invited account '${inviteEmail}' does not exist, is inactive, or is not a student`);
          error.code = 'INVALID_INVITEE';
          error.status = 400;
          throw error;
        }

        // Check if invitee already registered for this event
        const inviteeReg = await prisma.eventRegistration.findUnique({
          where: {
            eventId_userId: {
              eventId,
              userId: inviteeUser.id
            }
          }
        });

        if (inviteeReg && inviteeReg.status === 'REGISTERED') {
          const error = new Error(`Student '${inviteEmail}' is already registered for this event`);
          error.code = 'ALREADY_REGISTERED';
          error.status = 409;
          throw error;
        }

        // Check if invitee is already in another team for this event
        const inviteeExistingMember = await prisma.teamMember.findFirst({
          where: {
            userId: inviteeUser.id,
            status: { in: ['INVITED', 'ACCEPTED'] },
            team: {
              eventId,
              status: { not: 'CANCELLED' }
            }
          }
        });

        if (inviteeExistingMember) {
          const error = new Error(`Student '${inviteEmail}' is already invited to or a member of a team for this event`);
          error.code = 'STUDENT_ALREADY_IN_TEAM';
          error.status = 409;
          throw error;
        }

        validatedInvitees.push(inviteeUser);
      }

      // 11. Transaction + OCC: Reserve 1 seat for leader and create team
      const executeTransaction = async (tx) => {
        let currentEvent = event;
        if (typeof tx.event?.findUnique === 'function') {
          const freshEvent = await tx.event.findUnique({ where: { id: eventId } });
          if (freshEvent) currentEvent = freshEvent;
        }

        // Count current active confirmed registrations
        const activeCount = await tx.eventRegistration.count({
          where: {
            eventId,
            status: 'REGISTERED'
          }
        });

        if (activeCount >= currentEvent.capacity) {
          const error = new Error('Event has reached maximum capacity');
          error.code = 'CAPACITY_REACHED';
          error.status = 409;
          throw error;
        }

        // OCC version increment
        if (typeof tx.event?.updateMany === 'function' && typeof currentEvent.version === 'number') {
          const updateResult = await tx.event.updateMany({
            where: {
              id: eventId,
              version: currentEvent.version
            },
            data: {
              version: { increment: 1 }
            }
          });

          if (updateResult.count === 0) {
            const collisionError = new Error('Event registration is in high demand. Please retry.');
            collisionError.code = 'CAPACITY_REACHED';
            collisionError.status = 409;
            throw collisionError;
          }
        }

        // Generate unique team code
        let code = generateTeamCode();
        let codeCollision = await tx.team.findUnique({ where: { code } });
        let attempts = 0;
        while (codeCollision && attempts < 5) {
          code = generateTeamCode();
          codeCollision = await tx.team.findUnique({ where: { code } });
          attempts++;
        }

        // Initial status: if minTeamSize is 1, leader already fulfills it -> CONFIRMED, else FORMING
        const initialStatus = event.minTeamSize <= 1 ? 'CONFIRMED' : 'FORMING';

        // Create Team
        const createdTeam = await tx.team.create({
          data: {
            eventId,
            leaderId: user.id,
            name: teamName,
            code,
            status: initialStatus
          }
        });

        // Create leader TeamMember
        await tx.teamMember.create({
          data: {
            teamId: createdTeam.id,
            userId: user.id,
            email: user.email,
            role: 'LEADER',
            status: 'ACCEPTED',
            joinedAt: new Date()
          }
        });

        // Create or reinstate EventRegistration for leader
        if (existingLeaderReg && existingLeaderReg.status === 'CANCELLED') {
          await tx.eventRegistration.update({
            where: { id: existingLeaderReg.id },
            data: {
              status: 'REGISTERED',
              teamId: createdTeam.id,
              registeredAt: new Date(),
              cancelledAt: null
            }
          });
        } else {
          await tx.eventRegistration.create({
            data: {
              eventId,
              userId: user.id,
              teamId: createdTeam.id,
              status: 'REGISTERED'
            }
          });
        }

        // Create TeamMember records for invitees (status: INVITED - zero seats consumed)
        for (const invitee of validatedInvitees) {
          await tx.teamMember.create({
            data: {
              teamId: createdTeam.id,
              userId: invitee.id,
              email: invitee.email,
              role: 'MEMBER',
              status: 'INVITED',
              invitedAt: new Date()
            }
          });
        }

        return createdTeam;
      };

      let createdTeam;
      try {
        if (typeof prisma.$transaction === 'function') {
          createdTeam = await prisma.$transaction(executeTransaction);
        } else {
          createdTeam = await executeTransaction(prisma);
        }
      } catch (err) {
        if (err.code === 'P2034' || (err.message && err.message.includes('WriteConflict'))) {
          const conflictError = new Error('Team registration collision detected. Please retry.');
          conflictError.code = 'CAPACITY_REACHED';
          conflictError.status = 409;
          throw conflictError;
        }
        if (err.code === 'P2002') {
          const dupError = new Error('A team with this name or code already exists for this event');
          dupError.code = 'TEAM_NAME_EXISTS';
          dupError.status = 409;
          throw dupError;
        }
        throw err;
      }

      // Send notifications to invitees
      for (const invitee of validatedInvitees) {
        try {
          await notificationService.createTeamInvitationNotification(
            invitee.id,
            createdTeam.name,
            event.title,
            user.name,
            event.id
          );
        } catch (notifErr) {
          // Non-blocking notification failure
          console.warn('Failed to send team invitation notification:', notifErr.message);
        }
      }

      return this.getTeamById(user, createdTeam.id);
    });
  }

  /**
   * Invites additional students to an existing team. Only the team leader can invite.
   *
   * @param {object} user - Authenticated user context (must be team leader)
   * @param {string} teamId - UUID of the team
   * @param {Array<string>|string} emails - Invitee email or array of emails
   * @returns {Promise<object>} Updated team
   */
  async inviteMembers(user, teamId, emails) {
    this.assertStudent(user);

    const emailList = Array.isArray(emails) ? emails : [emails];
    const cleanedEmails = emailList.map((e) => (typeof e === 'string' ? e.trim().toLowerCase() : '')).filter(Boolean);

    if (cleanedEmails.length === 0) {
      const error = new Error('At least one valid invitee email is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const team = await prisma.team.findUnique({
      where: { id: teamId },
      include: {
        event: true,
        members: true
      }
    });

    if (!team) {
      const error = new Error('Team not found');
      error.code = 'TEAM_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (team.status === 'CANCELLED') {
      const error = new Error('Cannot invite members to a cancelled team');
      error.code = 'INVALID_TEAM_STATUS';
      error.status = 400;
      throw error;
    }

    if (team.leaderId !== user.id) {
      const error = new Error('Only the team leader can invite new members');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    const event = team.event;
    if (event.status !== 'PUBLISHED') {
      const error = new Error(`Cannot invite members: Event is not published (current status: '${event.status}')`);
      error.code = 'EVENT_NOT_AVAILABLE';
      error.status = 400;
      throw error;
    }

    const now = new Date();
    if (now > new Date(event.registrationDeadline)) {
      const error = new Error('Registration deadline has passed');
      error.code = 'REGISTRATION_CLOSED';
      error.status = 400;
      throw error;
    }

    // Check capacity against maxTeamSize: active accepted + pending invited + new invites <= maxTeamSize
    const currentActiveMembers = team.members.filter((m) => m.status === 'ACCEPTED' || m.status === 'INVITED');
    if (currentActiveMembers.length + cleanedEmails.length > event.maxTeamSize) {
      const error = new Error(
        `Inviting ${cleanedEmails.length} member(s) would exceed the maximum team size of ${event.maxTeamSize} (current members/invites: ${currentActiveMembers.length})`
      );
      error.code = 'TEAM_SIZE_EXCEEDED';
      error.status = 400;
      throw error;
    }

    const validatedInvitees = [];
    const seenEmails = new Set(currentActiveMembers.map((m) => m.email.toLowerCase()));
    seenEmails.add(user.email.toLowerCase());

    for (const inviteEmail of cleanedEmails) {
      if (seenEmails.has(inviteEmail)) {
        const error = new Error(`Student '${inviteEmail}' is already invited or a member of this team`);
        error.code = 'DUPLICATE_INVITATION';
        error.status = 409;
        throw error;
      }
      seenEmails.add(inviteEmail);

      const inviteeUser = await prisma.user.findUnique({
        where: { email: inviteEmail }
      });

      if (!inviteeUser || !inviteeUser.isActive || inviteeUser.role !== 'STUDENT') {
        const error = new Error(`Invited account '${inviteEmail}' does not exist, is inactive, or is not a student`);
        error.code = 'INVALID_INVITEE';
        error.status = 400;
        throw error;
      }

      // Check if registered individually
      const existingReg = await prisma.eventRegistration.findUnique({
        where: {
          eventId_userId: {
            eventId: event.id,
            userId: inviteeUser.id
          }
        }
      });

      if (existingReg && existingReg.status === 'REGISTERED') {
        const error = new Error(`Student '${inviteEmail}' is already registered for this event`);
        error.code = 'ALREADY_REGISTERED';
        error.status = 409;
        throw error;
      }

      // Check if invited or accepted in another team for same event
      const otherTeamMembership = await prisma.teamMember.findFirst({
        where: {
          userId: inviteeUser.id,
          status: { in: ['INVITED', 'ACCEPTED'] },
          team: {
            eventId: event.id,
            status: { not: 'CANCELLED' }
          }
        }
      });

      if (otherTeamMembership) {
        const error = new Error(`Student '${inviteEmail}' is already invited to or a member of another team for this event`);
        error.code = 'STUDENT_ALREADY_IN_TEAM';
        error.status = 409;
        throw error;
      }

      validatedInvitees.push(inviteeUser);
    }

    // Upsert or create TeamMember records
    for (const invitee of validatedInvitees) {
      const existingRow = await prisma.teamMember.findUnique({
        where: {
          teamId_userId: {
            teamId: team.id,
            userId: invitee.id
          }
        }
      });

      if (existingRow) {
        await prisma.teamMember.update({
          where: { id: existingRow.id },
          data: {
            status: 'INVITED',
            role: 'MEMBER',
            invitedAt: new Date(),
            joinedAt: null
          }
        });
      } else {
        await prisma.teamMember.create({
          data: {
            teamId: team.id,
            userId: invitee.id,
            email: invitee.email,
            role: 'MEMBER',
            status: 'INVITED',
            invitedAt: new Date()
          }
        });
      }

      try {
        await notificationService.createTeamInvitationNotification(
          invitee.id,
          team.name,
          event.title,
          user.name,
          event.id
        );
      } catch (notifErr) {
        console.warn('Failed to send team invitation notification:', notifErr.message);
      }
    }

    return this.getTeamById(user, teamId);
  }

  /**
   * Responds to a team invitation (ACCEPT or DECLINE).
   *
   * @param {object} user - Authenticated student
   * @param {string} teamId - UUID of the team
   * @param {string} action - 'ACCEPT' or 'DECLINE'
   * @returns {Promise<object>} Result
   */
  async respondToInvitation(user, teamId, action) {
    this.assertStudent(user);

    const normalizedAction = (action || '').toUpperCase();
    if (normalizedAction !== 'ACCEPT' && normalizedAction !== 'DECLINE') {
      const error = new Error("Invalid action: Must be 'ACCEPT' or 'DECLINE'");
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const team = await prisma.team.findUnique({
      where: { id: teamId },
      include: {
        event: true,
        members: true
      }
    });

    if (!team) {
      const error = new Error('Team not found');
      error.code = 'TEAM_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    const memberRecord = team.members.find((m) => m.userId === user.id);
    if (!memberRecord || memberRecord.status !== 'INVITED') {
      const error = new Error('You do not have a pending invitation for this team');
      error.code = 'INVITATION_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    // If DECLINE: simply update status without consuming seats
    if (normalizedAction === 'DECLINE') {
      await prisma.teamMember.update({
        where: { id: memberRecord.id },
        data: {
          status: 'DECLINED'
        }
      });

      return {
        success: true,
        message: 'Team invitation declined',
        teamId,
        status: 'DECLINED'
      };
    }

    // If ACCEPT: must enforce event validity, deadlines, time conflict, capacity OCC, and minTeamSize promotion
    const event = team.event;
    return withEventLock(event.id, async () => {
      if (team.status === 'CANCELLED') {
        const error = new Error('Cannot accept invitation: Team has been cancelled');
        error.code = 'INVALID_TEAM_STATUS';
        error.status = 400;
        throw error;
      }

      if (event.status !== 'PUBLISHED') {
        const error = new Error(`Cannot register for event: Event is not published (current status: '${event.status}')`);
        error.code = 'EVENT_NOT_AVAILABLE';
        error.status = 400;
        throw error;
      }

      const now = new Date();
      if (now > new Date(event.registrationDeadline)) {
        const error = new Error('Registration deadline has passed');
        error.code = 'REGISTRATION_CLOSED';
        error.status = 400;
        throw error;
      }

      if (now >= new Date(event.endTime)) {
        const error = new Error('Cannot register for an event that has already concluded');
        error.code = 'REGISTRATION_CLOSED';
        error.status = 400;
        throw error;
      }

      // Check if user already registered for event
      const existingReg = await prisma.eventRegistration.findUnique({
        where: {
          eventId_userId: {
            eventId: event.id,
            userId: user.id
          }
        }
      });

      if (existingReg && existingReg.status === 'REGISTERED') {
        const error = new Error('You are already registered for this event');
        error.code = 'ALREADY_REGISTERED';
        error.status = 409;
        throw error;
      }

      // Time conflict check
      await this.assertNoTimeConflict(user.id, event);

      // Check team max size: accepted members + 1 <= maxTeamSize
      const currentAcceptedCount = team.members.filter((m) => m.status === 'ACCEPTED').length;
      if (currentAcceptedCount + 1 > event.maxTeamSize) {
        const error = new Error(`Team is already full (maximum size is ${event.maxTeamSize})`);
        error.code = 'TEAM_FULL';
        error.status = 400;
        throw error;
      }

      // Transaction + OCC to claim 1 seat
      const executeTransaction = async (tx) => {
        let currentEvent = event;
        if (typeof tx.event?.findUnique === 'function') {
          const freshEvent = await tx.event.findUnique({ where: { id: event.id } });
          if (freshEvent) currentEvent = freshEvent;
        }

        const activeCount = await tx.eventRegistration.count({
          where: {
            eventId: event.id,
            status: 'REGISTERED'
          }
        });

        if (activeCount >= currentEvent.capacity) {
          const error = new Error('Event has reached maximum capacity');
          error.code = 'CAPACITY_REACHED';
          error.status = 409;
          throw error;
        }

        if (typeof tx.event?.updateMany === 'function' && typeof currentEvent.version === 'number') {
          const updateResult = await tx.event.updateMany({
            where: {
              id: event.id,
              version: currentEvent.version
            },
            data: {
              version: { increment: 1 }
            }
          });

          if (updateResult.count === 0) {
            const collisionError = new Error('Event registration is in high demand. Please retry.');
            collisionError.code = 'CAPACITY_REACHED';
            collisionError.status = 409;
            throw collisionError;
          }
        }

        // Update member status to ACCEPTED
        await tx.teamMember.update({
          where: { id: memberRecord.id },
          data: {
            status: 'ACCEPTED',
            joinedAt: new Date()
          }
        });

        // Create or reinstate EventRegistration
        if (existingReg && existingReg.status === 'CANCELLED') {
          await tx.eventRegistration.update({
            where: { id: existingReg.id },
            data: {
              status: 'REGISTERED',
              teamId: team.id,
              registeredAt: new Date(),
              cancelledAt: null
            }
          });
        } else {
          await tx.eventRegistration.create({
            data: {
              eventId: event.id,
              userId: user.id,
              teamId: team.id,
              status: 'REGISTERED'
            }
          });
        }

        // Check if team now fulfills minTeamSize or already has exception
        const newAcceptedCount = currentAcceptedCount + 1;
        if (newAcceptedCount >= event.minTeamSize || team.isExceptionGranted) {
          await tx.team.update({
            where: { id: team.id },
            data: {
              status: 'CONFIRMED'
            }
          });
        }

        return true;
      };

      try {
        if (typeof prisma.$transaction === 'function') {
          await prisma.$transaction(executeTransaction);
        } else {
          await executeTransaction(prisma);
        }
      } catch (err) {
        if (err.code === 'P2034' || (err.message && err.message.includes('WriteConflict'))) {
          const conflictError = new Error('Team registration collision detected. Please retry.');
          conflictError.code = 'CAPACITY_REACHED';
          conflictError.status = 409;
          throw conflictError;
        }
        if (err.code === 'P2002') {
          const dupError = new Error('You are already registered for this event');
          dupError.code = 'ALREADY_REGISTERED';
          dupError.status = 409;
          throw dupError;
        }
        throw err;
      }

      // Notify team leader
      try {
        await notificationService.createTeamNotification(
          team.leaderId,
          'Teammate Joined',
          `${user.name} has accepted the invitation to join team "${team.name}".`,
          event.id
        );
      } catch (notifErr) {
        console.warn('Failed to send notification to team leader:', notifErr.message);
      }

      return this.getTeamById(user, teamId);
    });
  }

  /**
   * Joins a team directly using the team's unique alphanumeric code.
   *
   * @param {object} user - Authenticated student
   * @param {string} code - 6-character team join code
   * @returns {Promise<object>} Updated team
   */
  async joinTeamByCode(user, code) {
    this.assertStudent(user);

    if (!code || typeof code !== 'string' || !code.trim()) {
      const error = new Error('Team code is required');
      error.code = 'VALIDATION_ERROR';
      error.status = 400;
      throw error;
    }

    const normalizedCode = code.trim().toUpperCase();
    const team = await prisma.team.findUnique({
      where: { code: normalizedCode },
      include: {
        event: true,
        members: true
      }
    });

    if (!team) {
      const error = new Error('Invalid team code: Team not found');
      error.code = 'TEAM_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (team.status === 'CANCELLED') {
      const error = new Error('Cannot join a cancelled team');
      error.code = 'INVALID_TEAM_STATUS';
      error.status = 400;
      throw error;
    }

    // Check if user is already the leader of this team
    if (team.leaderId === user.id) {
      const error = new Error('You are the leader of this team and cannot join your own team again');
      error.code = 'ALREADY_MEMBER';
      error.status = 409;
      throw error;
    }

    // Check if user is already in this team
    const existingInThisTeam = team.members.find((m) => m.userId === user.id);
    if (existingInThisTeam && existingInThisTeam.status === 'ACCEPTED') {
      const error = new Error('You are already a member of this team');
      error.code = 'ALREADY_MEMBER';
      error.status = 409;
      throw error;
    }

    // Check if user is already invited or in another team for this event
    const otherTeamMembership = await prisma.teamMember.findFirst({
      where: {
        userId: user.id,
        teamId: { not: team.id },
        status: { in: ['INVITED', 'ACCEPTED'] },
        team: {
          eventId: team.eventId,
          status: { not: 'CANCELLED' }
        }
      }
    });

    if (otherTeamMembership) {
      const error = new Error('You are already invited to or a member of another team for this event');
      error.code = 'STUDENT_ALREADY_IN_TEAM';
      error.status = 409;
      throw error;
    }

    const event = team.event;
    return withEventLock(event.id, async () => {
      if (event.status !== 'PUBLISHED') {
        const error = new Error(`Cannot register for event: Event is not published (current status: '${event.status}')`);
        error.code = 'EVENT_NOT_AVAILABLE';
        error.status = 400;
        throw error;
      }

      const now = new Date();
      if (now > new Date(event.registrationDeadline)) {
        const error = new Error('Registration deadline has passed');
        error.code = 'REGISTRATION_CLOSED';
        error.status = 400;
        throw error;
      }

      if (now >= new Date(event.endTime)) {
        const error = new Error('Cannot register for an event that has already concluded');
        error.code = 'REGISTRATION_CLOSED';
        error.status = 400;
        throw error;
      }

      // Check if user already registered for event
      const existingReg = await prisma.eventRegistration.findUnique({
        where: {
          eventId_userId: {
            eventId: event.id,
            userId: user.id
          }
        }
      });

      if (existingReg && existingReg.status === 'REGISTERED') {
        const error = new Error('You are already registered for this event');
        error.code = 'ALREADY_REGISTERED';
        error.status = 409;
        throw error;
      }

      // Time conflict check
      await this.assertNoTimeConflict(user.id, event);

      // Check team max size: accepted members + 1 <= maxTeamSize
      const currentAcceptedCount = team.members.filter((m) => m.status === 'ACCEPTED').length;
      if (currentAcceptedCount + 1 > event.maxTeamSize) {
        const error = new Error(`Team is already full (maximum size is ${event.maxTeamSize})`);
        error.code = 'TEAM_FULL';
        error.status = 400;
        throw error;
      }

      // Transaction + OCC
      const executeTransaction = async (tx) => {
        let currentEvent = event;
        if (typeof tx.event?.findUnique === 'function') {
          const freshEvent = await tx.event.findUnique({ where: { id: event.id } });
          if (freshEvent) currentEvent = freshEvent;
        }

        const activeCount = await tx.eventRegistration.count({
          where: {
            eventId: event.id,
            status: 'REGISTERED'
          }
        });

        if (activeCount >= currentEvent.capacity) {
          const error = new Error('Event has reached maximum capacity');
          error.code = 'CAPACITY_REACHED';
          error.status = 409;
          throw error;
        }

        if (typeof tx.event?.updateMany === 'function' && typeof currentEvent.version === 'number') {
          const updateResult = await tx.event.updateMany({
            where: {
              id: event.id,
              version: currentEvent.version
            },
            data: {
              version: { increment: 1 }
            }
          });

          if (updateResult.count === 0) {
            const collisionError = new Error('Event registration is in high demand. Please retry.');
            collisionError.code = 'CAPACITY_REACHED';
            collisionError.status = 409;
            throw collisionError;
          }
        }

        // Upsert TeamMember
        if (existingInThisTeam) {
          await tx.teamMember.update({
            where: { id: existingInThisTeam.id },
            data: {
              status: 'ACCEPTED',
              role: 'MEMBER',
              joinedAt: new Date()
            }
          });
        } else {
          await tx.teamMember.create({
            data: {
              teamId: team.id,
              userId: user.id,
              email: user.email,
              role: 'MEMBER',
              status: 'ACCEPTED',
              joinedAt: new Date()
            }
          });
        }

        // Create or reinstate EventRegistration
        if (existingReg && existingReg.status === 'CANCELLED') {
          await tx.eventRegistration.update({
            where: { id: existingReg.id },
            data: {
              status: 'REGISTERED',
              teamId: team.id,
              registeredAt: new Date(),
              cancelledAt: null
            }
          });
        } else {
          await tx.eventRegistration.create({
            data: {
              eventId: event.id,
              userId: user.id,
              teamId: team.id,
              status: 'REGISTERED'
            }
          });
        }

        // Check if team now fulfills minTeamSize or already has exception
        const newAcceptedCount = currentAcceptedCount + 1;
        if (newAcceptedCount >= event.minTeamSize || team.isExceptionGranted) {
          await tx.team.update({
            where: { id: team.id },
            data: {
              status: 'CONFIRMED'
            }
          });
        }

        return true;
      };

      try {
        if (typeof prisma.$transaction === 'function') {
          await prisma.$transaction(executeTransaction);
        } else {
          await executeTransaction(prisma);
        }
      } catch (err) {
        if (err.code === 'P2034' || (err.message && err.message.includes('WriteConflict'))) {
          const conflictError = new Error('Team registration collision detected. Please retry.');
          conflictError.code = 'CAPACITY_REACHED';
          conflictError.status = 409;
          throw conflictError;
        }
        if (err.code === 'P2002') {
          const dupError = new Error('You are already registered for this event');
          dupError.code = 'ALREADY_REGISTERED';
          dupError.status = 409;
          throw dupError;
        }
        throw err;
      }

      // Notify team leader
      try {
        await notificationService.createTeamNotification(
          team.leaderId,
          'Teammate Joined',
          `${user.name} joined team "${team.name}" using team code.`,
          event.id
        );
      } catch (notifErr) {
        console.warn('Failed to send notification to team leader:', notifErr.message);
      }

      return this.getTeamById(user, team.id);
    });
  }

  /**
   * Allows an accepted member to withdraw from a team before event start.
   * Releases their event capacity and updates team status if remaining size < minTeamSize.
   *
   * @param {object} user - Authenticated student (member)
   * @param {string} teamId - UUID of the team
   * @returns {Promise<object>} Updated team
   */
  async withdrawFromTeam(user, teamId) {
    this.assertStudent(user);

    const team = await prisma.team.findUnique({
      where: { id: teamId },
      include: {
        event: true,
        members: true
      }
    });

    if (!team) {
      const error = new Error('Team not found');
      error.code = 'TEAM_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (team.status === 'CANCELLED') {
      const error = new Error('Cannot withdraw from a cancelled team');
      error.code = 'INVALID_TEAM_STATUS';
      error.status = 400;
      throw error;
    }

    if (team.leaderId === user.id) {
      const error = new Error('Team leaders cannot withdraw from their team. Use disband team instead.');
      error.code = 'LEADER_CANNOT_WITHDRAW';
      error.status = 400;
      throw error;
    }

    const memberRecord = team.members.find((m) => m.userId === user.id && m.status === 'ACCEPTED');
    if (!memberRecord) {
      const error = new Error('Active team membership not found');
      error.code = 'MEMBERSHIP_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    const event = team.event;
    const now = new Date();
    if (now >= new Date(event.startTime)) {
      const error = new Error('Cannot withdraw from team: Event has already started');
      error.code = 'CANCELLATION_NOT_PERMITTED';
      error.status = 400;
      throw error;
    }

    if (event.status === 'CANCELLED') {
      const error = new Error('Cannot withdraw from team: Event has already been cancelled');
      error.code = 'CANCELLATION_NOT_PERMITTED';
      error.status = 400;
      throw error;
    }

    // Soft-cancel member's EventRegistration and update TeamMember to WITHDRAWN
    await prisma.teamMember.update({
      where: { id: memberRecord.id },
      data: {
        status: 'WITHDRAWN'
      }
    });

    await prisma.eventRegistration.updateMany({
      where: {
        eventId: event.id,
        userId: user.id,
        teamId: team.id,
        status: 'REGISTERED'
      },
      data: {
        status: 'CANCELLED',
        cancelledAt: now
      }
    });

    // Recheck remaining accepted members count
    const remainingAcceptedCount = team.members.filter(
      (m) => m.userId !== user.id && m.status === 'ACCEPTED'
    ).length;

    // If remaining count is below minTeamSize and no exception granted, revert status to FORMING
    if (remainingAcceptedCount < event.minTeamSize && !team.isExceptionGranted) {
      await prisma.team.update({
        where: { id: team.id },
        data: {
          status: 'FORMING'
        }
      });
    }

    // Notify leader
    try {
      await notificationService.createTeamNotification(
        team.leaderId,
        'Teammate Withdrawn',
        `${user.name} has withdrawn from team "${team.name}".`,
        event.id
      );
    } catch (notifErr) {
      console.warn('Failed to notify leader on member withdrawal:', notifErr.message);
    }

    return {
      success: true,
      message: 'Successfully withdrawn from team',
      teamId: team.id,
      status: 'WITHDRAWN'
    };
  }

  /**
   * Disbands a team before the event starts. Allowed only for team leader.
   * Soft-cancels all member registrations to release reserved seats while preserving history.
   *
   * @param {object} user - Authenticated student (must be team leader)
   * @param {string} teamId - UUID of the team
   * @returns {Promise<object>} Disbanded team
   */
  async disbandTeam(user, teamId) {
    this.assertStudent(user);

    const team = await prisma.team.findUnique({
      where: { id: teamId },
      include: {
        event: true,
        members: true
      }
    });

    if (!team) {
      const error = new Error('Team not found');
      error.code = 'TEAM_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (team.leaderId !== user.id) {
      const error = new Error('Only the team leader can disband the team');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    if (team.status === 'CANCELLED') {
      const error = new Error('Team has already been disbanded or cancelled');
      error.code = 'INVALID_TEAM_STATUS';
      error.status = 400;
      throw error;
    }

    const event = team.event;
    const now = new Date();
    if (now >= new Date(event.startTime)) {
      const error = new Error('Cannot disband team: Event has already started');
      error.code = 'CANCELLATION_NOT_PERMITTED';
      error.status = 400;
      throw error;
    }

    // Set Team status to CANCELLED
    const updatedTeam = await prisma.team.update({
      where: { id: team.id },
      data: {
        status: 'CANCELLED'
      }
    });

    // Update all team members to WITHDRAWN
    await prisma.teamMember.updateMany({
      where: {
        teamId: team.id,
        status: { in: ['INVITED', 'ACCEPTED'] }
      },
      data: {
        status: 'WITHDRAWN'
      }
    });

    // Soft-cancel all active event registrations for this team
    await prisma.eventRegistration.updateMany({
      where: {
        teamId: team.id,
        status: 'REGISTERED'
      },
      data: {
        status: 'CANCELLED',
        cancelledAt: now
      }
    });

    // Notify other members
    const memberUserIds = team.members
      .filter((m) => m.userId !== user.id && m.status === 'ACCEPTED')
      .map((m) => m.userId);

    if (memberUserIds.length > 0) {
      try {
        await notificationService.createTeamManyNotifications(
          memberUserIds,
          'Team Disbanded',
          `Team "${team.name}" for event "${event.title}" has been disbanded by the leader.`,
          event.id
        );
      } catch (notifErr) {
        console.warn('Failed to notify members of disbanded team:', notifErr.message);
      }
    }

    return {
      success: true,
      message: 'Team successfully disbanded',
      team: updatedTeam
    };
  }

  /**
   * Grants an incomplete-team exception for a team.
   * Narrowly scoped authorization: Only active Community Head of the event's community or Admin.
   *
   * @param {object} user - Authenticated user context (COMMUNITY_HEAD or ADMIN)
   * @param {string} teamId - UUID of the team
   * @param {object} payload - { notes, reason }
   * @returns {Promise<object>} Updated team with exception details
   */
  async grantTeamException(user, teamId, payload = {}) {
    if (!user || (user.role !== 'COMMUNITY_HEAD' && user.role !== 'ADMIN')) {
      const error = new Error('Only the assigned Community Head or an Administrator can grant an incomplete team exception');
      error.code = 'FORBIDDEN';
      error.status = 403;
      throw error;
    }

    const team = await prisma.team.findUnique({
      where: { id: teamId },
      include: {
        event: true,
        members: true
      }
    });

    if (!team) {
      const error = new Error('Team not found');
      error.code = 'TEAM_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    if (team.status === 'CANCELLED') {
      const error = new Error('Cannot grant exception for a cancelled team');
      error.code = 'INVALID_TEAM_STATUS';
      error.status = 400;
      throw error;
    }

    const event = team.event;
    if (event.status === 'CANCELLED') {
      const error = new Error('Cannot grant exception for a cancelled event');
      error.code = 'EVENT_CANCELLED';
      error.status = 400;
      throw error;
    }

    // Scoping: If COMMUNITY_HEAD, verify assignment to event's community
    if (user.role === 'COMMUNITY_HEAD') {
      const headAssignment = await prisma.communityHead.findFirst({
        where: {
          userId: user.id,
          communityId: event.communityId,
          isActive: true
        }
      });

      if (!headAssignment) {
        const error = new Error('You are not authorized to grant exceptions for events outside your assigned community');
        error.code = 'FORBIDDEN';
        error.status = 403;
        throw error;
      }
    }

    const notes = payload.notes || payload.reason || payload.rationale || 'Incomplete-team exception granted by Society Head';

    // Grant exception and promote team status to CONFIRMED
    const updatedTeam = await prisma.team.update({
      where: { id: team.id },
      data: {
        isExceptionGranted: true,
        exceptionGrantedBy: user.id,
        exceptionGrantedAt: new Date(),
        exceptionNotes: notes.trim(),
        status: 'CONFIRMED'
      },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            startTime: true,
            endTime: true,
            status: true,
            minTeamSize: true,
            maxTeamSize: true,
            communityId: true
          }
        },
        leader: {
          select: {
            id: true,
            name: true,
            email: true
          }
        },
        members: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true
              }
            }
          }
        },
        exceptionGranter: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true
          }
        }
      }
    });

    // Notify team leader
    try {
      await notificationService.createTeamNotification(
        team.leaderId,
        'Team Exception Granted',
        `An incomplete-team exception was granted for team "${team.name}" by the Society Head. Your team is now confirmed.`,
        event.id
      );
    } catch (notifErr) {
      console.warn('Failed to notify leader of exception:', notifErr.message);
    }

    return updatedTeam;
  }

  /**
   * Retrieves a student's active teams ("My Teams").
   *
   * @param {object} user - Authenticated student
   * @returns {Promise<Array<object>>} List of teams
   */
  async getMyTeams(user) {
    this.assertStudent(user);

    return prisma.team.findMany({
      where: {
        members: {
          some: {
            userId: user.id,
            status: 'ACCEPTED'
          }
        }
      },
      orderBy: { createdAt: 'desc' },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            startTime: true,
            endTime: true,
            venue: true,
            status: true,
            minTeamSize: true,
            maxTeamSize: true,
            registrationDeadline: true,
            community: { select: { id: true, name: true } }
          }
        },
        leader: {
          select: { id: true, name: true, email: true }
        },
        members: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        },
        exceptionGranter: {
          select: { id: true, name: true, email: true }
        }
      }
    });
  }

  /**
   * Retrieves all pending team invitations for the authenticated student.
   *
   * @param {object} user - Authenticated student
   * @returns {Promise<Array<object>>} List of pending invitations
   */
  async getMyInvitations(user) {
    this.assertStudent(user);

    const pendingMemberships = await prisma.teamMember.findMany({
      where: {
        userId: user.id,
        status: 'INVITED',
        team: {
          status: { not: 'CANCELLED' }
        }
      },
      orderBy: { invitedAt: 'desc' },
      include: {
        team: {
          include: {
            event: {
              select: {
                id: true,
                title: true,
                category: true,
                venue: true,
                startTime: true,
                endTime: true,
                registrationDeadline: true,
                status: true,
                minTeamSize: true,
                maxTeamSize: true,
                community: { select: { id: true, name: true } }
              }
            },
            leader: {
              select: { id: true, name: true, email: true }
            },
            members: {
              where: { status: 'ACCEPTED' },
              include: {
                user: { select: { id: true, name: true } }
              }
            }
          }
        }
      }
    });

    return pendingMemberships.map((m) => ({
      membershipId: m.id,
      invitedAt: m.invitedAt,
      status: m.status,
      team: m.team
    }));
  }

  /**
   * Retrieves details for a specific team by ID.
   * Accessible to members of the team, organizers of the event's community, and Admins.
   *
   * @param {object} user - Authenticated user context
   * @param {string} teamId - UUID of the team
  /**
   * Helper to determine whether an authenticated user is authorized to see a team's private join code.
   *
   * Authorized users:
   * 1. Team Leader: user.id === team.leaderId
   * 2. Accepted Team Member: team.members.some(m => m.userId === user.id && m.status === 'ACCEPTED')
   * 3. System Admin: user.role === 'ADMIN'
   * 4. Assigned Community Head for the event's community:
   *    user.role === 'COMMUNITY_HEAD' && active assignment to communityId
   *
   * @param {object} user - Authenticated user context
   * @param {object} team - Team record (with leaderId, members)
   * @param {string} [communityId] - Event community UUID
   * @returns {Promise<boolean>}
   */
  async canViewTeamCode(user, team, communityId) {
    if (!user) return false;
    if (user.role === 'ADMIN') return true;
    if (team.leaderId === user.id) return true;
    if (team.members && team.members.some((m) => m.userId === user.id && m.status === 'ACCEPTED')) {
      return true;
    }
    if (user.role === 'COMMUNITY_HEAD' && communityId) {
      const headAssignment = await prisma.communityHead.findFirst({
        where: {
          userId: user.id,
          communityId,
          isActive: true
        }
      });
      if (headAssignment) return true;
    }
    return false;
  }

  /**
   * Sanitizes a team object, exposing `code` only if authorized.
   *
   * @param {object} team - Team record from database
   * @param {boolean} canSeeCode - Whether user is authorized to see code
   * @returns {object} Safe team response shape
   */
  formatTeamResponse(team, canSeeCode) {
    const result = {
      id: team.id,
      eventId: team.eventId,
      leaderId: team.leaderId,
      name: team.name,
      status: team.status,
      isExceptionGranted: Boolean(team.isExceptionGranted),
      exceptionGrantedBy: team.exceptionGrantedBy || null,
      exceptionGrantedAt: team.exceptionGrantedAt || null,
      exceptionNotes: team.exceptionNotes || null,
      createdAt: team.createdAt,
      updatedAt: team.updatedAt,
      event: team.event,
      leader: team.leader,
      members: team.members,
      exceptionGranter: team.exceptionGranter
    };

    if (canSeeCode && team.code) {
      result.code = team.code;
    }

    return result;
  }

  /**
   * Retrieves details for a specific team by ID.
   * Accessible to authenticated users, but private join code is protected.
   *
   * @param {object} user - Authenticated user context
   * @param {string} teamId - UUID of the team
   * @returns {Promise<object>} Team details
   */
  async getTeamById(user, teamId) {
    if (!user) {
      const error = new Error('Authentication is required');
      error.code = 'UNAUTHENTICATED';
      error.status = 401;
      throw error;
    }

    const team = await prisma.team.findUnique({
      where: { id: teamId },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            category: true,
            venue: true,
            startTime: true,
            endTime: true,
            status: true,
            minTeamSize: true,
            maxTeamSize: true,
            registrationDeadline: true,
            communityId: true,
            community: { select: { id: true, name: true } }
          }
        },
        leader: {
          select: { id: true, name: true, email: true }
        },
        members: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        },
        exceptionGranter: {
          select: { id: true, name: true, email: true, role: true }
        }
      }
    });

    if (!team) {
      const error = new Error('Team not found');
      error.code = 'TEAM_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    const canSeeCode = await this.canViewTeamCode(user, team, team.event?.communityId);
    return this.formatTeamResponse(team, canSeeCode);
  }

  /**
   * Retrieves all teams for a specific event.
   * Private join codes are protected and only shown to authorized users.
   *
   * @param {object} user - Authenticated user context
   * @param {string} eventId - UUID of the event
   * @returns {Promise<Array<object>>} List of teams
   */
  async getTeamsForEvent(user, eventId) {
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, communityId: true }
    });

    if (!event) {
      const error = new Error('Event not found');
      error.code = 'EVENT_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    const teams = await prisma.team.findMany({
      where: {
        eventId,
        status: { not: 'CANCELLED' }
      },
      orderBy: { createdAt: 'asc' },
      include: {
        leader: {
          select: { id: true, name: true, email: true }
        },
        members: {
          include: {
            user: { select: { id: true, name: true, email: true } }
          }
        },
        exceptionGranter: {
          select: { id: true, name: true }
        }
      }
    });

    // Check if user is organizer (Admin or assigned Community Head for this event's community)
    let isEventOrganizer = false;
    if (user?.role === 'ADMIN') {
      isEventOrganizer = true;
    } else if (user?.role === 'COMMUNITY_HEAD' && event.communityId) {
      const headAssignment = await prisma.communityHead.findFirst({
        where: {
          userId: user.id,
          communityId: event.communityId,
          isActive: true
        }
      });
      if (headAssignment) isEventOrganizer = true;
    }

    return teams.map((team) => {
      let canSeeCode = isEventOrganizer;
      if (!canSeeCode && user) {
        if (team.leaderId === user.id) {
          canSeeCode = true;
        } else if (team.members && team.members.some((m) => m.userId === user.id && m.status === 'ACCEPTED')) {
          canSeeCode = true;
        }
      }
      return this.formatTeamResponse(team, canSeeCode);
    });
  }
}

module.exports = new TeamService();
