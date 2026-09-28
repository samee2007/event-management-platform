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
        if (where.communityId && e.communityId !== where.communityId) return false;
        if (where.status && e.status !== where.status) return false;
        return true;
      })
      .map((e) => {
        const community = mockCommunities.find((c) => c.id === e.communityId);
        const creator = mockUsers.find((u) => u.id === e.createdBy);
        return { ...e, community, creator };
      });
  };

  prisma.event.update = async ({ where, data }) => {
    const event = mockEvents.find((e) => e.id === where.id);
    if (!event) throw new Error('Event not found');
    Object.assign(event, data, { updatedAt: new Date() });
    const community = mockCommunities.find((c) => c.id === event.communityId);
    return { ...event, community: { id: community.id, name: community.name } };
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

  // Scenario D: Community Head cannot edit PUBLISHED event
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${createdEventId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${codingHeadToken}`
      },
      body: JSON.stringify({
        title: 'Editing Published Event'
      })
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Editing PUBLISHED event must return 400');
    assert.strictEqual(body.error.code, 'INVALID_STATUS_TRANSITION');
    recordPass('Scenario D: Community Head cannot edit PUBLISHED event (400 INVALID_STATUS_TRANSITION)');
  } catch (err) {
    recordFail('Scenario D: Community Head cannot edit PUBLISHED event', err);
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
