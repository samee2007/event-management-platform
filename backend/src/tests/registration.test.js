const assert = require('assert');
const http = require('http');
const app = require('../app');
const prisma = require('../config/prisma');
const { hashPassword } = require('../utils/password');
const { signAccessToken } = require('../utils/jwt');

/**
 * PHASE 4A: STUDENT EVENT REGISTRATION TEST SUITE
 *
 * Covers all required verification scenarios A through P:
 *  A. Student can register for published event
 *  B. Non-student cannot use student registration endpoint
 *  C. Duplicate registration is rejected (409 ALREADY_REGISTERED)
 *  D. Registration after deadline is rejected (400 REGISTRATION_CLOSED)
 *  E. Registration when capacity is full is rejected (409 CAPACITY_REACHED)
 *  F. Registration with overlapping event is rejected (409 EVENT_TIME_CONFLICT)
 *  G. Registration with non-overlapping event succeeds
 *  H. Cancelled registration does not cause a time conflict
 *  I. Student cannot access another student's registrations
 *  J. Community Head cannot access another community's registrations (403 FORBIDDEN)
 *  K. Admin can access platform-wide registration information (200 OK)
 *  L. Draft event cannot be registered for (400 EVENT_NOT_AVAILABLE)
 *  M. Pending approval event cannot be registered for (400 EVENT_NOT_AVAILABLE)
 *  N. Cancelled event cannot be registered for (400 EVENT_NOT_AVAILABLE)
 *  O. Completed event cannot be registered for (400 REGISTRATION_CLOSED / EVENT_NOT_AVAILABLE)
 *  P. Concurrent registration attempts cannot exceed event capacity
 */

