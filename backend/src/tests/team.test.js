const assert = require('assert');
const http = require('http');
const app = require('../app');
const prisma = require('../config/prisma');
const { hashPassword } = require('../utils/password');
const { signAccessToken } = require('../utils/jwt');

/**
 * CHECKPOINT 3B: TEAM REGISTRATION BACKEND TEST SUITE
 *
 * Covers all required verification scenarios:
 *  1. Valid and invalid event team-size configurations
 *  2. Individual registration regression behavior (INDIVIDUAL vs TEAM)
 *  3. Team creation and leader registration (1 seat reserved, code generated)
 *  4. Invitation to non-existent, inactive, or non-student account
 *  5. Duplicate and cross-team invitations
 *  6. Accepting and declining invitations (seat consumption accounting)
 *  7. Capacity enforcement and concurrent acceptance (pending invites consume 0 seats)
 *  8. Registration deadline and time-conflict checks
 *  9. Minimum and maximum team sizes (status transitions: FORMING -> CONFIRMED)
 *  10. Authorized and unauthorized Society Head exception requests
 *  11. Withdrawal and disbandment (seat release, history preservation, status reversion)
 *  12. Transaction rollback and duplicate-registration conflict safety
 */

async function runTeamTests() {
  console.log('================================================================');
  console.log('  STARTING CHECKPOINT 3B TEAM REGISTRATION TEST SUITE');
  console.log('================================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function recordPass(testName) {
    passedTests++;
    totalTests++;
    console.log(`  [PASS] Test ${totalTests}: ${testName}`);
  }

  function recordFail(testName, error) {
    totalTests++;
    console.error(`  [FAIL] Test ${totalTests}: ${testName}`);
    console.error(error);
  }

  // ---------------------------------------------------------------------------
  // 1. SET UP CONTROLLED TEST USERS & COMMUNITIES
  // ---------------------------------------------------------------------------
  const testPassword = 'TestPassword123!';
  const testPasswordHash = await hashPassword(testPassword);

  const mockUsers = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      name: 'System Admin',
      email: 'admin@college.edu',
      passwordHash: testPasswordHash,
      role: 'ADMIN',
      isActive: true
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      name: 'Coding Society Head',
      email: 'coding.head@college.edu',
      passwordHash: testPasswordHash,
      role: 'COMMUNITY_HEAD',
      isActive: true
    },
    {
      id: '33333333-3333-3333-3333-333333333333',
      name: 'Cultural Society Head',
      email: 'cultural.head@college.edu',
      passwordHash: testPasswordHash,
      role: 'COMMUNITY_HEAD',
      isActive: true
    },
    {
      id: '44444444-4444-4444-4444-444444444441',
      name: 'Student Alice',
      email: 'alice@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: true
    },
    {
      id: '44444444-4444-4444-4444-444444444442',
      name: 'Student Bob',
      email: 'bob@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: true
    },
    {
      id: '44444444-4444-4444-4444-444444444443',
      name: 'Student Charlie',
      email: 'charlie@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: true
    },
    {
      id: '44444444-4444-4444-4444-444444444444',
      name: 'Student Dave',
      email: 'dave@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: true
    },
    {
      id: '44444444-4444-4444-4444-444444444445',
      name: 'Student Eve',
      email: 'eve@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: true
    },
    {
      id: '44444444-4444-4444-4444-444444444446',
      name: 'Inactive Student',
      email: 'inactive@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: false
    }
  ];

  const mockCommunities = [
    {
      id: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      name: 'Coding Society',
      description: 'The official programming and technical society.',
      themeConfig: { primaryAccent: '#2563EB' },
      isActive: true
    },
    {
      id: 'bbbb2222-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      name: 'Cultural Society',
      description: 'Drama, music, and cultural arts club.',
      themeConfig: { primaryAccent: '#DC2626' },
      isActive: true
    }
  ];

  const mockCommunityHeads = [
    {
      id: 'ch-1',
      userId: '22222222-2222-2222-2222-222222222222',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      isActive: true
    },
    {
      id: 'ch-2',
      userId: '33333333-3333-3333-3333-333333333333',
      communityId: 'bbbb2222-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      isActive: true
    }
  ];

  const mockEvents = [
    // 1. Team Event: Hackathon (capacity 3, minTeamSize 3, maxTeamSize 4)
    {
      id: 'eeee1111-1111-1111-1111-111111111111',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Full-Stack Hackathon 2028',
      description: 'Team-based 24h Hackathon',
      category: 'Technical',
      venue: 'Lab 3',
      startTime: new Date('2028-10-15T10:00:00Z'),
      endTime: new Date('2028-10-15T18:00:00Z'),
      capacity: 3, // Capacity for OCC test
      version: 0,
      registrationDeadline: new Date('2028-10-14T23:59:59Z'),
      status: 'PUBLISHED',
      participationType: 'TEAM',
      minTeamSize: 3,
      maxTeamSize: 4,
      isCertificateEnabled: true
    },
    // 2. Individual Event: Coding Contest
    {
      id: 'eeee2222-2222-2222-2222-222222222222',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Solo Speed Coding',
      description: 'Individual contest',
      category: 'Technical',
      venue: 'Online',
      startTime: new Date('2028-10-16T10:00:00Z'),
      endTime: new Date('2028-10-16T12:00:00Z'),
      capacity: 50,
      version: 0,
      registrationDeadline: new Date('2028-10-15T23:59:59Z'),
      status: 'PUBLISHED',
      participationType: 'INDIVIDUAL',
      minTeamSize: 1,
      maxTeamSize: 1,
      isCertificateEnabled: true
    },
    // 3. Past-deadline Team Event
    {
      id: 'eeee3333-3333-3333-3333-333333333333',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Closed Registration Team Event',
      description: 'Past deadline',
      category: 'Technical',
      venue: 'Lab 1',
      startTime: new Date('2028-11-01T10:00:00Z'),
      endTime: new Date('2028-11-01T12:00:00Z'),
      capacity: 50,
      version: 0,
      registrationDeadline: new Date('2020-01-01T00:00:00Z'), // Past
      status: 'PUBLISHED',
      participationType: 'TEAM',
      minTeamSize: 2,
      maxTeamSize: 4,
      isCertificateEnabled: true
    },
    // 4. Overlapping Event with Hackathon
    {
      id: 'eeee4444-4444-4444-4444-444444444444',
      communityId: 'bbbb2222-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      createdBy: '33333333-3333-3333-3333-333333333333',
      title: 'Cultural Drama Workshop (Overlapping)',
      description: 'Overlaps Hackathon',
      category: 'Cultural',
      venue: 'Auditorium',
      startTime: new Date('2028-10-15T12:00:00Z'), // Overlaps Hackathon!
      endTime: new Date('2028-10-15T14:00:00Z'),
      capacity: 50,
      version: 0,
      registrationDeadline: new Date('2028-10-14T23:59:59Z'),
      status: 'PUBLISHED',
      participationType: 'BOTH',
      minTeamSize: 1,
      maxTeamSize: 5,
      isCertificateEnabled: true
    }
  ];

  const mockRegistrations = [];
  const mockTeams = [];
  const mockTeamMembers = [];
  const mockNotifications = [];
  const mockAttendances = [];

  // Wire Prisma Mock Operations
  const originalUserFindUnique = prisma.user.findUnique;
  const originalCommunityFindUnique = prisma.community.findUnique;
  const originalCommunityHeadFindFirst = prisma.communityHead.findFirst;
  const originalCommunityHeadFindUnique = prisma.communityHead.findUnique;
  const originalEventFindUnique = prisma.event.findUnique;
  const originalEventFindMany = prisma.event.findMany;
  const originalEventCreate = prisma.event.create;
  const originalEventUpdate = prisma.event.update;
  const originalEventUpdateMany = prisma.event.updateMany;
  const originalEventRegFindUnique = prisma.eventRegistration.findUnique;
  const originalEventRegFindMany = prisma.eventRegistration.findMany;
  const originalEventRegCount = prisma.eventRegistration.count;
  const originalEventRegCreate = prisma.eventRegistration.create;
  const originalEventRegUpdate = prisma.eventRegistration.update;
  const originalEventRegUpdateMany = prisma.eventRegistration.updateMany;
  const originalTeamFindUnique = prisma.team.findUnique;
  const originalTeamFindFirst = prisma.team.findFirst;
  const originalTeamFindMany = prisma.team.findMany;
  const originalTeamCreate = prisma.team.create;
  const originalTeamUpdate = prisma.team.update;
  const originalTeamMemberFindUnique = prisma.teamMember.findUnique;
  const originalTeamMemberFindFirst = prisma.teamMember.findFirst;
  const originalTeamMemberFindMany = prisma.teamMember.findMany;
  const originalTeamMemberCreate = prisma.teamMember.create;
  const originalTeamMemberUpdate = prisma.teamMember.update;
  const originalTeamMemberUpdateMany = prisma.teamMember.updateMany;
  const originalNotificationCreate = prisma.notification.create;
  const originalNotificationCreateMany = prisma.notification.createMany;
  const originalAttendanceFindUnique = prisma.attendance?.findUnique;
  const originalAttendanceFindMany = prisma.attendance?.findMany;
  const originalAttendanceCreate = prisma.attendance?.create;
  const originalAttendanceUpdate = prisma.attendance?.update;
  const originalTransaction = prisma.$transaction;

  prisma.user.findUnique = async ({ where }) => {
    if (where.id) return mockUsers.find((u) => u.id === where.id) || null;
    if (where.email) return mockUsers.find((u) => u.email.toLowerCase() === where.email.toLowerCase()) || null;
    return null;
  };

  prisma.community.findUnique = async ({ where }) => {
    if (where.id) return mockCommunities.find((c) => c.id === where.id) || null;
    if (where.name) return mockCommunities.find((c) => c.name === where.name) || null;
    return null;
  };

  prisma.communityHead.findFirst = async ({ where }) => {
    return mockCommunityHeads.find(
      (ch) =>
        (!where.userId || ch.userId === where.userId) &&
        (!where.communityId || ch.communityId === where.communityId) &&
        (where.isActive === undefined || ch.isActive === where.isActive)
    ) || null;
  };

  prisma.communityHead.findUnique = async ({ where }) => {
    if (where.userId) {
      const ch = mockCommunityHeads.find((c) => c.userId === where.userId && c.isActive);
      if (!ch) return null;
      const community = mockCommunities.find((comm) => comm.id === ch.communityId);
      return { ...ch, community };
    }
    return null;
  };

  prisma.event.findUnique = async ({ where, include }) => {
    const e = mockEvents.find((evt) => evt.id === where.id);
    if (!e) return null;
    const community = mockCommunities.find((c) => c.id === e.communityId);
    return { ...e, community };
  };

  prisma.event.findMany = async ({ where }) => {
    return mockEvents
      .filter((e) => {
        if (where?.status && e.status !== where.status) return false;
        if (where?.communityId && e.communityId !== where.communityId) return false;
        return true;
      })
      .map((e) => {
        const community = mockCommunities.find((c) => c.id === e.communityId);
        return { ...e, community };
      });
  };

  prisma.event.create = async ({ data }) => {
    const newEvent = {
      id: `mock-event-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      version: 0,
      ...data
    };
    mockEvents.push(newEvent);
    const community = mockCommunities.find((c) => c.id === newEvent.communityId);
    return { ...newEvent, community };
  };

  prisma.event.update = async ({ where, data }) => {
    const event = mockEvents.find((e) => e.id === where.id);
    if (!event) throw new Error('Event not found');
    Object.assign(event, data);
    const community = mockCommunities.find((c) => c.id === event.communityId);
    return { ...event, community };
  };

  prisma.event.updateMany = async ({ where, data }) => {
    const event = mockEvents.find((e) => e.id === where?.id);
    if (!event) return { count: 0 };
    if (where?.version !== undefined && (event.version || 0) !== where.version) {
      return { count: 0 };
    }
    if (data?.version?.increment) {
      event.version = (event.version || 0) + data.version.increment;
    }
    return { count: 1 };
  };

  prisma.eventRegistration.findUnique = async ({ where }) => {
    let reg = null;
    if (where.id) {
      reg = mockRegistrations.find((r) => r.id === where.id);
    } else if (where.eventId_userId) {
      reg = mockRegistrations.find(
        (r) => r.eventId === where.eventId_userId.eventId && r.userId === where.eventId_userId.userId
      );
    }
    if (!reg) return null;
    const event = mockEvents.find((e) => e.id === reg.eventId);
    const user = mockUsers.find((u) => u.id === reg.userId);
    const team = reg.teamId ? mockTeams.find((t) => t.id === reg.teamId) : null;
    return { ...reg, event, user, team };
  };

  prisma.eventRegistration.findMany = async ({ where }) => {
    return mockRegistrations
      .filter((r) => {
        if (where?.userId && r.userId !== where.userId) return false;
        if (where?.eventId && r.eventId !== where.eventId) return false;
        if (where?.status && r.status !== where.status) return false;
        return true;
      })
      .map((r) => {
        const event = mockEvents.find((e) => e.id === r.eventId);
        const user = mockUsers.find((u) => u.id === r.userId);
        const team = mockTeams.find((t) => t.id === r.teamId);
        return { ...r, event, user, team };
      });
  };

  prisma.eventRegistration.count = async ({ where }) => {
    return mockRegistrations.filter((r) => {
      if (where.eventId && r.eventId !== where.eventId) return false;
      if (where.status && r.status !== where.status) return false;
      return true;
    }).length;
  };

  prisma.eventRegistration.create = async ({ data }) => {
    const reg = {
      id: `reg-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      registeredAt: new Date(),
      status: data.status || 'REGISTERED',
      cancelledAt: null,
      teamId: data.teamId !== undefined ? data.teamId : null,
      ...data
    };
    mockRegistrations.push(reg);
    const event = mockEvents.find((e) => e.id === reg.eventId);
    const user = mockUsers.find((u) => u.id === reg.userId);
    return { ...reg, event, user };
  };

  prisma.eventRegistration.update = async ({ where, data }) => {
    const reg = mockRegistrations.find((r) => r.id === where.id);
    if (!reg) throw new Error('Registration not found');
    Object.assign(reg, data);
    const event = mockEvents.find((e) => e.id === reg.eventId);
    const user = mockUsers.find((u) => u.id === reg.userId);
    return { ...reg, event, user };
  };

  prisma.eventRegistration.updateMany = async ({ where, data }) => {
    let count = 0;
    mockRegistrations.forEach((r) => {
      if (where.teamId && r.teamId !== where.teamId) return;
      if (where.eventId && r.eventId !== where.eventId) return;
      if (where.userId && r.userId !== where.userId) return;
      if (where.status && r.status !== where.status) return;
      Object.assign(r, data);
      count++;
    });
    return { count };
  };

  prisma.team.findUnique = async ({ where, include }) => {
    const team = mockTeams.find((t) => (where.id && t.id === where.id) || (where.code && t.code === where.code));
    if (!team) return null;
    const event = mockEvents.find((e) => e.id === team.eventId);
    const leader = mockUsers.find((u) => u.id === team.leaderId);
    const members = mockTeamMembers
      .filter((m) => m.teamId === team.id)
      .map((m) => {
        const user = mockUsers.find((u) => u.id === m.userId);
        return { ...m, user };
      });
    const exceptionGranter = team.exceptionGrantedBy ? mockUsers.find((u) => u.id === team.exceptionGrantedBy) : null;
    return { ...team, event, leader, members, exceptionGranter };
  };

  prisma.team.findFirst = async ({ where }) => {
    const team = mockTeams.find((t) => {
      if (where.eventId && t.eventId !== where.eventId) return false;
      if (where.name && t.name.toLowerCase() !== where.name.toLowerCase()) return false;
      if (where.status && where.status.not && t.status === where.status.not) return false;
      return true;
    });
    if (!team) return null;
    const event = mockEvents.find((e) => e.id === team.eventId);
    const leader = mockUsers.find((u) => u.id === team.leaderId);
    const members = mockTeamMembers.filter((m) => m.teamId === team.id);
    return { ...team, event, leader, members };
  };

  prisma.team.findMany = async ({ where, include }) => {
    return mockTeams
      .filter((t) => {
        if (where?.eventId && t.eventId !== where.eventId) return false;
        if (where?.status && where.status.not && t.status === where.status.not) return false;
        if (where?.members?.some) {
          const hasMember = mockTeamMembers.some(
            (m) =>
              m.teamId === t.id &&
              m.userId === where.members.some.userId &&
              (!where.members.some.status || m.status === where.members.some.status)
          );
          if (!hasMember) return false;
        }
        return true;
      })
      .map((team) => {
        const event = mockEvents.find((e) => e.id === team.eventId);
        const leader = mockUsers.find((u) => u.id === team.leaderId);
        const members = mockTeamMembers
          .filter((m) => {
            if (m.teamId !== team.id) return false;
            if (include?.members?.where?.status && m.status !== include.members.where.status) return false;
            return true;
          })
          .map((m) => {
            const user = mockUsers.find((u) => u.id === m.userId);
            return { ...m, user };
          });
        const exceptionGranter = team.exceptionGrantedBy ? mockUsers.find((u) => u.id === team.exceptionGrantedBy) : null;
        return { ...team, event, leader, members, exceptionGranter };
      });
  };

  prisma.team.create = async ({ data }) => {
    const team = {
      id: `team-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      createdAt: new Date(),
      updatedAt: new Date(),
      isExceptionGranted: false,
      exceptionGrantedBy: null,
      exceptionGrantedAt: null,
      exceptionNotes: null,
      ...data
    };
    mockTeams.push(team);
    const event = mockEvents.find((e) => e.id === team.eventId);
    const leader = mockUsers.find((u) => u.id === team.leaderId);
    return { ...team, event, leader, members: [] };
  };

  prisma.team.update = async ({ where, data }) => {
    const team = mockTeams.find((t) => t.id === where.id);
    if (!team) throw new Error('Team not found');
    Object.assign(team, data, { updatedAt: new Date() });
    const event = mockEvents.find((e) => e.id === team.eventId);
    const leader = mockUsers.find((u) => u.id === team.leaderId);
    const members = mockTeamMembers
      .filter((m) => m.teamId === team.id)
      .map((m) => {
        const user = mockUsers.find((u) => u.id === m.userId);
        return { ...m, user };
      });
    const exceptionGranter = team.exceptionGrantedBy ? mockUsers.find((u) => u.id === team.exceptionGrantedBy) : null;
    return { ...team, event, leader, members, exceptionGranter };
  };

  prisma.teamMember.findUnique = async ({ where }) => {
    if (where.id) return mockTeamMembers.find((m) => m.id === where.id) || null;
    if (where.teamId_userId) {
      return (
        mockTeamMembers.find(
          (m) => m.teamId === where.teamId_userId.teamId && m.userId === where.teamId_userId.userId
        ) || null
      );
    }
    return null;
  };

  prisma.teamMember.findFirst = async ({ where }) => {
    return (
      mockTeamMembers.find((m) => {
        if (where.userId && m.userId !== where.userId) return false;
        if (where.teamId && where.teamId.not && m.teamId === where.teamId.not) return false;
        if (where.status) {
          if (where.status.in && !where.status.in.includes(m.status)) return false;
          if (typeof where.status === 'string' && m.status !== where.status) return false;
        }
        if (where.team) {
          const parentTeam = mockTeams.find((t) => t.id === m.teamId);
          if (!parentTeam) return false;
          if (where.team.eventId && parentTeam.eventId !== where.team.eventId) return false;
          if (where.team.status && where.team.status.not && parentTeam.status === where.team.status.not) return false;
        }
        return true;
      }) || null
    );
  };

  prisma.teamMember.findMany = async ({ where }) => {
    return mockTeamMembers
      .filter((m) => {
        if (where?.userId && m.userId !== where.userId) return false;
        if (where?.teamId && m.teamId !== where.teamId) return false;
        if (where?.status && m.status !== where.status) return false;
        if (where?.team?.status?.not) {
          const parentTeam = mockTeams.find((t) => t.id === m.teamId);
          if (parentTeam && parentTeam.status === where.team.status.not) return false;
        }
        return true;
      })
      .map((m) => {
        const team = mockTeams.find((t) => t.id === m.teamId);
        const event = team ? mockEvents.find((e) => e.id === team.eventId) : null;
        const leader = team ? mockUsers.find((u) => u.id === team.leaderId) : null;
        const user = mockUsers.find((u) => u.id === m.userId);
        return {
          ...m,
          user,
          team: team
            ? {
                ...team,
                event,
                leader,
                members: mockTeamMembers.filter((tm) => tm.teamId === team.id && tm.status === 'ACCEPTED')
              }
            : null
        };
      });
  };

  prisma.teamMember.create = async ({ data }) => {
    const member = {
      id: `member-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      invitedAt: new Date(),
      status: data.status || 'INVITED',
      joinedAt: data.joinedAt || null,
      ...data
    };
    mockTeamMembers.push(member);
    return member;
  };

  prisma.teamMember.update = async ({ where, data }) => {
    const member = mockTeamMembers.find((m) => m.id === where.id);
    if (!member) throw new Error('Team member not found');
    Object.assign(member, data);
    return member;
  };

  prisma.teamMember.updateMany = async ({ where, data }) => {
    let count = 0;
    mockTeamMembers.forEach((m) => {
      if (where.teamId && m.teamId !== where.teamId) return;
      if (where.userId && m.userId !== where.userId) return;
      if (where.status?.in && !where.status.in.includes(m.status)) return;
      Object.assign(m, data);
      count++;
    });
    return { count };
  };

  prisma.notification.create = async ({ data }) => {
    const notif = {
      id: `notif-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      createdAt: new Date(),
      isRead: false,
      ...data
    };
    mockNotifications.push(notif);
    return notif;
  };

  prisma.notification.createMany = async ({ data }) => {
    data.forEach((d) => {
      mockNotifications.push({
        id: `notif-${Date.now()}-${Math.random().toString(36).substring(7)}`,
        createdAt: new Date(),
        isRead: false,
        ...d
      });
    });
    return { count: data.length };
  };

  if (!prisma.attendance) prisma.attendance = {};
  prisma.attendance.findUnique = async ({ where }) => {
    if (where.id) {
      const att = mockAttendances.find((a) => a.id === where.id);
      if (!att) return null;
      const student = mockUsers.find((u) => u.id === att.userId);
      const marker = mockUsers.find((u) => u.id === att.markedBy);
      return { ...att, student, marker };
    }
    if (where.eventId_userId) {
      const att = mockAttendances.find(
        (a) => a.eventId === where.eventId_userId.eventId && a.userId === where.eventId_userId.userId
      );
      if (!att) return null;
      const student = mockUsers.find((u) => u.id === att.userId);
      const marker = mockUsers.find((u) => u.id === att.markedBy);
      return { ...att, student, marker };
    }
    return null;
  };

  prisma.attendance.findMany = async ({ where }) => {
    return mockAttendances
      .filter((a) => {
        if (where?.eventId && a.eventId !== where.eventId) return false;
        if (where?.userId && a.userId !== where.userId) return false;
        return true;
      })
      .map((a) => {
        const student = mockUsers.find((u) => u.id === a.userId);
        const marker = mockUsers.find((u) => u.id === a.markedBy);
        return { ...a, student, marker };
      });
  };

  prisma.attendance.create = async ({ data }) => {
    const existing = mockAttendances.find(
      (a) => a.eventId === data.eventId && a.userId === data.userId
    );
    if (existing) {
      const err = new Error('Unique constraint failed on attendance(eventId, userId)');
      err.code = 'P2002';
      throw err;
    }
    const newAtt = {
      id: `att-${mockAttendances.length + 1}`,
      eventId: data.eventId,
      userId: data.userId,
      status: data.status || 'PRESENT',
      markedAt: data.markedAt || new Date(),
      markedBy: data.markedBy
    };
    mockAttendances.push(newAtt);
    const student = mockUsers.find((u) => u.id === newAtt.userId);
    const marker = mockUsers.find((u) => u.id === newAtt.markedBy);
    return { ...newAtt, student, marker };
  };

  prisma.attendance.update = async ({ where, data }) => {
    const idx = mockAttendances.findIndex((a) => a.id === where.id);
    if (idx === -1) throw new Error('Attendance not found');
    mockAttendances[idx] = { ...mockAttendances[idx], ...data };
    const updated = mockAttendances[idx];
    const student = mockUsers.find((u) => u.id === updated.userId);
    const marker = mockUsers.find((u) => u.id === updated.markedBy);
    return { ...updated, student, marker };
  };

  prisma.$transaction = async (fn) => {
    return fn(prisma);
  };

  // Start HTTP server
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Tokens
  const adminToken = signAccessToken({ userId: '11111111-1111-1111-1111-111111111111', role: 'ADMIN' });
  const codingHeadToken = signAccessToken({ userId: '22222222-2222-2222-2222-222222222222', role: 'COMMUNITY_HEAD' });
  const culturalHeadToken = signAccessToken({ userId: '33333333-3333-3333-3333-333333333333', role: 'COMMUNITY_HEAD' });
  const aliceToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444441', role: 'STUDENT' }); // Alice (Leader)
  const bobToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444442', role: 'STUDENT' });   // Bob
  const charlieToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444443', role: 'STUDENT' }); // Charlie
  const daveToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444444', role: 'STUDENT' });    // Dave
  const eveToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444445', role: 'STUDENT' });     // Eve

  const teamEventId = 'eeee1111-1111-1111-1111-111111111111'; // Hackathon: cap 3, min 3, max 4
  const individualEventId = 'eeee2222-2222-2222-2222-222222222222'; // Solo coding
  const pastDeadlineEventId = 'eeee3333-3333-3333-3333-333333333333';
  const overlappingEventId = 'eeee4444-4444-4444-4444-444444444444';

  try {
    // ---------------------------------------------------------------------------
    // Test 1: Valid and invalid event team-size configurations
    // ---------------------------------------------------------------------------
    try {
      // 1a. INDIVIDUAL event with minTeamSize > 1 rejected
      const res1 = await fetch(`${baseUrl}/api/v1/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({
          title: 'Invalid Individual Event',
          description: 'Should fail validation',
          category: 'Technical',
          venue: 'Lab',
          startTime: '2028-11-20T10:00:00Z',
          endTime: '2028-11-20T12:00:00Z',
          capacity: 20,
          registrationDeadline: '2028-11-19T23:59:59Z',
          participationType: 'INDIVIDUAL',
          minTeamSize: 2,
          maxTeamSize: 2
        })
      });
      assert.strictEqual(res1.status, 400, 'INDIVIDUAL event with minTeamSize > 1 must be rejected');

      // 1b. TEAM event with minTeamSize < 2 rejected
      const res2 = await fetch(`${baseUrl}/api/v1/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({
          title: 'Invalid Team Event',
          description: 'Should fail validation',
          category: 'Technical',
          venue: 'Lab',
          startTime: '2028-11-20T10:00:00Z',
          endTime: '2028-11-20T12:00:00Z',
          capacity: 20,
          registrationDeadline: '2028-11-19T23:59:59Z',
          participationType: 'TEAM',
          minTeamSize: 1,
          maxTeamSize: 4
        })
      });
      assert.strictEqual(res2.status, 400, 'TEAM event with minTeamSize < 2 must be rejected');

      // 1c. TEAM event with maxTeamSize < minTeamSize rejected
      const res3 = await fetch(`${baseUrl}/api/v1/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({
          title: 'Invalid Team Event 2',
          description: 'Should fail validation',
          category: 'Technical',
          venue: 'Lab',
          startTime: '2028-11-20T10:00:00Z',
          endTime: '2028-11-20T12:00:00Z',
          capacity: 20,
          registrationDeadline: '2028-11-19T23:59:59Z',
          participationType: 'TEAM',
          minTeamSize: 4,
          maxTeamSize: 2
        })
      });
      assert.strictEqual(res3.status, 400, 'TEAM event with maxTeamSize < minTeamSize must be rejected');

      // 1d. Valid TEAM event accepted
      const res4 = await fetch(`${baseUrl}/api/v1/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({
          title: 'Valid Team Event',
          description: 'Correct validation',
          category: 'Technical',
          venue: 'Lab',
          startTime: '2028-11-20T10:00:00Z',
          endTime: '2028-11-20T12:00:00Z',
          capacity: 20,
          registrationDeadline: '2028-11-19T23:59:59Z',
          participationType: 'TEAM',
          minTeamSize: 2,
          maxTeamSize: 4
        })
      });
      assert.strictEqual(res4.status, 201, 'Valid TEAM event configuration must return 201');
      recordPass('Scenario 1: Valid and invalid event team-size configurations enforced');
    } catch (err) {
      recordFail('Scenario 1: Valid and invalid event team-size configurations', err);
    }

    // ---------------------------------------------------------------------------
    // Test 2: Individual registration regression behavior
    // ---------------------------------------------------------------------------
    try {
      // 2a. Individual registration on INDIVIDUAL event succeeds
      const resInd = await fetch(`${baseUrl}/api/v1/events/${individualEventId}/register`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.strictEqual(resInd.status, 201, 'Individual event allows direct student registration');

      // 2b. Individual registration on TEAM-only event is rejected (400 PARTICIPATION_TYPE_MISMATCH)
      const resTeam = await fetch(`${baseUrl}/api/v1/events/${teamEventId}/register`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${bobToken}` }
      });
      const teamBody = await resTeam.json();
      assert.strictEqual(resTeam.status, 400, 'TEAM-only event rejects direct individual registration');
      assert.strictEqual(teamBody.error.code, 'PARTICIPATION_TYPE_MISMATCH');
      recordPass('Scenario 2: Individual registration regression behavior verified');
    } catch (err) {
      recordFail('Scenario 2: Individual registration regression behavior', err);
    }

    // ---------------------------------------------------------------------------
    // Test 3: Team creation and leader registration
    // ---------------------------------------------------------------------------
    let createdTeamId;
    let teamCode;
    try {
      // Alice creates team 'CyberKnights' for Hackathon (min 3, max 4)
      const resCreate = await fetch(`${baseUrl}/api/v1/events/${teamEventId}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({
          name: 'CyberKnights'
        })
      });
      const body = await resCreate.json();
      assert.strictEqual(resCreate.status, 201, 'Team creation returns 201 Created');
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.name, 'CyberKnights');
      assert.strictEqual(body.data.status, 'FORMING', 'Team with minTeamSize 3 starts in FORMING');
      assert.strictEqual(body.data.leaderId, '44444444-4444-4444-4444-444444444441');
      assert.ok(body.data.code && body.data.code.length === 6, 'Unique 6-char team code generated');

      createdTeamId = body.data.id;
      teamCode = body.data.code;

      // Check leader is registered in event_registrations with teamId
      const leaderReg = mockRegistrations.find(
        (r) => r.eventId === teamEventId && r.userId === '44444444-4444-4444-4444-444444444441' && r.status === 'REGISTERED'
      );
      assert.ok(leaderReg, 'Leader registration automatically created in event_registrations');
      assert.strictEqual(leaderReg.teamId, createdTeamId, 'Leader registration linked to created teamId');

      // Check leader is an ACCEPTED member
      const leaderMember = mockTeamMembers.find(
        (m) => m.teamId === createdTeamId && m.userId === '44444444-4444-4444-4444-444444444441'
      );
      assert.ok(leaderMember, 'Leader recorded in team_members');
      assert.strictEqual(leaderMember.role, 'LEADER');
      assert.strictEqual(leaderMember.status, 'ACCEPTED');

      recordPass('Scenario 3: Team creation, code generation, and leader registration verified');
    } catch (err) {
      recordFail('Scenario 3: Team creation and leader registration', err);
    }

    // ---------------------------------------------------------------------------
    // Test 4: Invitation to non-existent, inactive, or non-student account
    // ---------------------------------------------------------------------------
    try {
      // 4a. Non-existent email
      const resNonExistent = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ email: 'ghost@college.edu' })
      });
      assert.strictEqual(resNonExistent.status, 400, 'Non-existent invitee rejected with 400');

      // 4b. Inactive student
      const resInactive = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ email: 'inactive@college.edu' })
      });
      assert.strictEqual(resInactive.status, 400, 'Inactive student invitee rejected with 400');

      // 4c. Non-student account (e.g. Community Head)
      const resNonStudent = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ email: 'coding.head@college.edu' })
      });
      assert.strictEqual(resNonStudent.status, 400, 'Non-student account invitee rejected with 400');

      recordPass('Scenario 4: Invalid, inactive, and non-student invitations properly rejected');
    } catch (err) {
      recordFail('Scenario 4: Invalid invitee checks', err);
    }

    // ---------------------------------------------------------------------------
    // Test 5: Duplicate and cross-team invitations
    // ---------------------------------------------------------------------------
    try {
      // 5a. Alice invites Bob successfully
      const resInviteBob = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ email: 'bob@college.edu' })
      });
      assert.strictEqual(resInviteBob.status, 200, 'Valid student Bob invitation accepted');

      // 5b. Alice invites Bob again (duplicate in same team)
      const resDupInvite = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ email: 'bob@college.edu' })
      });
      assert.strictEqual(resDupInvite.status, 409, 'Duplicate invitation to same student rejected with 409');

      // 5c. Charlie creates a second team 'RoboSquad' for same event
      const resTeam2 = await fetch(`${baseUrl}/api/v1/events/${teamEventId}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${charlieToken}` },
        body: JSON.stringify({ name: 'RoboSquad' })
      });
      assert.strictEqual(resTeam2.status, 201);
      const team2Id = (await resTeam2.json()).data.id;

      // 5d. Charlie tries to invite Bob (who is already invited to Alice's team)
      const resCrossInvite = await fetch(`${baseUrl}/api/v1/teams/${team2Id}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${charlieToken}` },
        body: JSON.stringify({ email: 'bob@college.edu' })
      });
      assert.strictEqual(resCrossInvite.status, 409, 'Cross-team invitation to already invited student rejected with 409');

      // Charlie disbands RoboSquad to free his registration for subsequent tests
      await fetch(`${baseUrl}/api/v1/teams/${team2Id}/disband`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${charlieToken}` }
      });

      recordPass('Scenario 5: Duplicate and cross-team invitations rejected with 409');
    } catch (err) {
      recordFail('Scenario 5: Duplicate and cross-team invitations', err);
    }

    // ---------------------------------------------------------------------------
    // Test 6: Accepting and declining invitations
    // ---------------------------------------------------------------------------
    try {
      // Alice invites Dave to CyberKnights
      await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ email: 'dave@college.edu' })
      });

      // 6a. Dave declines invitation
      const resDecline = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/decline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${daveToken}` }
      });
      assert.strictEqual(resDecline.status, 200, 'Dave declines invitation successfully');
      const daveMember = mockTeamMembers.find((m) => m.teamId === createdTeamId && m.userId === '44444444-4444-4444-4444-444444444444');
      assert.strictEqual(daveMember.status, 'DECLINED', 'Dave membership is DECLINED');
      const daveReg = mockRegistrations.find((r) => r.eventId === teamEventId && r.userId === '44444444-4444-4444-4444-444444444444');
      assert.strictEqual(daveReg, undefined, 'Declining invitation creates NO registration (zero seats consumed)');

      // 6b. Bob accepts invitation
      const resAccept = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${bobToken}` }
      });
      assert.strictEqual(resAccept.status, 200, 'Bob accepts invitation successfully');
      const bobMember = mockTeamMembers.find((m) => m.teamId === createdTeamId && m.userId === '44444444-4444-4444-4444-444444444442');
      assert.strictEqual(bobMember.status, 'ACCEPTED', 'Bob membership is ACCEPTED');
      const bobReg = mockRegistrations.find(
        (r) => r.eventId === teamEventId && r.userId === '44444444-4444-4444-4444-444444444442' && r.status === 'REGISTERED'
      );
      assert.ok(bobReg, 'Accepting invitation creates REGISTERED record in event_registrations (claims 1 seat)');
      assert.strictEqual(bobReg.teamId, createdTeamId, 'Registration linked to team');

      recordPass('Scenario 6: Accepting and declining invitations properly managed (capacity & registration)');
    } catch (err) {
      recordFail('Scenario 6: Accepting and declining invitations', err);
    }

    // ---------------------------------------------------------------------------
    // Test 7: Capacity enforcement and concurrent acceptance
    // ---------------------------------------------------------------------------
    try {
      // Event capacity is 3. Currently active: Alice (1), Bob (1). Available: 1 seat.
      // Alice invites Charlie and Eve.
      await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ email: 'charlie@college.edu' })
      });
      await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ email: 'eve@college.edu' })
      });

      // Pending invitations consume ZERO seats: Active count is still 2 out of 3
      const activeCount = mockRegistrations.filter((r) => r.eventId === teamEventId && r.status === 'REGISTERED').length;
      assert.strictEqual(activeCount, 2, 'Pending invitations consume zero seats');

      // Charlie accepts: capacity reaches 3 (Full)
      const resCharlieAccept = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${charlieToken}` }
      });
      assert.strictEqual(resCharlieAccept.status, 200, 'Charlie acceptance takes final seat');

      // Eve attempts to accept when capacity is full -> rejected 409 CAPACITY_REACHED
      const resEveAccept = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${eveToken}` }
      });
      const eveBody = await resEveAccept.json();
      assert.strictEqual(resEveAccept.status, 409, 'Acceptance when capacity is full rejected with 409');
      assert.strictEqual(eveBody.error.code, 'CAPACITY_REACHED');

      recordPass('Scenario 7: Capacity limit enforced upon acceptance (pending invites consume 0 seats)');
    } catch (err) {
      recordFail('Scenario 7: Capacity enforcement and concurrent acceptance', err);
    }

    // ---------------------------------------------------------------------------
    // Test 8: Registration deadline and time-conflict checks
    // ---------------------------------------------------------------------------
    try {
      // 8a. Past deadline team creation rejected
      const resPastDeadline = await fetch(`${baseUrl}/api/v1/events/${pastDeadlineEventId}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${daveToken}` },
        body: JSON.stringify({ name: 'LateTeam' })
      });
      assert.strictEqual(resPastDeadline.status, 400, 'Registration after deadline rejected with 400 REGISTRATION_CLOSED');

      // 8b. Time conflict check:
      // Alice is registered for Hackathon (2028-10-15 10:00 - 18:00).
      // Attempting to create team for Overlapping Event (2028-10-15 12:00 - 14:00) rejected with 409
      const resConflict = await fetch(`${baseUrl}/api/v1/events/${overlappingEventId}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ name: 'ConflictTeam' })
      });
      const conflictBody = await resConflict.json();
      assert.strictEqual(resConflict.status, 409, 'Registration with overlapping event rejected with 409');
      assert.strictEqual(conflictBody.error.code, 'EVENT_TIME_CONFLICT');

      recordPass('Scenario 8: Registration deadline and event time-conflict checks verified');
    } catch (err) {
      recordFail('Scenario 8: Registration deadline and time-conflict checks', err);
    }

    // ---------------------------------------------------------------------------
    // Test 9: Minimum and maximum team sizes & status promotion
    // ---------------------------------------------------------------------------
    try {
      // Current CyberKnights accepted: Alice, Bob, Charlie (3 members).
      // Hackathon minTeamSize is 3. Since accepted count (3) >= minTeamSize (3),
      // team status should have transitioned to CONFIRMED!
      const teamDetails = await prisma.team.findUnique({ where: { id: createdTeamId } });
      assert.strictEqual(teamDetails.status, 'CONFIRMED', 'Team promoted to CONFIRMED when reaching minTeamSize');

      // Try inviting more than maxTeamSize (max is 4, currently 3 accepted + 1 invited Eve = 4)
      const resMaxExceeded = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ email: 'dave@college.edu' })
      });
      assert.strictEqual(resMaxExceeded.status, 400, 'Inviting beyond maxTeamSize rejected with 400');

      recordPass('Scenario 9: Minimum and maximum team sizes enforced and team status promoted to CONFIRMED');
    } catch (err) {
      recordFail('Scenario 9: Minimum and maximum team sizes', err);
    }

    // ---------------------------------------------------------------------------
    // Test 10: Authorized and unauthorized Society Head exception requests
    // ---------------------------------------------------------------------------
    try {
      // Create an incomplete team with 1 member (Dave) for a new event with minTeamSize 3
      const newEvent = {
        id: 'eeee5555-5555-5555-5555-555555555555',
        communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa', // Coding Society
        createdBy: '22222222-2222-2222-2222-222222222222',
        title: 'Algorithms Sprint',
        description: 'Team contest',
        category: 'Technical',
        venue: 'Lab 2',
        startTime: new Date('2028-11-25T10:00:00Z'),
        endTime: new Date('2028-11-25T12:00:00Z'),
        capacity: 20,
        version: 0,
        registrationDeadline: new Date('2028-11-24T23:59:59Z'),
        status: 'PUBLISHED',
        participationType: 'TEAM',
        minTeamSize: 3,
        maxTeamSize: 5,
        isCertificateEnabled: true
      };
      mockEvents.push(newEvent);

      const resDaveTeam = await fetch(`${baseUrl}/api/v1/events/${newEvent.id}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${daveToken}` },
        body: JSON.stringify({ name: 'SoloSprint' })
      });
      assert.strictEqual(resDaveTeam.status, 201);
      const daveTeamId = (await resDaveTeam.json()).data.id;

      // Check team starts in FORMING
      const daveTeamBefore = await prisma.team.findUnique({ where: { id: daveTeamId } });
      assert.strictEqual(daveTeamBefore.status, 'FORMING');

      // 10a. Student cannot grant exception -> 403 Forbidden
      const resStudentExc = await fetch(`${baseUrl}/api/v1/teams/${daveTeamId}/exception`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ notes: 'Self approval' })
      });
      assert.strictEqual(resStudentExc.status, 403, 'Student cannot grant incomplete-team exception');

      // 10b. Community Head of ANOTHER community (Cultural Society Head) cannot grant exception -> 403 Forbidden
      const resWrongHead = await fetch(`${baseUrl}/api/v1/teams/${daveTeamId}/exception`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${culturalHeadToken}` },
        body: JSON.stringify({ notes: 'Cross-society exception' })
      });
      assert.strictEqual(resWrongHead.status, 403, 'Unauthorized Community Head cannot grant exception for other society');

      // 10c. Authorized Community Head of Coding Society grants exception -> 200 OK & promotes to CONFIRMED
      const resAuthorizedHead = await fetch(`${baseUrl}/api/v1/teams/${daveTeamId}/exception`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({ notes: 'Special allowance approved by faculty' })
      });
      assert.strictEqual(resAuthorizedHead.status, 200, 'Authorized Community Head grants exception');
      const daveTeamAfter = await prisma.team.findUnique({ where: { id: daveTeamId } });
      assert.strictEqual(daveTeamAfter.isExceptionGranted, true);
      assert.strictEqual(daveTeamAfter.exceptionGrantedBy, '22222222-2222-2222-2222-222222222222');
      assert.strictEqual(daveTeamAfter.status, 'CONFIRMED', 'Exception promotes incomplete team to CONFIRMED');

      recordPass('Scenario 10: Society Head exception RBAC and team promotion verified');
    } catch (err) {
      recordFail('Scenario 10: Society Head exception authorization', err);
    }

    // ---------------------------------------------------------------------------
    // Test 11: Withdrawal and disbandment (registration history and seat release)
    // ---------------------------------------------------------------------------
    try {
      // 11a. Charlie withdraws from CyberKnights
      const resWithdraw = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/withdraw`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${charlieToken}` }
      });
      assert.strictEqual(resWithdraw.status, 200, 'Charlie withdraws successfully');

      // Check Charlie registration is CANCELLED (history preserved)
      const charlieReg = mockRegistrations.find(
        (r) => r.eventId === teamEventId && r.userId === '44444444-4444-4444-4444-444444444443'
      );
      assert.strictEqual(charlieReg.status, 'CANCELLED', 'Withdrawn member registration is CANCELLED (history preserved)');
      assert.ok(charlieReg.cancelledAt, 'Cancellation timestamp recorded');

      // Check seat was released: Active count reduced from 3 to 2
      const activeAfterWithdraw = mockRegistrations.filter((r) => r.eventId === teamEventId && r.status === 'REGISTERED').length;
      assert.strictEqual(activeAfterWithdraw, 2, 'Seat released upon member withdrawal');

      // Since CyberKnights now has 2 accepted members (Alice, Bob) and minTeamSize is 3 (without exception),
      // team status reverts to FORMING!
      const teamAfterWithdraw = await prisma.team.findUnique({ where: { id: createdTeamId } });
      assert.strictEqual(teamAfterWithdraw.status, 'FORMING', 'Team status reverts to FORMING when falling below minTeamSize');

      // 11b. Alice (Leader) disbands CyberKnights
      const resDisband = await fetch(`${baseUrl}/api/v1/teams/${createdTeamId}/disband`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.strictEqual(resDisband.status, 200, 'Leader disbands team successfully');

      const teamAfterDisband = await prisma.team.findUnique({ where: { id: createdTeamId } });
      assert.strictEqual(teamAfterDisband.status, 'CANCELLED', 'Team status is CANCELLED');

      // All team registrations cancelled
      const activeRegsForTeam = mockRegistrations.filter(
        (r) => r.teamId === createdTeamId && r.status === 'REGISTERED'
      );
      assert.strictEqual(activeRegsForTeam.length, 0, 'All team registrations soft-cancelled upon disbandment');

      recordPass('Scenario 11: Withdrawal, disbandment, history preservation, and seat release verified');
    } catch (err) {
      recordFail('Scenario 11: Withdrawal and disbandment', err);
    }

    // ---------------------------------------------------------------------------
    // Test 12: Student list endpoints: /my-teams and /my-invitations
    // ---------------------------------------------------------------------------
    try {
      // Alice checks /my-teams
      const resMyTeams = await fetch(`${baseUrl}/api/v1/teams/my-teams`, {
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.strictEqual(resMyTeams.status, 200);
      const myTeamsData = (await resMyTeams.json()).data;
      assert.ok(Array.isArray(myTeamsData), 'my-teams returns an array');

      // Check /my-invitations
      const resMyInv = await fetch(`${baseUrl}/api/v1/teams/my-invitations`, {
        headers: { Authorization: `Bearer ${bobToken}` }
      });
      assert.strictEqual(resMyInv.status, 200);
      const myInvData = (await resMyInv.json()).data;
      assert.ok(Array.isArray(myInvData), 'my-invitations returns an array');

      recordPass('Scenario 12: Student teams and invitations listing endpoints verified');
    } catch (err) {
      recordFail('Scenario 12: Student list endpoints', err);
    }

    // ---------------------------------------------------------------------------
    // Test 13: Protection of private team join codes (Fix A)
    // ---------------------------------------------------------------------------
    try {
      const codeProtectEvent = {
        id: 'eeee6666-6666-6666-6666-666666666666',
        communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa', // Coding Society
        createdBy: '22222222-2222-2222-2222-222222222222',
        title: 'Secret Join Code Challenge',
        description: 'Verify private join code protection',
        category: 'Technical',
        venue: 'Lab 4',
        startTime: new Date('2028-12-01T10:00:00Z'),
        endTime: new Date('2028-12-01T18:00:00Z'),
        capacity: 20,
        version: 0,
        registrationDeadline: new Date('2028-11-30T23:59:59Z'),
        status: 'PUBLISHED',
        participationType: 'TEAM',
        minTeamSize: 2,
        maxTeamSize: 4,
        isCertificateEnabled: true
      };
      mockEvents.push(codeProtectEvent);

      // Alice creates team 'CodeGuardians'
      const resCreateProtect = await fetch(`${baseUrl}/api/v1/events/${codeProtectEvent.id}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ name: 'CodeGuardians' })
      });
      assert.strictEqual(resCreateProtect.status, 201);
      const protectTeamData = (await resCreateProtect.json()).data;
      const protectTeamId = protectTeamData.id;
      const expectedCode = protectTeamData.code;
      assert.ok(expectedCode, 'Join code returned on creation to leader');

      // Alice invites Bob and Bob accepts
      await fetch(`${baseUrl}/api/v1/teams/${protectTeamId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ email: 'bob@college.edu' })
      });
      await fetch(`${baseUrl}/api/v1/teams/${protectTeamId}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${bobToken}` }
      });

      // 13a. Non-member student Charlie calls GET /api/v1/teams/:teamId -> code is undefined
      const resCharlieGet = await fetch(`${baseUrl}/api/v1/teams/${protectTeamId}`, {
        headers: { Authorization: `Bearer ${charlieToken}` }
      });
      assert.strictEqual(resCharlieGet.status, 200);
      const charlieData = (await resCharlieGet.json()).data;
      assert.strictEqual(charlieData.code, undefined, 'Non-member student must not receive join code on team details');
      assert.strictEqual(charlieData.name, 'CodeGuardians', 'Team details remain accessible');

      // 13b. Unassigned Community Head (Cultural Head) calls GET /api/v1/teams/:teamId -> code is undefined
      const resCulturalHeadGet = await fetch(`${baseUrl}/api/v1/teams/${protectTeamId}`, {
        headers: { Authorization: `Bearer ${culturalHeadToken}` }
      });
      assert.strictEqual(resCulturalHeadGet.status, 200);
      const cultHeadData = (await resCulturalHeadGet.json()).data;
      assert.strictEqual(cultHeadData.code, undefined, 'Community Head of another community must not receive join code');

      // 13c. Team Leader Alice calls GET /api/v1/teams/:teamId -> receives join code
      const resAliceGet = await fetch(`${baseUrl}/api/v1/teams/${protectTeamId}`, {
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.strictEqual(resAliceGet.status, 200);
      const aliceData = (await resAliceGet.json()).data;
      assert.strictEqual(aliceData.code, expectedCode, 'Team leader must receive join code');

      // 13d. Accepted member Bob calls GET /api/v1/teams/:teamId -> receives join code
      const resBobGet = await fetch(`${baseUrl}/api/v1/teams/${protectTeamId}`, {
        headers: { Authorization: `Bearer ${bobToken}` }
      });
      assert.strictEqual(resBobGet.status, 200);
      const bobData = (await resBobGet.json()).data;
      assert.strictEqual(bobData.code, expectedCode, 'Accepted member must receive join code');

      // 13e. Assigned Community Head (Coding Head) calls GET /api/v1/teams/:teamId -> receives join code
      const resCodingHeadGet = await fetch(`${baseUrl}/api/v1/teams/${protectTeamId}`, {
        headers: { Authorization: `Bearer ${codingHeadToken}` }
      });
      assert.strictEqual(resCodingHeadGet.status, 200);
      const codingHeadData = (await resCodingHeadGet.json()).data;
      assert.strictEqual(codingHeadData.code, expectedCode, 'Assigned Community Head must receive join code');

      // 13f. System Admin calls GET /api/v1/teams/:teamId -> receives join code
      const resAdminGet = await fetch(`${baseUrl}/api/v1/teams/${protectTeamId}`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.strictEqual(resAdminGet.status, 200);
      const adminData = (await resAdminGet.json()).data;
      assert.strictEqual(adminData.code, expectedCode, 'System Admin must receive join code');

      // 13g. Non-member Charlie calls GET /api/v1/events/:eventId/teams -> all teams have code: undefined
      const resEventTeamsCharlie = await fetch(`${baseUrl}/api/v1/events/${codeProtectEvent.id}/teams`, {
        headers: { Authorization: `Bearer ${charlieToken}` }
      });
      assert.strictEqual(resEventTeamsCharlie.status, 200);
      const charlieEventTeams = (await resEventTeamsCharlie.json()).data;
      assert.ok(charlieEventTeams.length > 0);
      assert.strictEqual(charlieEventTeams[0].code, undefined, 'Non-member student must not receive join codes in event team list');

      // 13h. Unassigned Cultural Head calls GET /api/v1/events/:eventId/teams -> all teams have code: undefined
      const resEventTeamsCultHead = await fetch(`${baseUrl}/api/v1/events/${codeProtectEvent.id}/teams`, {
        headers: { Authorization: `Bearer ${culturalHeadToken}` }
      });
      assert.strictEqual(resEventTeamsCultHead.status, 200);
      const cultHeadEventTeams = (await resEventTeamsCultHead.json()).data;
      assert.strictEqual(cultHeadEventTeams[0].code, undefined, 'Unassigned Community Head must not receive join codes in event team list');

      // 13i. Assigned Coding Head calls GET /api/v1/events/:eventId/teams -> receives join code
      const resEventTeamsCodingHead = await fetch(`${baseUrl}/api/v1/events/${codeProtectEvent.id}/teams`, {
        headers: { Authorization: `Bearer ${codingHeadToken}` }
      });
      assert.strictEqual(resEventTeamsCodingHead.status, 200);
      const codingHeadEventTeams = (await resEventTeamsCodingHead.json()).data;
      assert.strictEqual(codingHeadEventTeams[0].code, expectedCode, 'Assigned Community Head can see join code in event team list');

      // 13j. Team leader Alice calls GET /api/v1/events/:eventId/teams -> sees her team join code
      const resEventTeamsAlice = await fetch(`${baseUrl}/api/v1/events/${codeProtectEvent.id}/teams`, {
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.strictEqual(resEventTeamsAlice.status, 200);
      const aliceEventTeams = (await resEventTeamsAlice.json()).data;
      assert.strictEqual(aliceEventTeams[0].code, expectedCode, 'Team leader can see her team join code in event team list');

      // 13k. Team Leader Alice attempts to join her own team via code -> 409 Conflict
      const resAliceJoinSelf = await fetch(`${baseUrl}/api/v1/teams/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aliceToken}` },
        body: JSON.stringify({ code: expectedCode })
      });
      assert.strictEqual(resAliceJoinSelf.status, 409, 'Team leader must not be permitted to join their own team');
      const aliceJoinErr = await resAliceJoinSelf.json();
      assert.strictEqual(aliceJoinErr.error.code, 'ALREADY_MEMBER');
      assert.ok(aliceJoinErr.error.message.includes('leader of this team'), 'Error must inform leader they already lead this team');

      // 13l. Accepted member Bob attempts to rejoin the team via code -> 409 Conflict
      const resBobJoinRejoin = await fetch(`${baseUrl}/api/v1/teams/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bobToken}` },
        body: JSON.stringify({ code: expectedCode })
      });
      assert.strictEqual(resBobJoinRejoin.status, 409, 'Accepted member must not be permitted to rejoin the same team');
      const bobJoinErr = await resBobJoinRejoin.json();
      assert.strictEqual(bobJoinErr.error.code, 'ALREADY_MEMBER');

      recordPass('Scenario 13: Protection of private team join codes on detail and listing endpoints verified');
    } catch (err) {
      recordFail('Scenario 13: Protection of private team join codes', err);
    }

    // ---------------------------------------------------------------------------
    // Test 14: Require CONFIRMED team status for attendance marking (Fix B)
    // ---------------------------------------------------------------------------
    try {
      const attendanceEvent = {
        id: 'eeee7777-7777-7777-7777-777777777777',
        communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa', // Coding Society
        createdBy: '22222222-2222-2222-2222-222222222222',
        title: 'Team Attendance Gating Showcase',
        description: 'Verify attendance requires confirmed teams',
        category: 'Technical',
        venue: 'Hall B',
        startTime: new Date('2028-12-05T09:00:00Z'),
        endTime: new Date('2028-12-05T17:00:00Z'),
        capacity: 30,
        version: 0,
        registrationDeadline: new Date('2028-12-04T23:59:59Z'),
        status: 'PUBLISHED',
        participationType: 'BOTH',
        minTeamSize: 2,
        maxTeamSize: 4,
        isCertificateEnabled: true
      };
      mockEvents.push(attendanceEvent);

      // 14a. Unconfirmed FORMING team rejected
      // Eve creates team 'IncompleteSquad' (minTeamSize 2, Eve has 1 accepted member -> status FORMING)
      const resCreateForming = await fetch(`${baseUrl}/api/v1/events/${attendanceEvent.id}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${eveToken}` },
        body: JSON.stringify({ name: 'IncompleteSquad' })
      });
      assert.strictEqual(resCreateForming.status, 201);
      const formingTeamData = (await resCreateForming.json()).data;
      assert.strictEqual(formingTeamData.status, 'FORMING');

      // Coding Head attempts to verify attendance for Eve -> rejected 400 TEAM_NOT_CONFIRMED
      const resAttForming = await fetch(`${baseUrl}/api/v1/events/${attendanceEvent.id}/attendance/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({ studentId: '44444444-4444-4444-4444-444444444445' }) // Eve
      });
      const attFormingBody = await resAttForming.json();
      assert.strictEqual(resAttForming.status, 400, 'Unconfirmed FORMING team attendance must be rejected');
      assert.strictEqual(attFormingBody.error.code, 'TEAM_NOT_CONFIRMED');

      // 14b. Normally confirmed team accepted
      // Eve invites Dave, Dave accepts -> team reaches minTeamSize 2 and promotes to CONFIRMED
      await fetch(`${baseUrl}/api/v1/teams/${formingTeamData.id}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${eveToken}` },
        body: JSON.stringify({ email: 'dave@college.edu' })
      });
      await fetch(`${baseUrl}/api/v1/teams/${formingTeamData.id}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${daveToken}` }
      });
      const confirmedTeam = await prisma.team.findUnique({ where: { id: formingTeamData.id } });
      assert.strictEqual(confirmedTeam.status, 'CONFIRMED', 'Team promoted to CONFIRMED');

      // Now Coding Head marks attendance for Eve -> succeeds 200 OK
      const resAttConfirmed = await fetch(`${baseUrl}/api/v1/events/${attendanceEvent.id}/attendance/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({ studentId: '44444444-4444-4444-4444-444444444445' }) // Eve
      });
      const attConfirmedBody = await resAttConfirmed.json();
      assert.strictEqual(resAttConfirmed.status, 200, 'Confirmed team member attendance must be accepted');
      assert.strictEqual(attConfirmedBody.success, true);
      assert.strictEqual(attConfirmedBody.data.status, 'PRESENT');

      // 14c. Valid exception-confirmed team accepted
      // Charlie creates team 'SoloException' (minTeamSize 2, only 1 member -> FORMING)
      const resCreateSolo = await fetch(`${baseUrl}/api/v1/events/${attendanceEvent.id}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${charlieToken}` },
        body: JSON.stringify({ name: 'SoloException' })
      });
      assert.strictEqual(resCreateSolo.status, 201);
      const soloTeamId = (await resCreateSolo.json()).data.id;

      // Coding Head grants exception -> status becomes CONFIRMED with isExceptionGranted: true
      const resGrant = await fetch(`${baseUrl}/api/v1/teams/${soloTeamId}/exception`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({ notes: 'Exception granted for attendance test' })
      });
      assert.strictEqual(resGrant.status, 200);

      // Now Coding Head marks attendance for Charlie -> succeeds 200 OK
      const resAttException = await fetch(`${baseUrl}/api/v1/events/${attendanceEvent.id}/attendance/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({ studentId: '44444444-4444-4444-4444-444444444443' }) // Charlie
      });
      assert.strictEqual(resAttException.status, 200, 'Exception-confirmed team member attendance must be accepted');

      // 14d. Existing individual registration (teamId = null) unaffected
      // Alice registers individually for attendanceEvent (participationType BOTH allows individual registration)
      const resAliceIndReg = await fetch(`${baseUrl}/api/v1/events/${attendanceEvent.id}/register`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.strictEqual(resAliceIndReg.status, 201);
      const aliceRegRow = mockRegistrations.find(
        (r) => r.eventId === attendanceEvent.id && r.userId === '44444444-4444-4444-4444-444444444441'
      );
      assert.strictEqual(aliceRegRow.teamId, null, 'Individual registration has teamId = null');

      // Coding Head marks attendance for Alice -> succeeds 200 OK without team-confirmation restriction
      const resAttAliceInd = await fetch(`${baseUrl}/api/v1/events/${attendanceEvent.id}/attendance/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({ studentId: '44444444-4444-4444-4444-444444444441' }) // Alice
      });
      assert.strictEqual(resAttAliceInd.status, 200, 'Individual registration attendance must succeed unaffected');

      recordPass('Scenario 14: Require CONFIRMED team status for attendance marking verified');
    } catch (err) {
      recordFail('Scenario 14: Require CONFIRMED team status for attendance', err);
    }

    // ---------------------------------------------------------------------------
    // Test 15: Safe validation of event edits when active teams exist (Fix C)
    // ---------------------------------------------------------------------------
    try {
      const editEvent = {
        id: 'eeee8888-8888-8888-8888-888888888888',
        communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa', // Coding Society
        createdBy: '22222222-2222-2222-2222-222222222222',
        title: 'Editable Team Challenge',
        description: 'Verify event edit safety when active teams exist',
        category: 'Technical',
        venue: 'Lab 5',
        startTime: new Date('2028-12-10T10:00:00Z'),
        endTime: new Date('2028-12-10T16:00:00Z'),
        capacity: 20,
        version: 0,
        registrationDeadline: new Date('2028-12-09T23:59:59Z'),
        status: 'PUBLISHED',
        participationType: 'TEAM',
        minTeamSize: 2,
        maxTeamSize: 4,
        isCertificateEnabled: true
      };
      mockEvents.push(editEvent);

      // Create an active team 'ActiveSquad' with Bob (leader), Charlie, and Dave (3 accepted members)
      const resCreateActiveSquad = await fetch(`${baseUrl}/api/v1/events/${editEvent.id}/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bobToken}` },
        body: JSON.stringify({ name: 'ActiveSquad' })
      });
      assert.strictEqual(resCreateActiveSquad.status, 201);
      const activeSquadId = (await resCreateActiveSquad.json()).data.id;

      await fetch(`${baseUrl}/api/v1/teams/${activeSquadId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bobToken}` },
        body: JSON.stringify({ email: 'charlie@college.edu' })
      });
      await fetch(`${baseUrl}/api/v1/teams/${activeSquadId}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${charlieToken}` }
      });

      await fetch(`${baseUrl}/api/v1/teams/${activeSquadId}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bobToken}` },
        body: JSON.stringify({ email: 'dave@college.edu' })
      });
      await fetch(`${baseUrl}/api/v1/teams/${activeSquadId}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${daveToken}` }
      });
      // ActiveSquad now has 3 accepted members and status CONFIRMED

      // 15a. Switching to INDIVIDUAL rejected (400 ACTIVE_TEAMS_EXIST)
      const resSwitchInd = await fetch(`${baseUrl}/api/v1/events/${editEvent.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({ participationType: 'INDIVIDUAL', minTeamSize: 1, maxTeamSize: 1 })
      });
      const switchIndBody = await resSwitchInd.json();
      assert.strictEqual(resSwitchInd.status, 400, 'Switching event with active teams to INDIVIDUAL must be rejected');
      assert.strictEqual(switchIndBody.error.code, 'ACTIVE_TEAMS_EXIST');

      // 15b. Reducing maxTeamSize below active team's accepted count rejected (400 TEAM_SIZE_BOUNDARY_VIOLATION)
      // ActiveSquad has 3 accepted members; reducing maxTeamSize to 2 (with minTeamSize: 2) passes basic schema validation but violates team boundaries
      const resReduceMax = await fetch(`${baseUrl}/api/v1/events/${editEvent.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({ minTeamSize: 2, maxTeamSize: 2 })
      });
      const reduceMaxBody = await resReduceMax.json();
      assert.strictEqual(resReduceMax.status, 400, 'Reducing maxTeamSize below active members count must be rejected');
      assert.strictEqual(reduceMaxBody.error.code, 'TEAM_SIZE_BOUNDARY_VIOLATION');

      // 15c. Increasing minTeamSize above confirmed team's accepted count rejected (400 TEAM_SIZE_BOUNDARY_VIOLATION)
      // ActiveSquad is CONFIRMED with 3 members; increasing minTeamSize to 4 (with maxTeamSize: 5) passes schema validation but violates team boundaries
      const resIncreaseMin = await fetch(`${baseUrl}/api/v1/events/${editEvent.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({ minTeamSize: 4, maxTeamSize: 5 })
      });
      const increaseMinBody = await resIncreaseMin.json();
      assert.strictEqual(resIncreaseMin.status, 400, 'Increasing minTeamSize above confirmed members count must be rejected');
      assert.strictEqual(increaseMinBody.error.code, 'TEAM_SIZE_BOUNDARY_VIOLATION');

      // 15d. Valid event edit with active teams succeeds (200 OK)
      const resValidEdit = await fetch(`${baseUrl}/api/v1/events/${editEvent.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({
          title: 'Updated Safe Team Challenge',
          venue: 'Main Auditorium',
          minTeamSize: 2,
          maxTeamSize: 5
        })
      });
      assert.strictEqual(resValidEdit.status, 200, 'Valid event edit with active teams must succeed');
      const validEditBody = await resValidEdit.json();
      assert.strictEqual(validEditBody.data.title, 'Updated Safe Team Challenge');
      assert.strictEqual(validEditBody.data.maxTeamSize, 5);

      // Admin approves the edited event so it transitions back to PUBLISHED
      await fetch(`${baseUrl}/api/v1/events/${editEvent.id}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` }
      });

      // 15e. Event where only CANCELLED teams exist permits switching to INDIVIDUAL
      // Bob (leader) disbands ActiveSquad -> team becomes CANCELLED
      const resDisbandActive = await fetch(`${baseUrl}/api/v1/teams/${activeSquadId}/disband`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${bobToken}` }
      });
      assert.strictEqual(resDisbandActive.status, 200);

      // Now switching to INDIVIDUAL succeeds
      const resSwitchAfterCancel = await fetch(`${baseUrl}/api/v1/events/${editEvent.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${codingHeadToken}` },
        body: JSON.stringify({ participationType: 'INDIVIDUAL', minTeamSize: 1, maxTeamSize: 1 })
      });
      assert.strictEqual(resSwitchAfterCancel.status, 200, 'Switching to INDIVIDUAL must succeed when all teams are CANCELLED');
      const switchAfterCancelBody = await resSwitchAfterCancel.json();
      assert.strictEqual(switchAfterCancelBody.data.participationType, 'INDIVIDUAL');

      // 15f. Existing individual-only event edit succeeds without interference
      const resIndEdit = await fetch(`${baseUrl}/api/v1/events/${individualEventId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ title: 'Solo Speed Coding Updated', venue: 'Online Hall 1' })
      });
      assert.strictEqual(resIndEdit.status, 200, 'Individual event edit must succeed normally');

      recordPass('Scenario 15: Safe validation of event edits when active teams exist verified');
    } catch (err) {
      recordFail('Scenario 15: Safe validation of event edits', err);
    }
  } finally {
    // Restore original Prisma methods
    prisma.user.findUnique = originalUserFindUnique;
    prisma.community.findUnique = originalCommunityFindUnique;
    prisma.communityHead.findFirst = originalCommunityHeadFindFirst;
    prisma.communityHead.findUnique = originalCommunityHeadFindUnique;
    prisma.event.findUnique = originalEventFindUnique;
    prisma.event.findMany = originalEventFindMany;
    prisma.event.create = originalEventCreate;
    prisma.event.update = originalEventUpdate;
    prisma.event.updateMany = originalEventUpdateMany;
    prisma.eventRegistration.findUnique = originalEventRegFindUnique;
    prisma.eventRegistration.findMany = originalEventRegFindMany;
    prisma.eventRegistration.count = originalEventRegCount;
    prisma.eventRegistration.create = originalEventRegCreate;
    prisma.eventRegistration.update = originalEventRegUpdate;
    prisma.eventRegistration.updateMany = originalEventRegUpdateMany;
    prisma.team.findUnique = originalTeamFindUnique;
    prisma.team.findFirst = originalTeamFindFirst;
    prisma.team.findMany = originalTeamFindMany;
    prisma.team.create = originalTeamCreate;
    prisma.team.update = originalTeamUpdate;
    prisma.teamMember.findUnique = originalTeamMemberFindUnique;
    prisma.teamMember.findFirst = originalTeamMemberFindFirst;
    prisma.teamMember.findMany = originalTeamMemberFindMany;
    prisma.teamMember.create = originalTeamMemberCreate;
    prisma.teamMember.update = originalTeamMemberUpdate;
    prisma.teamMember.updateMany = originalTeamMemberUpdateMany;
    prisma.notification.create = originalNotificationCreate;
    prisma.notification.createMany = originalNotificationCreateMany;
    if (originalAttendanceFindUnique) prisma.attendance.findUnique = originalAttendanceFindUnique;
    if (originalAttendanceFindMany) prisma.attendance.findMany = originalAttendanceFindMany;
    if (originalAttendanceCreate) prisma.attendance.create = originalAttendanceCreate;
    if (originalAttendanceUpdate) prisma.attendance.update = originalAttendanceUpdate;
    prisma.$transaction = originalTransaction;

    server.close();
  }

  console.log('\n================================================================');
  console.log(`  CHECKPOINT 3B TEST RESULTS: ${passedTests} / ${totalTests} TESTS PASSED`);
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

if (require.main === module) {
  runTeamTests().catch((err) => {
    console.error('Unhandled failure in team test runner:', err);
    process.exit(1);
  });
}

module.exports = runTeamTests;
