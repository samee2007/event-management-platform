const assert = require('assert');
const http = require('http');
const app = require('../app');
const prisma = require('../config/prisma');
const { hashPassword } = require('../utils/password');
const { signAccessToken } = require('../utils/jwt');

/**
 * PHASE 3: COMMUNITY + EVENT MANAGEMENT TEST SUITE
 *
 * Covers all 19 test scenarios required in Part M of Phase 3 specifications:
 *  1. Admin can create community
 *  2. Community Head can access assigned community
 *  3. Community Head cannot access another community
 *  4. Community Head can create an event
 *  5. New event starts as DRAFT
 *  6. Community Head can submit DRAFT
 *  7. Event becomes PENDING_APPROVAL
 *  8. Admin can view pending events
 *  9. Admin can approve event
 * 10. Approved event becomes PUBLISHED
 * 11. Student can see PUBLISHED event
 * 12. Student cannot see DRAFT event
 * 13. Student cannot see PENDING_APPROVAL event
 * 14. Student cannot create an event (403 Forbidden)
 * 15. Community Head cannot approve an event (403 Forbidden)
 * 16. Invalid event status transitions are rejected
 * 17. Invalid event dates are rejected (endTime <= startTime)
 * 18. Invalid capacity is rejected (capacity <= 0)
 * 19. Inactive users cannot access protected endpoints
 */