async function runRegistrationTests() {
  console.log('================================================================');
  console.log('  STARTING PHASE 4A STUDENT REGISTRATION TEST SUITE');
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
      name: 'Coding Society Lead',
      email: 'head.coding@college.edu',
      passwordHash: testPasswordHash,
      role: 'COMMUNITY_HEAD',
      isActive: true
    },
    {
      id: '33333333-3333-3333-3333-333333333333',
      name: 'Cultural Society Lead',
      email: 'head.cultural@college.edu',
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
    {
      id: 'eeee1111-1111-1111-1111-111111111111',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Full-Stack Hackathon 2028',
      description: '24-hour hackathon',
      category: 'Technical',
      venue: 'Computer Lab 3',
      startTime: new Date('2028-10-15T10:00:00Z'),
      endTime: new Date('2028-10-15T18:00:00Z'),
      capacity: 2, // Small capacity to test capacity limits & concurrency
      registrationDeadline: new Date('2028-10-14T23:59:59Z'),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee2222-2222-2222-2222-222222222222',
      communityId: 'bbbb2222-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      createdBy: '33333333-3333-3333-3333-333333333333',
      title: 'Drama Workshop (Overlapping)',
      description: 'Overlaps Hackathon timing',
      category: 'Cultural',
      venue: 'Auditorium',
      startTime: new Date('2028-10-15T12:00:00Z'), // Overlaps 10:00 - 18:00!
      endTime: new Date('2028-10-15T14:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2028-10-14T23:59:59Z'),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee3333-3333-3333-3333-333333333333',
      communityId: 'bbbb2222-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      createdBy: '33333333-3333-3333-3333-333333333333',
      title: 'Music Gala (Non-Overlapping)',
      description: 'Different day',
      category: 'Cultural',
      venue: 'Music Hall',
      startTime: new Date('2028-10-20T10:00:00Z'),
      endTime: new Date('2028-10-20T13:00:00Z'),
      capacity: 100,
      registrationDeadline: new Date('2028-10-19T23:59:59Z'),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee4444-4444-4444-4444-444444444444',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Past Deadline Event',
      description: 'Deadline in past',
      category: 'Technical',
      venue: 'Lab 1',
      startTime: new Date('2028-12-01T10:00:00Z'),
      endTime: new Date('2028-12-01T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2020-01-01T10:00:00Z'), // Past!
      status: 'PUBLISHED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee5555-5555-5555-5555-555555555555',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Draft Unapproved Event',
      description: 'Draft',
      category: 'Technical',
      venue: 'Lab 1',
      startTime: new Date('2028-11-01T10:00:00Z'),
      endTime: new Date('2028-11-01T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2028-10-31T23:59:59Z'),
      status: 'DRAFT',
      isCertificateEnabled: true
    },
    {
      id: 'eeee6666-6666-6666-6666-666666666666',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Pending Review Event',
      description: 'Pending',
      category: 'Technical',
      venue: 'Lab 1',
      startTime: new Date('2028-11-05T10:00:00Z'),
      endTime: new Date('2028-11-05T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2028-11-04T23:59:59Z'),
      status: 'PENDING_APPROVAL',
      isCertificateEnabled: true
    },
    {
      id: 'eeee7777-7777-7777-7777-777777777777',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Cancelled Workshop',
      description: 'Cancelled',
      category: 'Technical',
      venue: 'Lab 1',
      startTime: new Date('2028-11-10T10:00:00Z'),
      endTime: new Date('2028-11-10T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2028-11-09T23:59:59Z'),
      status: 'CANCELLED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee8888-8888-8888-8888-888888888888',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Completed Workshop',
      description: 'Completed in the past',
      category: 'Technical',
      venue: 'Lab 1',
      startTime: new Date('2020-01-01T10:00:00Z'),
      endTime: new Date('2020-01-01T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2019-12-31T23:59:59Z'),
      status: 'COMPLETED',
      isCertificateEnabled: true
    }
  ];

  const mockRegistrations = [];

  // Wire Prisma Mock Operations
  const originalUserFindUnique = prisma.user.findUnique;
  const originalCommunityFindUnique = prisma.community.findUnique;
  const originalCommunityHeadFindUnique = prisma.communityHead.findUnique;
  const originalEventFindUnique = prisma.event.findUnique;
  const originalEventFindMany = prisma.event.findMany;
  const originalEventUpdateMany = prisma.event.updateMany;
  const originalEventRegFindUnique = prisma.eventRegistration.findUnique;
  const originalEventRegFindMany = prisma.eventRegistration.findMany;
  const originalEventRegCount = prisma.eventRegistration.count;
  const originalEventRegCreate = prisma.eventRegistration.create;
  const originalEventRegUpdate = prisma.eventRegistration.update;
  const originalTransaction = prisma.$transaction;
  const originalQueryRaw = prisma.$queryRaw;

  prisma.user.findUnique = async ({ where }) => {
    if (where.id) return mockUsers.find((u) => u.id === where.id) || null;
    if (where.email) return mockUsers.find((u) => u.email.toLowerCase() === where.email.toLowerCase()) || null;
    return null;
  };

  prisma.community.findUnique = async ({ where }) => {
    if (where.id) return mockCommunities.find((c) => c.id === where.id) || null;
    return null;
  };

  prisma.communityHead.findUnique = async ({ where }) => {
    const head = mockCommunityHeads.find((h) => h.userId === where.userId && h.isActive);
    if (!head) return null;
    const community = mockCommunities.find((c) => c.id === head.communityId);
    return { ...head, community };
  };

  prisma.event.findUnique = async ({ where }) => {
    const event = mockEvents.find((e) => e.id === where.id);
    if (!event) return null;
    const community = mockCommunities.find((c) => c.id === event.communityId);
    return { ...event, community };
  };

  prisma.event.findMany = async ({ where }) => {
    return mockEvents
      .filter((e) => {
        if (where?.status && e.status !== where.status) return false;
        return true;
      })
      .map((e) => {
        const community = mockCommunities.find((c) => c.id === e.communityId);
        return { ...e, community };
      });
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
    if (where.id) {
      const reg = mockRegistrations.find((r) => r.id === where.id);
      if (!reg) return null;
      const event = mockEvents.find((e) => e.id === reg.eventId);
      const user = mockUsers.find((u) => u.id === reg.userId);
      return { ...reg, event, user };
    }
    if (where.eventId_userId) {
      const reg = mockRegistrations.find(
        (r) => r.eventId === where.eventId_userId.eventId && r.userId === where.eventId_userId.userId
      );
      if (!reg) return null;
      const event = mockEvents.find((e) => e.id === reg.eventId);
      const user = mockUsers.find((u) => u.id === reg.userId);
      return { ...reg, event, user };
    }
    return null;
  };

  prisma.eventRegistration.findMany = async ({ where }) => {
    return mockRegistrations
      .filter((r) => {
        if (where.userId && r.userId !== where.userId) return false;
        if (where.eventId && r.eventId !== where.eventId) return false;
        if (where.status && r.status !== where.status) return false;
        return true;
      })
      .map((r) => {
        const event = mockEvents.find((e) => e.id === r.eventId);
        const user = mockUsers.find((u) => u.id === r.userId);
        const community = event ? mockCommunities.find((c) => c.id === event.communityId) : null;
        return {
          ...r,
          event: event ? { ...event, community } : null,
          user
        };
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
    const newReg = {
      id: `reg-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      eventId: data.eventId,
      userId: data.userId,
      status: data.status || 'REGISTERED',
      registeredAt: new Date(),
      cancelledAt: null
    };
    mockRegistrations.push(newReg);
    const event = mockEvents.find((e) => e.id === newReg.eventId);
    return { ...newReg, event };
  };

  prisma.eventRegistration.update = async ({ where, data }) => {
    const reg = mockRegistrations.find((r) => r.id === where.id);
    if (!reg) throw new Error('Registration not found');
    Object.assign(reg, data);
    const event = mockEvents.find((e) => e.id === reg.eventId);
    return { ...reg, event };
  };

  prisma.$transaction = async (fn) => {
    return fn(prisma);
  };

  prisma.$queryRaw = async () => [];

  // Start ephemeral HTTP server
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Generate tokens
  const adminToken = signAccessToken({ userId: '11111111-1111-1111-1111-111111111111', role: 'ADMIN' });
  const codingHeadToken = signAccessToken({ userId: '22222222-2222-2222-2222-222222222222', role: 'COMMUNITY_HEAD' });
  const culturalHeadToken = signAccessToken({ userId: '33333333-3333-3333-3333-333333333333', role: 'COMMUNITY_HEAD' });
  const aliceToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444441', role: 'STUDENT' });
  const bobToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444442', role: 'STUDENT' });
  const charlieToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444443', role: 'STUDENT' });
  const daveToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444444', role: 'STUDENT' });
  const eveToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444445', role: 'STUDENT' });

  const publishedEventId = 'eeee1111-1111-1111-1111-111111111111'; // Capacity: 2
  const overlappingEventId = 'eeee2222-2222-2222-2222-222222222222';
  const nonOverlappingEventId = 'eeee3333-3333-3333-3333-333333333333';
  const pastDeadlineEventId = 'eeee4444-4444-4444-4444-444444444444';
  const draftEventId = 'eeee5555-5555-5555-5555-555555555555';
  const pendingEventId = 'eeee6666-6666-6666-6666-666666666666';
  const cancelledEventId = 'eeee7777-7777-7777-7777-777777777777';
  const completedEventId = 'eeee8888-8888-8888-8888-888888888888';

  // ---------------------------------------------------------------------------
  // Test A: Student can register for published event
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${publishedEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 201, 'Registration should return 201 Created');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.eventId, publishedEventId);
    assert.strictEqual(body.data.status, 'REGISTERED');
    recordPass('Scenario A: Student can register for published event (201 Created)');
  } catch (err) {
    recordFail('Scenario A: Student can register for published event', err);
  }

  // ---------------------------------------------------------------------------
  // Test B: Non-student cannot use student registration endpoint
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${publishedEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${codingHeadToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 403, 'Non-student registration must return 403');
    assert.strictEqual(body.error.code, 'FORBIDDEN');
    recordPass('Scenario B: Non-student cannot use student registration endpoint (403 FORBIDDEN)');
  } catch (err) {
    recordFail('Scenario B: Non-student cannot use student registration endpoint', err);
  }

  // ---------------------------------------------------------------------------
  // Test C: Duplicate registration is rejected
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${publishedEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` } // Alice already registered!
    });
    const body = await res.json();
    assert.strictEqual(res.status, 409, 'Duplicate registration must return 409 Conflict');
    assert.strictEqual(body.error.code, 'ALREADY_REGISTERED');
    recordPass('Scenario C: Duplicate registration is rejected (409 ALREADY_REGISTERED)');
  } catch (err) {
    recordFail('Scenario C: Duplicate registration is rejected', err);
  }

  // ---------------------------------------------------------------------------
  // Test D: Registration after deadline is rejected
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${pastDeadlineEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Registration after deadline must return 400');
    assert.strictEqual(body.error.code, 'REGISTRATION_CLOSED');
    recordPass('Scenario D: Registration after deadline is rejected (400 REGISTRATION_CLOSED)');
  } catch (err) {
    recordFail('Scenario D: Registration after deadline is rejected', err);
  }

  // ---------------------------------------------------------------------------
  // Test E: Registration when capacity is full is rejected
  // ---------------------------------------------------------------------------
  try {
    // Fill seat 2 with Bob (Capacity of publishedEventId is 2)
    const bobRes = await fetch(`${baseUrl}/api/v1/events/${publishedEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    assert.strictEqual(bobRes.status, 201, 'Bob takes seat 2 of 2');

    // Charlie tries to register for seat 3 of 2 (should fail with 409 CAPACITY_REACHED)
    const charlieRes = await fetch(`${baseUrl}/api/v1/events/${publishedEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` }
    });
    const charlieBody = await charlieRes.json();
    assert.strictEqual(charlieRes.status, 409, 'Capacity full must return 409');
    assert.strictEqual(charlieBody.error.code, 'CAPACITY_REACHED');
    recordPass('Scenario E: Registration when capacity is full is rejected (409 CAPACITY_REACHED)');
  } catch (err) {
    recordFail('Scenario E: Registration when capacity is full is rejected', err);
  }

  // ---------------------------------------------------------------------------
  // Test F: Registration with overlapping event is rejected
  // ---------------------------------------------------------------------------
  try {
    // Alice is already registered for Hackathon (10:00 - 18:00 on 2028-10-15)
    // Overlapping event is Drama Workshop (12:00 - 14:00 on 2028-10-15)
    const res = await fetch(`${baseUrl}/api/v1/events/${overlappingEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 409, 'Overlapping registration must return 409 Conflict');
    assert.strictEqual(body.error.code, 'EVENT_TIME_CONFLICT');
    assert(body.error.details && body.error.details.length > 0, 'Must include conflict details');
    recordPass('Scenario F: Registration with overlapping event is rejected (409 EVENT_TIME_CONFLICT)');
  } catch (err) {
    recordFail('Scenario F: Registration with overlapping event is rejected', err);
  }

  // ---------------------------------------------------------------------------
  // Test G: Registration with non-overlapping event succeeds
  // ---------------------------------------------------------------------------
  try {
    // Alice registers for Music Gala on 2028-10-20 (No time overlap)
    const res = await fetch(`${baseUrl}/api/v1/events/${nonOverlappingEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 201, 'Non-overlapping event registration should return 201');
    assert.strictEqual(body.success, true);
    recordPass('Scenario G: Registration with non-overlapping event succeeds (201 Created)');
  } catch (err) {
    recordFail('Scenario G: Registration with non-overlapping event succeeds', err);
  }

  // ---------------------------------------------------------------------------
  // Test H: Cancelled registration does not cause a time conflict
  // ---------------------------------------------------------------------------
  try {
    // Alice cancels her Hackathon registration
    const cancelRes = await fetch(`${baseUrl}/api/v1/events/${publishedEventId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const cancelBody = await cancelRes.json();
    assert.strictEqual(cancelRes.status, 200, 'Cancellation should return 200');
    assert.strictEqual(cancelBody.data.status, 'CANCELLED');

    // Now Alice tries to register for Drama Workshop (which previously conflicted with Hackathon)
    const registerDramaRes = await fetch(`${baseUrl}/api/v1/events/${overlappingEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const registerDramaBody = await registerDramaRes.json();
    assert.strictEqual(registerDramaRes.status, 201, 'Cancelled event must NOT block registration for overlapping slot');
    assert.strictEqual(registerDramaBody.data.status, 'REGISTERED');
    recordPass('Scenario H: Cancelled registration does not cause a time conflict');
  } catch (err) {
    recordFail('Scenario H: Cancelled registration does not cause a time conflict', err);
  }

  // ---------------------------------------------------------------------------
  // Test I: Student cannot access another student's registrations
  // ---------------------------------------------------------------------------
  try {
    // Bob accesses my-registrations
    const res = await fetch(`${baseUrl}/api/v1/registrations/my-registrations`, {
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200);
    assert(Array.isArray(body.data), 'data must be an array');
    // Ensure all returned registrations belong exclusively to Bob
    const onlyBob = body.data.every((r) => r.userId === '44444444-4444-4444-4444-444444444442');
    assert.strictEqual(onlyBob, true, "Registrations list must contain only the authenticated student's records");
    recordPass("Scenario I: Student cannot access another student's registrations (Strictly scoped)");
  } catch (err) {
    recordFail("Scenario I: Student cannot access another student's registrations", err);
  }

  // ---------------------------------------------------------------------------
  // Test J: Community Head cannot access another community's registrations / roster
  // ---------------------------------------------------------------------------
  try {
    // Cultural Society Lead attempts to view roster for Coding Society's Hackathon
    const res = await fetch(`${baseUrl}/api/v1/events/${publishedEventId}/roster`, {
      headers: { Authorization: `Bearer ${culturalHeadToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 403, 'Cross-community roster access must return 403');
    assert.strictEqual(body.error.code, 'FORBIDDEN');
    recordPass("Scenario J: Community Head cannot access another community's roster (403 FORBIDDEN)");
  } catch (err) {
    recordFail("Scenario J: Community Head cannot access another community's roster", err);
  }

  // ---------------------------------------------------------------------------
  // Test K: Admin can access platform-wide registration information
  // ---------------------------------------------------------------------------
  try {
    // Admin accesses roster for Coding Society's Hackathon
    const res = await fetch(`${baseUrl}/api/v1/events/${publishedEventId}/roster`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Admin can view any roster');
    assert.strictEqual(body.success, true);
    assert(Array.isArray(body.data.registrations), 'Roster registrations must be an array');
    recordPass('Scenario K: Admin can access platform-wide registration information (200 OK)');
  } catch (err) {
    recordFail('Scenario K: Admin can access platform-wide registration information', err);
  }

  // ---------------------------------------------------------------------------
  // Test L: Draft event cannot be registered for
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${draftEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Draft event registration must return 400');
    assert.strictEqual(body.error.code, 'EVENT_NOT_AVAILABLE');
    recordPass('Scenario L: Draft event cannot be registered for (400 EVENT_NOT_AVAILABLE)');
  } catch (err) {
    recordFail('Scenario L: Draft event cannot be registered for', err);
  }

  // ---------------------------------------------------------------------------
  // Test M: Pending approval event cannot be registered for
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${pendingEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Pending approval registration must return 400');
    assert.strictEqual(body.error.code, 'EVENT_NOT_AVAILABLE');
    recordPass('Scenario M: Pending approval event cannot be registered for (400 EVENT_NOT_AVAILABLE)');
  } catch (err) {
    recordFail('Scenario M: Pending approval event cannot be registered for', err);
  }

  // ---------------------------------------------------------------------------
  // Test N: Cancelled event cannot be registered for
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${cancelledEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Cancelled event registration must return 400');
    assert.strictEqual(body.error.code, 'EVENT_NOT_AVAILABLE');
    recordPass('Scenario N: Cancelled event cannot be registered for (400 EVENT_NOT_AVAILABLE)');
  } catch (err) {
    recordFail('Scenario N: Cancelled event cannot be registered for', err);
  }

  // ---------------------------------------------------------------------------
  // Test O: Completed event cannot be registered for
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${completedEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Completed event registration must return 400');
    recordPass('Scenario O: Completed event cannot be registered for (400)');
  } catch (err) {
    recordFail('Scenario O: Completed event cannot be registered for', err);
  }

  // ---------------------------------------------------------------------------
  // Test P: Concurrent registration attempts cannot exceed event capacity
  // ---------------------------------------------------------------------------
  try {
    // Create an event with capacity = 2
    const rushEventId = 'eeee9999-9999-9999-9999-999999999999';
    mockEvents.push({
      id: rushEventId,
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'High-Demand Flash Workshop',
      description: 'Limited 2 seats',
      category: 'Technical',
      venue: 'Lab 5',
      startTime: new Date('2028-12-15T10:00:00Z'),
      endTime: new Date('2028-12-15T12:00:00Z'),
      capacity: 2,
      registrationDeadline: new Date('2028-12-14T23:59:59Z'),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    });

    const studentTokens = [
      signAccessToken({ userId: '44444444-4444-4444-4444-444444444441', role: 'STUDENT' }),
      signAccessToken({ userId: '44444444-4444-4444-4444-444444444442', role: 'STUDENT' }),
      signAccessToken({ userId: '44444444-4444-4444-4444-444444444443', role: 'STUDENT' }),
      signAccessToken({ userId: '44444444-4444-4444-4444-444444444444', role: 'STUDENT' }),
      signAccessToken({ userId: '44444444-4444-4444-4444-444444444445', role: 'STUDENT' })
    ];

    // Fire 5 simultaneous registration requests
    const responses = await Promise.all(
      studentTokens.map((t) =>
        fetch(`${baseUrl}/api/v1/events/${rushEventId}/register`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${t}` }
        })
      )
    );

    const statuses = responses.map((r) => r.status);
    const successful = statuses.filter((s) => s === 201).length;
    const rejected = statuses.filter((s) => s === 409).length;

    assert.strictEqual(successful, 2, 'Exactly 2 registrations must succeed matching capacity');
    assert.strictEqual(rejected, 3, 'All 3 excess registration attempts must be rejected with 409');

    const totalActiveRegistrations = mockRegistrations.filter(
      (r) => r.eventId === rushEventId && r.status === 'REGISTERED'
    ).length;
    assert.strictEqual(totalActiveRegistrations, 2, 'Final registered count must never exceed capacity');

    recordPass('Scenario P: Concurrent registration attempts cannot exceed event capacity (2/2 allowed, 3/3 rejected)');
  } catch (err) {
    recordFail('Scenario P: Concurrent registration attempts cannot exceed event capacity', err);
  }

  // ---------------------------------------------------------------------------
  // Test Q: DEDICATED REGISTRATION CANCELLATION SCENARIOS
  // ---------------------------------------------------------------------------

  // Test Q1: Successful student registration cancellation releases seat (200 OK)
  try {
    // Bob registers for non-overlapping event (Music Gala)
    const regRes = await fetch(`${baseUrl}/api/v1/events/${nonOverlappingEventId}/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    assert.strictEqual(regRes.status, 201);

    // Bob cancels his registration
    const cancelRes = await fetch(`${baseUrl}/api/v1/events/${nonOverlappingEventId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    const cancelBody = await cancelRes.json();
    assert.strictEqual(cancelRes.status, 200, 'Cancellation should return 200 OK');
    assert.strictEqual(cancelBody.success, true);
    assert.strictEqual(cancelBody.data.status, 'CANCELLED');
    assert.ok(cancelBody.data.cancelledAt, 'cancelledAt must be recorded');
    recordPass('Scenario Q1: Successful registration cancellation releases seat and transitions status to CANCELLED (200 OK)');
  } catch (err) {
    recordFail('Scenario Q1: Successful registration cancellation', err);
  }

  // Test Q2: Cancellation after event start time is rejected (400 CANCELLATION_NOT_PERMITTED)
  try {
    // Dave has an existing registration for an event that has already started / completed
    const pastEventId = 'eeee-past-started-0001';
    mockEvents.push({
      id: pastEventId,
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Ongoing / Past Workshop',
      description: 'Started 2 hours ago',
      category: 'Technical',
      venue: 'Lab 2',
      startTime: new Date(Date.now() - 2 * 60 * 60 * 1000), // 2 hours in the past
      endTime: new Date(Date.now() + 2 * 60 * 60 * 1000),
      capacity: 50,
      registrationDeadline: new Date(Date.now() - 3 * 60 * 60 * 1000),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    });
    mockRegistrations.push({
      id: 'reg-dave-past-started',
      eventId: pastEventId,
      userId: '44444444-4444-4444-4444-444444444444', // Dave
      status: 'REGISTERED',
      registeredAt: new Date(Date.now() - 4 * 60 * 60 * 1000),
      cancelledAt: null
    });

    const res = await fetch(`${baseUrl}/api/v1/events/${pastEventId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${daveToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Cancellation after event start must return 400');
    assert.strictEqual(body.error.code, 'CANCELLATION_NOT_PERMITTED');
    recordPass('Scenario Q2: Cancellation after event start time rejected with 400 CANCELLATION_NOT_PERMITTED');
  } catch (err) {
    recordFail('Scenario Q2: Cancellation after event start time rejected', err);
  }

  // Test Q3: Cancellation for non-existent registration returns 404 (REGISTRATION_NOT_FOUND)
  try {
    // Eve attempts to cancel registration for an event she never signed up for
    const res = await fetch(`${baseUrl}/api/v1/events/${nonOverlappingEventId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${eveToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 404, 'Non-existent registration cancellation must return 404');
    assert.strictEqual(body.error.code, 'REGISTRATION_NOT_FOUND');
    recordPass('Scenario Q3: Cancellation for non-existent registration returns 404 REGISTRATION_NOT_FOUND');
  } catch (err) {
    recordFail('Scenario Q3: Cancellation for non-existent registration returns 404', err);
  }

  // Test Q4: Cancellation of already-cancelled registration returns 404 (REGISTRATION_NOT_FOUND)
  try {
    // Bob attempts to cancel Music Gala again (was already cancelled in Test Q1)
    const res = await fetch(`${baseUrl}/api/v1/events/${nonOverlappingEventId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 404, 'Repeated cancellation of already cancelled registration must return 404');
    assert.strictEqual(body.error.code, 'REGISTRATION_NOT_FOUND');
    recordPass('Scenario Q4: Cancellation of already-cancelled registration returns 404 REGISTRATION_NOT_FOUND');
  } catch (err) {
    recordFail('Scenario Q4: Cancellation of already-cancelled registration returns 404', err);
  }

  // Test Q5: Non-student actor rejected from cancellation endpoint (403 FORBIDDEN)
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${publishedEventId}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${codingHeadToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 403, 'Non-student cancellation must return 403 FORBIDDEN');
    assert.strictEqual(body.error.code, 'FORBIDDEN');
    recordPass('Scenario Q5: Non-student actor rejected from cancellation endpoint (403 FORBIDDEN)');
  } catch (err) {
    recordFail('Scenario Q5: Non-student actor rejected from cancellation endpoint', err);
  }

  // Test Q6: Unauthenticated request rejected from cancellation endpoint (401 MISSING_TOKEN)
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${publishedEventId}/cancel`, {
      method: 'POST'
    });
    const body = await res.json();
    assert.strictEqual(res.status, 401, 'Unauthenticated cancellation must return 401 MISSING_TOKEN');
    assert.strictEqual(body.error.code, 'MISSING_TOKEN');
    recordPass('Scenario Q6: Unauthenticated cancellation request rejected (401 MISSING_TOKEN)');
  } catch (err) {
    recordFail('Scenario Q6: Unauthenticated cancellation request rejected', err);
  }

  // Cleanup
  prisma.user.findUnique = originalUserFindUnique;
  prisma.community.findUnique = originalCommunityFindUnique;
  prisma.communityHead.findUnique = originalCommunityHeadFindUnique;
  prisma.event.findUnique = originalEventFindUnique;
  prisma.event.findMany = originalEventFindMany;
  if (originalEventUpdateMany) prisma.event.updateMany = originalEventUpdateMany;
  prisma.eventRegistration.findUnique = originalEventRegFindUnique;
  prisma.eventRegistration.findMany = originalEventRegFindMany;
  prisma.eventRegistration.count = originalEventRegCount;
  prisma.eventRegistration.create = originalEventRegCreate;
  prisma.eventRegistration.update = originalEventRegUpdate;
  prisma.$transaction = originalTransaction;
  prisma.$queryRaw = originalQueryRaw;

  await new Promise((resolve) => server.close(resolve));

  console.log('\n================================================================');
  console.log(`  PHASE 4A TEST RESULTS: ${passedTests} / ${totalTests} TESTS PASSED`);
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runRegistrationTests().catch((err) => {
  console.error('Fatal Phase 4A test failure:', err);
  process.exit(1);
});