async function runTests() {
  console.log('================================================================');
  console.log('  STARTING PHASE 3 COMMUNITY & EVENT MANAGEMENT TEST SUITE');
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
  // 1. SET UP TEST FIXTURES & MOCK DATA STORES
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
      id: '44444444-4444-4444-4444-444444444444',
      name: 'Student Member',
      email: 'student@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: true
    },
    {
      id: '55555555-5555-5555-5555-555555555555',
      name: 'Suspended Member',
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
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date()
    },
    {
      id: 'bbbb2222-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      name: 'Cultural Society',
      description: 'Drama, music, and cultural arts club.',
      themeConfig: { primaryAccent: '#DC2626' },
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date()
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

  const mockEvents = [];
  const mockRegistrations = [];
  const mockCoordinators = [];

  // Wire Prisma Mock Operations
  const originalUserFindUnique = prisma.user.findUnique;
  const originalCommunityFindUnique = prisma.community.findUnique;
  const originalCommunityFindMany = prisma.community.findMany;
  const originalCommunityCreate = prisma.community.create;
  const originalCommunityHeadFindUnique = prisma.communityHead.findUnique;
  const originalCommunityHeadUpsert = prisma.communityHead.upsert;
  const originalEventCreate = prisma.event.create;
  const originalEventFindUnique = prisma.event.findUnique;
  const originalEventFindMany = prisma.event.findMany;
  const originalEventUpdate = prisma.event.update;
  const originalEventRegistrationCount = prisma.eventRegistration?.count;
  const originalEventRegistrationFindMany = prisma.eventRegistration?.findMany;
  const originalEventRegistrationCreate = prisma.eventRegistration?.create;
  const originalEventCoordinatorFindMany = prisma.eventCoordinatorAssignment?.findMany;
  const originalTransaction = prisma.$transaction;
  const originalNotificationCreateMany = prisma.notification?.createMany;

  prisma.user.findUnique = async ({ where }) => {
    if (where.id) return mockUsers.find((u) => u.id === where.id) || null;
    if (where.email) return mockUsers.find((u) => u.email.toLowerCase() === where.email.toLowerCase()) || null;
    return null;
  };

  prisma.community.findUnique = async ({ where }) => {
    if (where.id) return mockCommunities.find((c) => c.id === where.id) || null;
    if (where.name) return mockCommunities.find((c) => c.name.toLowerCase() === where.name.toLowerCase()) || null;
    return null;
  };

  prisma.community.findMany = async () => {
    return mockCommunities.filter((c) => c.isActive);
  };

  prisma.community.create = async ({ data }) => {
    const newCommunity = {
      id: `comm-${Date.now()}`,
      ...data,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    mockCommunities.push(newCommunity);
    return newCommunity;
  };

  prisma.communityHead.findUnique = async ({ where }) => {
    const head = mockCommunityHeads.find((h) => h.userId === where.userId && h.isActive);
    if (!head) return null;
    const community = mockCommunities.find((c) => c.id === head.communityId);
    return { ...head, community };
  };

  prisma.communityHead.upsert = async ({ where, update, create }) => {
    let head = mockCommunityHeads.find((h) => h.userId === where.userId);
    if (head) {
      Object.assign(head, update);
    } else {
      head = { id: `ch-${Date.now()}`, ...create };
      mockCommunityHeads.push(head);
    }
    const community = mockCommunities.find((c) => c.id === head.communityId);
    const user = mockUsers.find((u) => u.id === head.userId);
    return { ...head, community, user };
  };

  prisma.event.create = async ({ data }) => {
    const newEvent = {
      id: `evt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      ...data,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    mockEvents.push(newEvent);
    const community = mockCommunities.find((c) => c.id === newEvent.communityId);
    return { ...newEvent, community: { id: community.id, name: community.name } };
  };

  prisma.event.findUnique = async ({ where }) => {
    const event = mockEvents.find((e) => e.id === where.id);
    if (!event) return null;
    const community = mockCommunities.find((c) => c.id === event.communityId);
    const creator = mockUsers.find((u) => u.id === event.createdBy);
    return { ...event, community, creator };
  };

  prisma.event.findMany = async ({ where }) => {
    return mockEvents
      .filter((e) => {
        if (where?.communityId && e.communityId !== where.communityId) return false;
        if (where?.status && e.status !== where.status) return false;
        return true;
      })
      .map((e) => {
        const community = mockCommunities.find((c) => c.id === e.communityId);
        const creator = mockUsers.find((u) => u.id === e.createdBy);
        const registrations = mockRegistrations.filter((r) => r.eventId === e.id && r.status === 'REGISTERED');
        return { ...e, community, creator, registrations };
      });
  };

  prisma.event.update = async ({ where, data }) => {
    const event = mockEvents.find((e) => e.id === where.id);
    if (!event) throw new Error('Event not found');
    Object.assign(event, data, { updatedAt: new Date() });
    const community = mockCommunities.find((c) => c.id === event.communityId);
    return { ...event, community: { id: community.id, name: community.name } };
  };

  if (!prisma.eventRegistration) prisma.eventRegistration = {};
  prisma.eventRegistration.count = async ({ where } = {}) => {
    return mockRegistrations.filter((r) => {
      if (where?.eventId && r.eventId !== where.eventId) return false;
      if (where?.status && r.status !== where.status) return false;
      return true;
    }).length;
  };

  prisma.eventRegistration.findMany = async ({ where } = {}) => {
    return mockRegistrations.filter((r) => {
      if (where?.eventId && r.eventId !== where.eventId) return false;
      if (where?.userId && r.userId !== where.userId) return false;
      if (where?.status && r.status !== where.status) return false;
      return true;
    });
  };

  prisma.eventRegistration.findUnique = async ({ where } = {}) => {
    if (where?.id) return mockRegistrations.find((r) => r.id === where.id) || null;
    if (where?.eventId_userId) {
      return mockRegistrations.find(
        (r) => r.eventId === where.eventId_userId.eventId && r.userId === where.eventId_userId.userId
      ) || null;
    }
    return null;
  };

  prisma.eventRegistration.create = async ({ data }) => {
    const reg = {
      id: `reg-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      ...data,
      registeredAt: new Date()
    };
    mockRegistrations.push(reg);
    return reg;
  };

  if (!prisma.eventCoordinatorAssignment) prisma.eventCoordinatorAssignment = {};
  prisma.eventCoordinatorAssignment.findMany = async ({ where } = {}) => {
    return mockCoordinators.filter((c) => {
      if (where?.eventId && c.eventId !== where.eventId) return false;
      if (where?.userId && c.userId !== where.userId) return false;
      if (where?.isActive !== undefined && c.isActive !== where.isActive) return false;
      return true;
    });
  };

  prisma.$transaction = async (fn) => {
    if (typeof fn === 'function') {
      return fn(prisma);
    }
    return Promise.all(fn);
  };

  const mockNotifications = [];
  if (!prisma.notification) prisma.notification = {};
  prisma.notification.createMany = async ({ data }) => {
    mockNotifications.push(...data);
    return { count: data.length };
  };

  // Start ephemeral HTTP server
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Generate tokens for test actors
  const adminToken = signAccessToken({ userId: '11111111-1111-1111-1111-111111111111', role: 'ADMIN' });
  const codingHeadToken = signAccessToken({ userId: '22222222-2222-2222-2222-222222222222', role: 'COMMUNITY_HEAD' });
  const culturalHeadToken = signAccessToken({ userId: '33333333-3333-3333-3333-333333333333', role: 'COMMUNITY_HEAD' });
  const studentToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444444', role: 'STUDENT' });
  const inactiveToken = signAccessToken({ userId: '55555555-5555-5555-5555-555555555555', role: 'STUDENT' });

  let createdEventId = null;

  // ---------------------------------------------------------------------------
  // Test 1: Admin can create community
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/communities`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        name: 'Robotics Club',
        description: 'Autonomous robotics and IoT engineering society.'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 201, 'Admin community creation should return 201');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.name, 'Robotics Club');
    recordPass('Test 1: Admin can create community');
  } catch (err) {
    recordFail('Test 1: Admin can create community', err);
  }

  // ---------------------------------------------------------------------------
  // Test 2: Community Head can access assigned community
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/communities/my-community`, {
      headers: { Authorization: `Bearer ${codingHeadToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.name, 'Coding Society');
    recordPass('Test 2: Community Head can access assigned community');
  } catch (err) {
    recordFail('Test 2: Community Head can access assigned community', err);
  }

  // ---------------------------------------------------------------------------
  // Test 3: Community Head cannot access/create events for another community
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        communityId: 'bbbb2222-bbbb-bbbb-bbbb-bbbbbbbbbbbb', // Cultural Society ID
        title: 'Unauthorized Event',
        description: 'Trying to post in cultural society',
        category: 'Cultural',
        venue: 'Main Auditorium',
        startTime: '2026-10-15T10:00:00Z',
        endTime: '2026-10-15T12:00:00Z',
        capacity: 100,
        registrationDeadline: '2026-10-14T23:59:59Z'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 403, 'Should reject posting to another community with 403');
    assert.strictEqual(body.error.code, 'FORBIDDEN');
    recordPass('Test 3: Community Head cannot access/target another community');
  } catch (err) {
    recordFail('Test 3: Community Head cannot access another community', err);
  }

  // ---------------------------------------------------------------------------
  // Test 4: Community Head can create an event
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Full-Stack Hackathon 2026',
        description: '24-hour collegiate hackathon building modern web applications.',
        category: 'Technical',
        venue: 'Computer Center Lab 3',
        startTime: '2026-10-20T09:00:00Z',
        endTime: '2026-10-21T09:00:00Z',
        capacity: 150,
        registrationDeadline: '2026-10-19T18:00:00Z',
        eligibility: 'All Engineering Students',
        isCertificateEnabled: true
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 201, 'Event creation should return 201');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.title, 'Full-Stack Hackathon 2026');
    createdEventId = body.data.id;
    recordPass('Test 4: Community Head can create an event');
  } catch (err) {
    recordFail('Test 4: Community Head can create an event', err);
  }

  // ---------------------------------------------------------------------------
  // Test 5: New event starts as DRAFT
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${createdEventId}`, {
      headers: { Authorization: `Bearer ${codingHeadToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(body.data.status, 'DRAFT', 'Initial status must be DRAFT');
    recordPass('Test 5: New event starts strictly as DRAFT');
  } catch (err) {
    recordFail('Test 5: New event starts as DRAFT', err);
  }

  // ---------------------------------------------------------------------------
  // Test 6 & 7: Community Head can submit DRAFT -> Event becomes PENDING_APPROVAL
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${createdEventId}/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${codingHeadToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Submit draft should return 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.status, 'PENDING_APPROVAL', 'Status must transition to PENDING_APPROVAL');
    recordPass('Test 6 & 7: Community Head can submit DRAFT and event becomes PENDING_APPROVAL');
  } catch (err) {
    recordFail('Test 6 & 7: Community Head can submit DRAFT', err);
  }

  // ---------------------------------------------------------------------------
  // Test 8: Admin can view pending events
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/pending-approval`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200);
    assert(Array.isArray(body.data), 'data must be an array');
    const pendingItem = body.data.find((e) => e.id === createdEventId);
    assert(pendingItem, 'Pending queue must contain the submitted event');
    assert.strictEqual(pendingItem.status, 'PENDING_APPROVAL');
    recordPass('Test 8: Admin can view pending events queue');
  } catch (err) {
    recordFail('Test 8: Admin can view pending events', err);
  }

  // ---------------------------------------------------------------------------
  // Test 9 & 10: Admin can approve event -> Approved event becomes PUBLISHED
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${createdEventId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Approve should return 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.status, 'PUBLISHED', 'Status must transition to PUBLISHED');
    recordPass('Test 9 & 10: Admin approves event and event becomes PUBLISHED');
  } catch (err) {
    recordFail('Test 9 & 10: Admin can approve event', err);
  }

  // ---------------------------------------------------------------------------
  // Test 11: Student can see PUBLISHED event
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/published`, {
      headers: { Authorization: `Bearer ${studentToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200);
    const item = body.data.find((e) => e.id === createdEventId);
    assert(item, 'Student must see the newly published event');
    assert.strictEqual(item.status, 'PUBLISHED');
    recordPass('Test 11: Student can see PUBLISHED event');
  } catch (err) {
    recordFail('Test 11: Student can see PUBLISHED event', err);
  }

  // ---------------------------------------------------------------------------
  // Create another draft and pending event to test visibility boundaries
  // ---------------------------------------------------------------------------
  let unapprovedDraftId = null;
  let unapprovedPendingId = null;

  try {
    // Cultural head creates a draft event
    const draftRes = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${culturalHeadToken}`
      },
      body: JSON.stringify({
        title: 'Secret Cultural Rehearsal',
        description: 'Internal drama rehearsal.',
        category: 'Cultural',
        venue: 'Studio A',
        startTime: '2026-11-01T14:00:00Z',
        endTime: '2026-11-01T17:00:00Z',
        capacity: 30,
        registrationDeadline: '2026-11-01T12:00:00Z'
      })
    });
    const draftBody = await draftRes.json();
    unapprovedDraftId = draftBody.data.id;

    // Coding head creates another event and submits it to PENDING_APPROVAL
    const pendingRes = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'AI Robotics Workshop',
        description: 'Workshop pending review.',
        category: 'Technical',
        venue: 'Room 101',
        startTime: '2026-11-10T10:00:00Z',
        endTime: '2026-11-10T13:00:00Z',
        capacity: 50,
        registrationDeadline: '2026-11-09T23:59:59Z'
      })
    });
    const pendingBody = await pendingRes.json();
    unapprovedPendingId = pendingBody.data.id;
    await fetch(`${baseUrl}/api/v1/events/${unapprovedPendingId}/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${codingHeadToken}` }
    });
  } catch (err) {
    console.error('Error creating unapproved events:', err);
  }

  // ---------------------------------------------------------------------------
  // Test 12: Student cannot see DRAFT event
  // ---------------------------------------------------------------------------
  try {
    // 12a: Not in published listing
    const listRes = await fetch(`${baseUrl}/api/v1/events/published`);
    const listBody = await listRes.json();
    const foundInList = listBody.data.some((e) => e.id === unapprovedDraftId);
    assert.strictEqual(foundInList, false, 'Draft event must NOT appear in published list');

    // 12b: Direct access rejected
    const directRes = await fetch(`${baseUrl}/api/v1/events/${unapprovedDraftId}`, {
      headers: { Authorization: `Bearer ${studentToken}` }
    });
    assert.strictEqual(directRes.status, 403, 'Student cannot view unapproved draft directly');
    recordPass('Test 12: Student cannot see DRAFT event in listing or direct endpoint');
  } catch (err) {
    recordFail('Test 12: Student cannot see DRAFT event', err);
  }

  // ---------------------------------------------------------------------------
  // Test 13: Student cannot see PENDING_APPROVAL event
  // ---------------------------------------------------------------------------
  try {
    const listRes = await fetch(`${baseUrl}/api/v1/events/published`);
    const listBody = await listRes.json();
    const foundInList = listBody.data.some((e) => e.id === unapprovedPendingId);
    assert.strictEqual(foundInList, false, 'Pending event must NOT appear in published list');

    const directRes = await fetch(`${baseUrl}/api/v1/events/${unapprovedPendingId}`, {
      headers: { Authorization: `Bearer ${studentToken}` }
    });
    assert.strictEqual(directRes.status, 403, 'Student cannot view pending event directly');
    recordPass('Test 13: Student cannot see PENDING_APPROVAL event');
  } catch (err) {
    recordFail('Test 13: Student cannot see PENDING_APPROVAL event', err);
  }

  // ---------------------------------------------------------------------------
  // Test 14: Student cannot create an event
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`
      },
      body: JSON.stringify({
        title: 'Student Attempted Event',
        description: 'Should fail',
        category: 'General',
        venue: 'Hall',
        startTime: '2026-11-20T10:00:00Z',
        endTime: '2026-11-20T12:00:00Z',
        capacity: 50,
        registrationDeadline: '2026-11-19T10:00:00Z'
      })
    });
    assert.strictEqual(res.status, 403, 'Student event creation must be rejected with 403');
    recordPass('Test 14: Student cannot create an event (403 Forbidden)');
  } catch (err) {
    recordFail('Test 14: Student cannot create an event', err);
  }

  // ---------------------------------------------------------------------------
  // Test 15: Community Head cannot approve an event
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${unapprovedPendingId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${codingHeadToken}` }
    });
    assert.strictEqual(res.status, 403, 'Community Head approving event must be rejected with 403');
    recordPass('Test 15: Community Head cannot approve an event (403 Forbidden)');
  } catch (err) {
    recordFail('Test 15: Community Head cannot approve an event', err);
  }

  // ---------------------------------------------------------------------------
  // Test 16: Invalid event status transitions are rejected
  // ---------------------------------------------------------------------------
  try {
    // Attempting to submit an already published event
    const res = await fetch(`${baseUrl}/api/v1/events/${createdEventId}/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${codingHeadToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Submitting non-draft event must return 400');
    assert.strictEqual(body.error.code, 'INVALID_STATUS_TRANSITION');
    recordPass('Test 16: Invalid event status transitions are rejected (400 INVALID_STATUS_TRANSITION)');
  } catch (err) {
    recordFail('Test 16: Invalid event status transitions are rejected', err);
  }

  // ---------------------------------------------------------------------------
  // Test 17: Invalid event dates are rejected (endTime <= startTime)
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Broken Date Event',
        description: 'End time is before start time',
        category: 'Technical',
        venue: 'Room 202',
        startTime: '2026-10-25T14:00:00Z',
        endTime: '2026-10-25T13:00:00Z', // Before start time!
        capacity: 50,
        registrationDeadline: '2026-10-24T12:00:00Z'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Invalid date ordering must return 400');
    assert.strictEqual(body.error.code, 'VALIDATION_ERROR');
    recordPass('Test 17: Invalid event dates (endTime <= startTime) rejected with 400');
  } catch (err) {
    recordFail('Test 17: Invalid event dates rejected', err);
  }

  // ---------------------------------------------------------------------------
  // Test 18: Invalid capacity is rejected (capacity <= 0)
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Negative Capacity Event',
        description: 'Invalid capacity test',
        category: 'Technical',
        venue: 'Room 202',
        startTime: '2026-10-25T10:00:00Z',
        endTime: '2026-10-25T12:00:00Z',
        capacity: -10, // Invalid capacity!
        registrationDeadline: '2026-10-24T12:00:00Z'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Negative capacity must return 400');
    assert.strictEqual(body.error.code, 'VALIDATION_ERROR');
    recordPass('Test 18: Invalid capacity (capacity <= 0) rejected with 400');
  } catch (err) {
    recordFail('Test 18: Invalid capacity rejected', err);
  }

  // ---------------------------------------------------------------------------
  // Test 19: Inactive users cannot access protected endpoints
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/my-community`, {
      headers: { Authorization: `Bearer ${inactiveToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 403, 'Inactive account must be rejected with 403');
    assert.strictEqual(body.error.code, 'USER_INACTIVE');
    recordPass('Test 19: Inactive users cannot access protected endpoints (403 USER_INACTIVE)');
  } catch (err) {
    recordFail('Test 19: Inactive users cannot access protected endpoints', err);
  }

  // ---------------------------------------------------------------------------
  // TASK 7 AUTOMATED VERIFICATION: SCENARIOS A THROUGH M
  // ---------------------------------------------------------------------------

  // Create a dedicated DRAFT event for edit & validation testing (Coding Society)
  let editTestDraftId = null;
  try {
    const res = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Initial Draft Event',
        description: 'Testing event editing workflow.',
        category: 'Technical',
        venue: 'Engineering Hall B',
        startTime: '2028-04-10T10:00:00Z',
        endTime: '2028-04-10T14:00:00Z',
        capacity: 100,
        registrationDeadline: '2028-04-09T23:59:59Z'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 201);
    editTestDraftId = body.data.id;
  } catch (err) {
    console.error('Failed to create edit test draft:', err);
  }

  // Scenario A: Community Head can edit own DRAFT event
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${editTestDraftId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Updated Draft Event Title',
        capacity: 250,
        venue: 'Main Auditorium'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Editing draft event should return 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.id, editTestDraftId, 'Must update existing event in-place');
    assert.strictEqual(body.data.title, 'Updated Draft Event Title');
    assert.strictEqual(body.data.capacity, 250);
    assert.strictEqual(body.data.venue, 'Main Auditorium');
    assert.strictEqual(body.data.status, 'DRAFT', 'Event must remain in DRAFT status after edit');
    recordPass('Scenario A: Community Head can edit own DRAFT event');
  } catch (err) {
    recordFail('Scenario A: Community Head can edit own DRAFT event', err);
  }

  // Scenario B: Community Head cannot edit another community's event
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${editTestDraftId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${culturalHeadToken}` // Different community head!
      },
      body: JSON.stringify({
        title: 'Malicious Hijack'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 403, 'Editing another community event must return 403');
    assert.strictEqual(body.error.code, 'FORBIDDEN');
    recordPass("Scenario B: Community Head cannot edit another community's event (403 FORBIDDEN)");
  } catch (err) {
    recordFail("Scenario B: Community Head cannot edit another community's event", err);
  }

  // Scenario C: Community Head cannot edit PENDING_APPROVAL event
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${unapprovedPendingId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Editing Pending Event'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Editing PENDING_APPROVAL event must return 400');
    assert.strictEqual(body.error.code, 'INVALID_STATUS_TRANSITION');
    recordPass('Scenario C: Community Head cannot edit PENDING_APPROVAL event (400 INVALID_STATUS_TRANSITION)');
  } catch (err) {
    recordFail('Scenario C: Community Head cannot edit PENDING_APPROVAL event', err);
  }

  // Scenario D: Community Head can edit own PUBLISHED event (transitions to PENDING_APPROVAL)
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${createdEventId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Full-Stack Hackathon 2026 - Revised',
        venue: 'Computer Center Lab 4'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Editing PUBLISHED event should return 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.id, createdEventId, 'Must update existing event in-place');
    assert.strictEqual(body.data.title, 'Full-Stack Hackathon 2026 - Revised');
    assert.strictEqual(body.data.venue, 'Computer Center Lab 4');
    assert.strictEqual(body.data.status, 'PENDING_APPROVAL', 'Status must transition to PENDING_APPROVAL');
    recordPass('Scenario D: Community Head can edit own PUBLISHED event (transitions to PENDING_APPROVAL)');
  } catch (err) {
    recordFail('Scenario D: Community Head can edit own PUBLISHED event', err);
  }

  // Scenario E: Admin can return PENDING_APPROVAL -> DRAFT
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${unapprovedPendingId}/return-to-draft`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Return to draft should return 200');
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.status, 'DRAFT', 'Status must transition back to DRAFT');

    // Verify it disappeared from Admin pending queue
    const pendingRes = await fetch(`${baseUrl}/api/v1/events/pending-approval`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const pendingBody = await pendingRes.json();
    const foundInPending = pendingBody.data.some((e) => e.id === unapprovedPendingId);
    assert.strictEqual(foundInPending, false, 'Returned event must disappear from pending queue');
    recordPass('Scenario E: Admin can return PENDING_APPROVAL -> DRAFT (and disappears from pending queue)');
  } catch (err) {
    recordFail('Scenario E: Admin can return PENDING_APPROVAL -> DRAFT', err);
  }

  // Scenario F: Returned event becomes editable by its Community Head
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${unapprovedPendingId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'AI Robotics Workshop - Revised & Corrected',
        capacity: 75
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Editing returned event in DRAFT status should return 200');
    assert.strictEqual(body.data.title, 'AI Robotics Workshop - Revised & Corrected');
    assert.strictEqual(body.data.capacity, 75);
    recordPass('Scenario F: Returned event becomes editable by its Community Head');
  } catch (err) {
    recordFail('Scenario F: Returned event becomes editable by its Community Head', err);
  }

  // Scenario G: Returned event can be resubmitted
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${unapprovedPendingId}/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${codingHeadToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Resubmitting edited draft must return 200');
    assert.strictEqual(body.data.status, 'PENDING_APPROVAL');
    recordPass('Scenario G: Returned event can be resubmitted (PENDING_APPROVAL)');
  } catch (err) {
    recordFail('Scenario G: Returned event can be resubmitted', err);
  }

  // Scenario H: Past startTime is rejected
  try {
    const res = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Past Start Time Event',
        description: 'Event in the past',
        category: 'Technical',
        venue: 'Room 101',
        startTime: '2020-01-01T10:00:00Z',
        endTime: '2020-01-01T12:00:00Z',
        capacity: 50,
        registrationDeadline: '2019-12-31T23:59:59Z'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Past startTime must return 400');
    assert.strictEqual(body.error.code, 'VALIDATION_ERROR');
    assert(body.error.message.includes('startTime cannot be in the past'), 'Error message must specify past startTime');
    recordPass('Scenario H: Past startTime is rejected with 400 VALIDATION_ERROR');
  } catch (err) {
    recordFail('Scenario H: Past startTime is rejected', err);
  }

  // Scenario I: Past registrationDeadline is rejected
  try {
    const res = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Past Deadline Event',
        description: 'Event with past deadline',
        category: 'Technical',
        venue: 'Room 101',
        startTime: '2028-06-01T10:00:00Z',
        endTime: '2028-06-01T12:00:00Z',
        capacity: 50,
        registrationDeadline: '2020-01-01T10:00:00Z' // In the past!
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Past registrationDeadline must return 400');
    assert.strictEqual(body.error.code, 'VALIDATION_ERROR');
    assert(body.error.message.includes('registrationDeadline cannot be in the past'), 'Error message must specify past deadline');
    recordPass('Scenario I: Past registrationDeadline is rejected with 400 VALIDATION_ERROR');
  } catch (err) {
    recordFail('Scenario I: Past registrationDeadline is rejected', err);
  }

  // Scenario J: endTime <= startTime is rejected
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${editTestDraftId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        startTime: '2028-07-01T14:00:00Z',
        endTime: '2028-07-01T13:00:00Z' // Before startTime!
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'endTime <= startTime on edit must return 400');
    assert.strictEqual(body.error.code, 'VALIDATION_ERROR');
    assert(body.error.message.includes('endTime must be after startTime'), 'Error message must specify endTime after startTime');
    recordPass('Scenario J: endTime <= startTime is rejected on edit');
  } catch (err) {
    recordFail('Scenario J: endTime <= startTime is rejected', err);
  }

  // Scenario K: registrationDeadline > startTime is rejected
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${editTestDraftId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        startTime: '2028-08-01T10:00:00Z',
        endTime: '2028-08-01T14:00:00Z',
        registrationDeadline: '2028-08-01T12:00:00Z' // After startTime!
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'registrationDeadline > startTime must return 400');
    assert.strictEqual(body.error.code, 'VALIDATION_ERROR');
    assert(body.error.message.includes('registrationDeadline must be before or equal to startTime'), 'Error message must specify deadline relation');
    recordPass('Scenario K: registrationDeadline > startTime is rejected with 400 VALIDATION_ERROR');
  } catch (err) {
    recordFail('Scenario K: registrationDeadline > startTime is rejected', err);
  }

  // Scenario L: Student cannot edit an event
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${editTestDraftId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`
      },
      body: JSON.stringify({
        title: 'Student Tampering Attempt'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 403, 'Student editing an event must return 403');
    assert.strictEqual(body.error.code, 'FORBIDDEN');
    recordPass('Scenario L: Student cannot edit an event (403 FORBIDDEN)');
  } catch (err) {
    recordFail('Scenario L: Student cannot edit an event', err);
  }

  // Scenario M: Existing approve/publish workflow still passes
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${unapprovedPendingId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Admin approval of resubmitted event must return 200');
    assert.strictEqual(body.data.status, 'PUBLISHED');

    // Student can see published event in live listing
    const publishedRes = await fetch(`${baseUrl}/api/v1/events/published`, {
      headers: { Authorization: `Bearer ${studentToken}` }
    });
    const publishedBody = await publishedRes.json();
    const foundPublished = publishedBody.data.some((e) => e.id === unapprovedPendingId);
    assert.strictEqual(foundPublished, true, 'Student must see the published resubmitted event');
    recordPass('Scenario M: Existing approve/publish workflow still passes');
  } catch (err) {
    recordFail('Scenario M: Existing approve/publish workflow still passes', err);
  }

  // ===========================================================================
  // CHECKPOINT B-2a: PUBLISHED EVENT EDITING & CAPACITY GUARD TESTS
  // Scenarios A through N
  // ===========================================================================

  // Dedicated Published Event Setup for B-2a
  let b2aEventId = null;
  try {
    const res = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'B-2a Coding Hackathon',
        description: 'Testing published event editing and capacity safety guard.',
        category: 'Technical',
        venue: 'Engineering Hall C',
        startTime: '2028-10-10T10:00:00Z',
        endTime: '2028-10-10T18:00:00Z',
        capacity: 100,
        registrationDeadline: '2028-10-09T23:59:59Z',
        isCertificateEnabled: true
      })
    });
    const body = await res.json();
    b2aEventId = body.data.id;

    // Submit -> PENDING_APPROVAL
    await fetch(`${baseUrl}/api/v1/events/${b2aEventId}/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${codingHeadToken}` }
    });

    // Admin approves -> PUBLISHED
    await fetch(`${baseUrl}/api/v1/events/${b2aEventId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });

    // Populate 75 active registrations
    for (let i = 1; i <= 75; i++) {
      mockRegistrations.push({
        id: `reg-b2a-${i}`,
        eventId: b2aEventId,
        userId: `student-user-${i}`,
        status: 'REGISTERED',
        registeredAt: new Date()
      });
    }

    // Populate 2 event coordinators
    mockCoordinators.push(
      {
        id: 'coord-b2a-1',
        eventId: b2aEventId,
        userId: 'student-coord-1',
        isActive: true,
        assignedBy: '22222222-2222-2222-2222-222222222222',
        createdAt: new Date()
      },
      {
        id: 'coord-b2a-2',
        eventId: b2aEventId,
        userId: 'student-coord-2',
        isActive: true,
        assignedBy: '22222222-2222-2222-2222-222222222222',
        createdAt: new Date()
      }
    );
  } catch (err) {
    console.error('Failed to set up B-2a event fixture:', err);
  }

  // B-2a Test B: Community Head cannot edit another community's PUBLISHED event (403)
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${b2aEventId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${culturalHeadToken}` // Different community head!
      },
      body: JSON.stringify({
        title: 'Cultural Head Hijack Attempt'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 403, 'Editing another community published event must return 403');
    assert.strictEqual(body.error.code, 'FORBIDDEN');
    recordPass("B-2a Scenario B: Community Head cannot edit another community's PUBLISHED event (403 FORBIDDEN)");
  } catch (err) {
    recordFail("B-2a Scenario B: Community Head cannot edit another community's PUBLISHED event", err);
  }

  // B-2a Test D: Community Head cannot edit COMPLETED event (400 INVALID_STATUS_TRANSITION)
  let completedEventId = null;
  try {
    const res = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Completed Test Event',
        description: 'Event to test completed status edit restriction.',
        category: 'Technical',
        venue: 'Room 303',
        startTime: '2028-11-01T10:00:00Z',
        endTime: '2028-11-01T14:00:00Z',
        capacity: 50,
        registrationDeadline: '2028-10-31T23:59:59Z'
      })
    });
    const body = await res.json();
    completedEventId = body.data.id;
    // Set status to COMPLETED
    const compEvent = mockEvents.find((e) => e.id === completedEventId);
    compEvent.status = 'COMPLETED';

    const editRes = await fetch(`${baseUrl}/api/v1/events/${completedEventId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({ title: 'Attempt Edit Completed' })
    });
    const editBody = await editRes.json();
    assert.strictEqual(editRes.status, 400, 'Editing COMPLETED event must return 400');
    assert.strictEqual(editBody.error.code, 'INVALID_STATUS_TRANSITION');
    recordPass('B-2a Scenario D: Community Head cannot edit COMPLETED event (400 INVALID_STATUS_TRANSITION)');
  } catch (err) {
    recordFail('B-2a Scenario D: Community Head cannot edit COMPLETED event', err);
  }

  // B-2a Test E: Community Head cannot edit CANCELLED event (400 INVALID_STATUS_TRANSITION)
  let cancelledEventId = null;
  try {
    const res = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Cancelled Test Event',
        description: 'Event to test cancelled status edit restriction.',
        category: 'Technical',
        venue: 'Room 304',
        startTime: '2028-11-05T10:00:00Z',
        endTime: '2028-11-05T14:00:00Z',
        capacity: 50,
        registrationDeadline: '2028-11-04T23:59:59Z'
      })
    });
    const body = await res.json();
    cancelledEventId = body.data.id;
    // Set status to CANCELLED
    const cancEvent = mockEvents.find((e) => e.id === cancelledEventId);
    cancEvent.status = 'CANCELLED';

    const editRes = await fetch(`${baseUrl}/api/v1/events/${cancelledEventId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({ title: 'Attempt Edit Cancelled' })
    });
    const editBody = await editRes.json();
    assert.strictEqual(editRes.status, 400, 'Editing CANCELLED event must return 400');
    assert.strictEqual(editBody.error.code, 'INVALID_STATUS_TRANSITION');
    recordPass('B-2a Scenario E: Community Head cannot edit CANCELLED event (400 INVALID_STATUS_TRANSITION)');
  } catch (err) {
    recordFail('B-2a Scenario E: Community Head cannot edit CANCELLED event', err);
  }

  // B-2a Test F: Capacity below active registrations rejected (CAPACITY_TOO_LOW)
  // b2aEventId has 75 active registrations. Attempting to set capacity to 70 must be rejected.
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${b2aEventId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        capacity: 70
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Reducing capacity below active registrations must return 400');
    assert.strictEqual(body.error.code, 'CAPACITY_TOO_LOW');

    // Verify existing registrations remain unchanged
    const activeCount = mockRegistrations.filter(r => r.eventId === b2aEventId && r.status === 'REGISTERED').length;
    assert.strictEqual(activeCount, 75, 'Active registrations must remain unchanged (75)');

    // Verify event status remained PUBLISHED (not modified due to failure)
    const targetEvent = mockEvents.find(e => e.id === b2aEventId);
    assert.strictEqual(targetEvent.status, 'PUBLISHED', 'Event must remain PUBLISHED on rejected edit');
    recordPass('B-2a Scenario F: Capacity below active registrations rejected (400 CAPACITY_TOO_LOW) & data unchanged');
  } catch (err) {
    recordFail('B-2a Scenario F: Capacity below active registrations rejected', err);
  }

  // B-2a Test G & A: Capacity exactly equal to active registration count succeeds (200, status -> PENDING_APPROVAL)
  // b2aEventId has 75 registrations. Setting capacity to exactly 75 must succeed!
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${b2aEventId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'B-2a Coding Hackathon - Capacity 75',
        capacity: 75
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Capacity equal to active registrations must return 200');
    assert.strictEqual(body.data.id, b2aEventId, 'Event ID must be preserved');
    assert.strictEqual(body.data.capacity, 75, 'Capacity must be updated to 75');
    assert.strictEqual(body.data.title, 'B-2a Coding Hackathon - Capacity 75');
    assert.strictEqual(body.data.status, 'PENDING_APPROVAL', 'Status must transition from PUBLISHED to PENDING_APPROVAL');
    recordPass('B-2a Scenario G & A: Community Head edits own PUBLISHED event with capacity == active registrations (succeeds -> PENDING_APPROVAL)');
  } catch (err) {
    recordFail('B-2a Scenario G & A: Capacity equal to active registration count', err);
  }

  // B-2a Test C: Community Head cannot edit PENDING_APPROVAL event
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${b2aEventId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Tampering while in PENDING_APPROVAL'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Editing PENDING_APPROVAL event must return 400');
    assert.strictEqual(body.error.code, 'INVALID_STATUS_TRANSITION');
    recordPass('B-2a Scenario C: Community Head cannot edit PENDING_APPROVAL event (400 INVALID_STATUS_TRANSITION)');
  } catch (err) {
    recordFail('B-2a Scenario C: Community Head cannot edit PENDING_APPROVAL event', err);
  }

  // B-2a Test I: Existing registrations remain intact after published-event edit
  try {
    const activeRegs = mockRegistrations.filter(r => r.eventId === b2aEventId && r.status === 'REGISTERED');
    assert.strictEqual(activeRegs.length, 75, 'All 75 registrations must remain intact');
    recordPass('B-2a Scenario I: Existing registrations remain intact after published-event edit');
  } catch (err) {
    recordFail('B-2a Scenario I: Existing registrations remain intact', err);
  }

  // B-2a Test J: Existing coordinator assignments remain intact
  try {
    const coords = mockCoordinators.filter(c => c.eventId === b2aEventId);
    assert.strictEqual(coords.length, 2, 'All coordinator assignments must remain intact');
    recordPass('B-2a Scenario J: Existing coordinator assignments remain intact');
  } catch (err) {
    recordFail('B-2a Scenario J: Existing coordinator assignments remain intact', err);
  }

  // B-2a Test K: Edited event no longer appears in published discovery while pending approval
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/published`);
    const body = await res.json();
    assert.strictEqual(res.status, 200);
    const found = body.data.some(e => e.id === b2aEventId);
    assert.strictEqual(found, false, 'Edited event in PENDING_APPROVAL must NOT appear in published discovery');
    recordPass('B-2a Scenario K: Edited event no longer appears in published discovery while pending approval');
  } catch (err) {
    recordFail('B-2a Scenario K: Edited event no longer appears in published discovery', err);
  }

  // B-2a Test L: New registration is rejected while event is pending approval
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${b2aEventId}/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`
      }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Registration on PENDING_APPROVAL event must return 400');
    assert.strictEqual(body.error.code, 'EVENT_NOT_AVAILABLE');
    recordPass('B-2a Scenario L: New registration is rejected while event is pending approval (400 EVENT_NOT_AVAILABLE)');
  } catch (err) {
    recordFail('B-2a Scenario L: New registration is rejected while event is pending approval', err);
  }

  // B-2a Test M: Admin can approve the edited event -> status becomes PUBLISHED
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${b2aEventId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Admin approval of edited event must return 200');
    assert.strictEqual(body.data.status, 'PUBLISHED', 'Status must return to PUBLISHED');

    // Confirm it reappears in published discovery
    const pubRes = await fetch(`${baseUrl}/api/v1/events/published`);
    const pubBody = await pubRes.json();
    const found = pubBody.data.some(e => e.id === b2aEventId);
    assert.strictEqual(found, true, 'Approved event must reappear in published discovery');
    recordPass('B-2a Scenario M: Admin can approve the edited event (status becomes PUBLISHED & reappears in discovery)');
  } catch (err) {
    recordFail('B-2a Scenario M: Admin can approve the edited event', err);
  }

  // B-2a Test H: Capacity greater than active registration count succeeds
  // Event is now PUBLISHED again with capacity 75 and 75 registrations.
  // Setting capacity to 120 (> 75) must succeed!
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${b2aEventId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        capacity: 120
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Capacity greater than active registrations must return 200');
    assert.strictEqual(body.data.capacity, 120);
    assert.strictEqual(body.data.status, 'PENDING_APPROVAL');
    recordPass('B-2a Scenario H: Capacity greater than active registration count succeeds (200, status -> PENDING_APPROVAL)');
  } catch (err) {
    recordFail('B-2a Scenario H: Capacity greater than active registration count succeeds', err);
  }

  // B-2a Test N: Admin can reject the edited event -> status becomes DRAFT
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${b2aEventId}/reject`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ reason: 'Reverting for adjustments' })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200, 'Admin rejection of edited event must return 200');
    assert.strictEqual(body.data.status, 'DRAFT', 'Status must transition to DRAFT');
    recordPass('B-2a Scenario N: Admin can reject the edited event (status becomes DRAFT)');
  } catch (err) {
    recordFail('B-2a Scenario N: Admin can reject the edited event', err);
  }

  // Cleanup
  prisma.user.findUnique = originalUserFindUnique;
  prisma.community.findUnique = originalCommunityFindUnique;
  prisma.community.findMany = originalCommunityFindMany;
  prisma.community.create = originalCommunityCreate;
  prisma.communityHead.findUnique = originalCommunityHeadFindUnique;
  prisma.communityHead.upsert = originalCommunityHeadUpsert;
  prisma.event.create = originalEventCreate;
  prisma.event.findUnique = originalEventFindUnique;
  prisma.event.findMany = originalEventFindMany;
  prisma.event.update = originalEventUpdate;
  if (originalEventRegistrationCount) prisma.eventRegistration.count = originalEventRegistrationCount;
  if (originalEventRegistrationFindMany) prisma.eventRegistration.findMany = originalEventRegistrationFindMany;
  if (originalEventRegistrationCreate) prisma.eventRegistration.create = originalEventRegistrationCreate;
  if (originalEventCoordinatorFindMany) prisma.eventCoordinatorAssignment.findMany = originalEventCoordinatorFindMany;
  if (originalTransaction) prisma.$transaction = originalTransaction;
  if (originalNotificationCreateMany) prisma.notification.createMany = originalNotificationCreateMany;

  await new Promise((resolve) => server.close(resolve));

  console.log('\n================================================================');
  console.log(`  PHASE 3 TEST RESULTS: ${passedTests} / ${totalTests} TESTS PASSED`);
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal Phase 3 test failure:', err);
  process.exit(1);
});
