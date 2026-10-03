const assert = require('assert');
const http = require('http');
const app = require('../app');
const prisma = require('../config/prisma');
const { hashPassword } = require('../utils/password');
const { signAccessToken } = require('../utils/jwt');

/**
 * CHECKPOINT B-2b: IN-APP EVENT-CHANGE NOTIFICATIONS TEST SUITE
 *
 * Verifies all 15 required business scenarios:
 *  1. New DRAFT event approved for first publication -> NO EVENT_CHANGE notifications
 *  2. Existing PUBLISHED event edited -> becomes PENDING_APPROVAL
 *  3. Admin approves edited published event -> EVENT_CHANGE notifications created
 *  4. Multiple active registered students -> each receives exactly one notification
 *  5. CANCELLED registration -> receives no notification
 *  6. Inactive user -> receives no notification
 *  7. Student unrelated to the event -> receives no notification
 *  8. Admin rejects/returns edited published event -> NO EVENT_CHANGE notification
 *  9. Event merely enters PENDING_APPROVAL -> NO notification
 * 10. Repeated/duplicate approval attempt -> rejected, no duplicate notifications
 * 11. Student GET /notifications -> receives only their own notifications
 * 12. Student cannot access another student's notifications
 * 13. Student can mark own notification as read
 * 14. Student cannot mark another student's notification as read (403 FORBIDDEN)
 * 15. Another legitimate future edit/reapproval -> creates a new EVENT_CHANGE notification
 * 16. Student can mark all notifications as read (PATCH /read-all)
 * 17. Unauthenticated request to /notifications rejected (401 MISSING_TOKEN)
 */

async function runTests() {
  console.log('================================================================');
  console.log('  STARTING CHECKPOINT B-2b NOTIFICATION TEST SUITE');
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
      name: 'Student Charlie (Cancelled)',
      email: 'charlie@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: true
    },
    {
      id: '44444444-4444-4444-4444-444444444444',
      name: 'Student Inactive',
      email: 'inactive@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: false
    },
    {
      id: '44444444-4444-4444-4444-444444444445',
      name: 'Student Unrelated Dave',
      email: 'dave@college.edu',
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
    }
  ];

  const mockEvents = [];
  const mockRegistrations = [];
  const mockNotifications = [];

  // Wire Prisma Mock Operations
  const originalUserFindUnique = prisma.user.findUnique;
  const originalCommunityFindUnique = prisma.community.findUnique;
  const originalCommunityHeadFindUnique = prisma.communityHead.findUnique;
  const originalEventCreate = prisma.event.create;
  const originalEventFindUnique = prisma.event.findUnique;
  const originalEventFindMany = prisma.event.findMany;
  const originalEventUpdate = prisma.event.update;
  const originalEventRegistrationFindMany = prisma.eventRegistration?.findMany;
  const originalEventRegistrationCount = prisma.eventRegistration?.count;
  const originalNotificationCreateMany = prisma.notification?.createMany;
  const originalNotificationFindMany = prisma.notification?.findMany;
  const originalNotificationFindUnique = prisma.notification?.findUnique;
  const originalNotificationUpdate = prisma.notification?.update;
  const originalNotificationUpdateMany = prisma.notification?.updateMany;
  const originalTransaction = prisma.$transaction;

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
    return mockEvents.filter((e) => {
      if (where?.status && e.status !== where.status) return false;
      return true;
    }).map((e) => {
      const community = mockCommunities.find((c) => c.id === e.communityId);
      return { ...e, community };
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
      if (where?.user?.isActive !== undefined) {
        const u = mockUsers.find((user) => user.id === r.userId);
        if (!u || u.isActive !== where.user.isActive) return false;
      }
      return true;
    });
  };

  if (!prisma.notification) prisma.notification = {};
  prisma.notification.createMany = async ({ data }) => {
    const created = data.map((d) => ({
      id: `notif-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      ...d,
      createdAt: new Date(),
      readAt: null
    }));
    mockNotifications.push(...created);
    return { count: created.length };
  };

  prisma.notification.findMany = async ({ where, orderBy }) => {
    let result = mockNotifications.filter((n) => {
      if (where?.userId && n.userId !== where.userId) return false;
      if (where?.isRead !== undefined && n.isRead !== where.isRead) return false;
      return true;
    });
    if (orderBy?.createdAt === 'desc') {
      result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }
    return result.map((n) => {
      const evt = mockEvents.find((e) => e.id === n.eventId);
      return {
        ...n,
        event: evt ? { id: evt.id, title: evt.title, status: evt.status } : null
      };
    });
  };

  prisma.notification.findUnique = async ({ where }) => {
    return mockNotifications.find((n) => n.id === where.id) || null;
  };

  prisma.notification.update = async ({ where, data }) => {
    const notif = mockNotifications.find((n) => n.id === where.id);
    if (!notif) throw new Error('Notification not found');
    Object.assign(notif, data);
    return notif;
  };

  prisma.notification.updateMany = async ({ where, data }) => {
    let count = 0;
    mockNotifications.forEach((n) => {
      if (where?.userId && n.userId !== where.userId) return;
      if (where?.isRead !== undefined && n.isRead !== where.isRead) return;
      Object.assign(n, data);
      count++;
    });
    return { count };
  };

  prisma.$transaction = async (fn) => {
    if (typeof fn === 'function') {
      return fn(prisma);
    }
    return Promise.all(fn);
  };

  // Start ephemeral HTTP server
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Generate test JWT tokens
  const adminToken = signAccessToken({ userId: '11111111-1111-1111-1111-111111111111', role: 'ADMIN' });
  const headToken = signAccessToken({ userId: '22222222-2222-2222-2222-222222222222', role: 'COMMUNITY_HEAD' });
  const aliceToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444441', role: 'STUDENT' });
  const bobToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444442', role: 'STUDENT' });
  const charlieToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444443', role: 'STUDENT' });
  const daveToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444445', role: 'STUDENT' });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 1: New DRAFT event approved for first publication -> NO notifications
  // ---------------------------------------------------------------------------
  let newEventId = null;
  try {
    const createRes = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${headToken}`
      },
      body: JSON.stringify({
        title: 'Brand New Coding Workshop',
        description: 'First-time brand new event.',
        category: 'Technical',
        venue: 'Lab 1',
        startTime: '2028-10-15T10:00:00Z',
        endTime: '2028-10-15T12:00:00Z',
        capacity: 50,
        registrationDeadline: '2028-10-14T23:59:59Z'
      })
    });
    const createBody = await createRes.json();
    assert.strictEqual(createRes.status, 201);
    newEventId = createBody.data.id;

    // Submit DRAFT -> PENDING_APPROVAL
    await fetch(`${baseUrl}/api/v1/events/${newEventId}/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${headToken}` }
    });

    // Admin approves first-time event
    const approveRes = await fetch(`${baseUrl}/api/v1/events/${newEventId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(approveRes.status, 200);

    // Verify ZERO EVENT_CHANGE notifications exist
    const notificationsCount = mockNotifications.filter((n) => n.eventId === newEventId).length;
    assert.strictEqual(notificationsCount, 0, 'First publication must NOT create EVENT_CHANGE notifications');
    recordPass('Scenario 1: New DRAFT event approved for first publication creates NO EVENT_CHANGE notifications');
  } catch (err) {
    recordFail('Scenario 1: New DRAFT event approved for first publication', err);
  }

  // ---------------------------------------------------------------------------
  // SET UP FIXTURE: Event with registrations to be edited
  // ---------------------------------------------------------------------------
  let targetEventId = null;
  try {
    const createRes = await fetch(`${baseUrl}/api/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${headToken}`
      },
      body: JSON.stringify({
        title: 'AI & Innovation Hackathon 2026',
        description: 'Annual competitive hackathon.',
        category: 'Technical',
        venue: 'Auditorium A',
        startTime: '2028-11-20T09:00:00Z',
        endTime: '2028-11-20T18:00:00Z',
        capacity: 100,
        registrationDeadline: '2028-11-19T23:59:59Z'
      })
    });
    const createBody = await createRes.json();
    targetEventId = createBody.data.id;

    // Submit & Approve to PUBLISHED
    await fetch(`${baseUrl}/api/v1/events/${targetEventId}/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${headToken}` }
    });
    await fetch(`${baseUrl}/api/v1/events/${targetEventId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });

    // Populate active and special registrations
    mockRegistrations.push(
      // Alice: Active registered
      {
        id: 'reg-alice',
        eventId: targetEventId,
        userId: '44444444-4444-4444-4444-444444444441',
        status: 'REGISTERED',
        registeredAt: new Date('2028-10-01T10:00:00Z')
      },
      // Bob: Active registered
      {
        id: 'reg-bob',
        eventId: targetEventId,
        userId: '44444444-4444-4444-4444-444444444442',
        status: 'REGISTERED',
        registeredAt: new Date('2028-10-01T10:05:00Z')
      },
      // Charlie: Cancelled registration
      {
        id: 'reg-charlie',
        eventId: targetEventId,
        userId: '44444444-4444-4444-4444-444444444443',
        status: 'CANCELLED',
        registeredAt: new Date('2028-10-01T10:10:00Z'),
        cancelledAt: new Date('2028-10-02T10:00:00Z')
      },
      // Inactive Student
      {
        id: 'reg-inactive',
        eventId: targetEventId,
        userId: '44444444-4444-4444-4444-444444444444',
        status: 'REGISTERED',
        registeredAt: new Date('2028-10-01T10:15:00Z')
      }
    );
  } catch (err) {
    console.error('Fixture setup failed:', err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 2: Existing PUBLISHED event edited -> becomes PENDING_APPROVAL
  // ---------------------------------------------------------------------------
  try {
    const editRes = await fetch(`${baseUrl}/api/v1/events/${targetEventId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${headToken}`
      },
      body: JSON.stringify({
        title: 'AI & Innovation Hackathon 2026 (Updated Venue)',
        venue: 'Grand Multipurpose Hall',
        capacity: 120
      })
    });
    const editBody = await editRes.json();
    assert.strictEqual(editRes.status, 200);
    assert.strictEqual(editBody.data.status, 'PENDING_APPROVAL');
    recordPass('Scenario 2: Existing PUBLISHED event edited transitions to PENDING_APPROVAL');
  } catch (err) {
    recordFail('Scenario 2: Existing PUBLISHED event edited', err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 9: Event merely enters PENDING_APPROVAL -> NO notification
  // ---------------------------------------------------------------------------
  try {
    const pendingNotifs = mockNotifications.filter((n) => n.eventId === targetEventId);
    assert.strictEqual(pendingNotifs.length, 0, 'Entering PENDING_APPROVAL must NOT create notifications');
    recordPass('Scenario 9: Event merely entering PENDING_APPROVAL generates NO notification');
  } catch (err) {
    recordFail('Scenario 9: Event merely entering PENDING_APPROVAL', err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 8: Admin rejects/returns edited published event -> NO notification
  // ---------------------------------------------------------------------------
  try {
    // Reject event -> returns to DRAFT
    const rejectRes = await fetch(`${baseUrl}/api/v1/events/${targetEventId}/reject`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ reason: 'Need further clarification on venue' })
    });
    const rejectBody = await rejectRes.json();
    assert.strictEqual(rejectRes.status, 200);
    assert.strictEqual(rejectBody.data.status, 'DRAFT');

    const notifsAfterReject = mockNotifications.filter((n) => n.eventId === targetEventId);
    assert.strictEqual(notifsAfterReject.length, 0, 'Admin rejection/return to DRAFT must NOT create notifications');
    recordPass('Scenario 8: Admin rejects/returns edited published event to DRAFT without creating notifications');

    // Resubmit event to PENDING_APPROVAL for subsequent approval test
    await fetch(`${baseUrl}/api/v1/events/${targetEventId}/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${headToken}` }
    });
  } catch (err) {
    recordFail('Scenario 8: Admin rejects edited event', err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 3, 4, 5, 6, 7: Admin APPROVES edited published event
  // ---------------------------------------------------------------------------
  try {
    const approveRes = await fetch(`${baseUrl}/api/v1/events/${targetEventId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const approveBody = await approveRes.json();
    assert.strictEqual(approveRes.status, 200);
    assert.strictEqual(approveBody.data.status, 'PUBLISHED');

    // Scenario 3: EVENT_CHANGE notifications created
    const notifs = mockNotifications.filter((n) => n.eventId === targetEventId);
    assert.strictEqual(notifs.length, 2, 'Exactly 2 active registered students must be notified');
    recordPass('Scenario 3: Admin approves edited published event and creates EVENT_CHANGE notifications');

    // Scenario 4: Multiple active registered students (Alice & Bob) each receive exactly one notification
    const aliceNotifs = notifs.filter((n) => n.userId === '44444444-4444-4444-4444-444444444441');
    const bobNotifs = notifs.filter((n) => n.userId === '44444444-4444-4444-4444-444444444442');
    assert.strictEqual(aliceNotifs.length, 1, 'Alice must receive exactly 1 notification');
    assert.strictEqual(bobNotifs.length, 1, 'Bob must receive exactly 1 notification');
    assert.strictEqual(aliceNotifs[0].type, 'EVENT_CHANGE');
    assert.ok(aliceNotifs[0].message.includes('AI & Innovation Hackathon 2026 (Updated Venue)'), 'Message must contain event title');
    assert.ok(aliceNotifs[0].message.includes('approved by the administrator'), 'Message must mention administrator approval');
    assert.strictEqual(aliceNotifs[0].isRead, false);
    recordPass('Scenario 4: Multiple active registered students each receive exactly one notification with dynamic content');

    // Scenario 5: CANCELLED registration (Charlie) receives no notification
    const charlieNotifs = notifs.filter((n) => n.userId === '44444444-4444-4444-4444-444444444443');
    assert.strictEqual(charlieNotifs.length, 0, 'Cancelled registrant Charlie must receive NO notification');
    recordPass('Scenario 5: Cancelled registration receives no notification');

    // Scenario 6: Inactive user receives no notification
    const inactiveNotifs = notifs.filter((n) => n.userId === '44444444-4444-4444-4444-444444444444');
    assert.strictEqual(inactiveNotifs.length, 0, 'Inactive user must receive NO notification');
    recordPass('Scenario 6: Inactive user receives no notification');

    // Scenario 7: Student who is unrelated to the event receives no notification
    const daveNotifs = notifs.filter((n) => n.userId === '44444444-4444-4444-4444-444444444445');
    assert.strictEqual(daveNotifs.length, 0, 'Unrelated student Dave must receive NO notification');
    recordPass('Scenario 7: Unrelated student receives no notification');
  } catch (err) {
    recordFail('Scenario 3-7: Admin approves edited published event', err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 10: Repeated/duplicate approval attempt
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/events/${targetEventId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 400, 'Duplicate approval attempt on PUBLISHED event must be rejected with 400');
    assert.strictEqual(body.error.code, 'INVALID_STATUS_TRANSITION');

    // Verify no new duplicate notifications were added
    const notifs = mockNotifications.filter((n) => n.eventId === targetEventId);
    assert.strictEqual(notifs.length, 2, 'Duplicate approval attempt must NOT add duplicate notifications');
    recordPass('Scenario 10: Repeated/duplicate approval attempt rejected with 400 and creates no duplicates');
  } catch (err) {
    recordFail('Scenario 10: Repeated approval attempt', err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 11: Student GET notifications -> receives only their own
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/notifications`, {
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(body.success, true);
    assert.strictEqual(Array.isArray(body.data), true);
    assert.strictEqual(body.data.length, 1);
    assert.strictEqual(body.data[0].userId, '44444444-4444-4444-4444-444444444441');
    assert.strictEqual(body.data[0].type, 'EVENT_CHANGE');
    recordPass('Scenario 11: Student GET /api/v1/notifications receives only their own notifications');
  } catch (err) {
    recordFail('Scenario 11: Student GET notifications', err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 12: Student cannot access another student's notifications
  // ---------------------------------------------------------------------------
  try {
    // Dave has 0 notifications
    const res = await fetch(`${baseUrl}/api/v1/notifications`, {
      headers: { Authorization: `Bearer ${daveToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(body.data.length, 0, "Dave must see 0 notifications (cannot access Alice's)");
    recordPass("Scenario 12: Student cannot access another student's notifications in list endpoint");
  } catch (err) {
    recordFail('Scenario 12: Student isolation', err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 13: Student can mark own notification as read
  // ---------------------------------------------------------------------------
  let aliceNotifId = null;
  try {
    const aliceNotif = mockNotifications.find((n) => n.userId === '44444444-4444-4444-4444-444444444441');
    aliceNotifId = aliceNotif.id;

    const res = await fetch(`${baseUrl}/api/v1/notifications/${aliceNotifId}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(body.data.isRead, true);

    // Verify persisted read state
    const refreshed = mockNotifications.find((n) => n.id === aliceNotifId);
    assert.strictEqual(refreshed.isRead, true);
    recordPass('Scenario 13: Student can mark own notification as read');
  } catch (err) {
    recordFail('Scenario 13: Student mark own notification read', err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 14: Student cannot mark another student's notification as read
  // ---------------------------------------------------------------------------
  try {
    // Bob attempts to mark Alice's notification as read
    const res = await fetch(`${baseUrl}/api/v1/notifications/${aliceNotifId}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 403, 'Marking another student notification read must return 403 FORBIDDEN');
    assert.strictEqual(body.error.code, 'FORBIDDEN');
    recordPass("Scenario 14: Student cannot mark another student's notification as read (403 FORBIDDEN)");
  } catch (err) {
    recordFail("Scenario 14: Cross-student mark as read attempt", err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 15: Another legitimate future edit/reapproval can create new notification
  // ---------------------------------------------------------------------------
  try {
    // Community Head edits event again (PUBLISHED -> PENDING_APPROVAL)
    const editRes = await fetch(`${baseUrl}/api/v1/events/${targetEventId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${headToken}`
      },
      body: JSON.stringify({
        title: 'AI & Innovation Hackathon 2026 (Final Schedule)',
        capacity: 150
      })
    });
    assert.strictEqual(editRes.status, 200);

    // Admin approves the second revision
    const approveRes = await fetch(`${baseUrl}/api/v1/events/${targetEventId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(approveRes.status, 200);

    // Alice and Bob should each have 2 notifications now (1 previous + 1 new)
    const aliceAllNotifs = mockNotifications.filter((n) => n.userId === '44444444-4444-4444-4444-444444444441');
    assert.strictEqual(aliceAllNotifs.length, 2, 'Alice should receive a second notification for legitimate future reapproval');
    const newNotif = aliceAllNotifs.find((n) => n.title.includes('Final Schedule'));
    assert.ok(newNotif, 'New notification for second revision must exist');
    assert.strictEqual(newNotif.isRead, false);
    recordPass('Scenario 15: Another legitimate future edit/reapproval creates a new EVENT_CHANGE notification');
  } catch (err) {
    recordFail('Scenario 15: Future legitimate reapproval', err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 16: Student can mark all notifications as read (PATCH /read-all)
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/notifications/read-all`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const body = await res.json();
    assert.strictEqual(res.status, 200);
    assert.strictEqual(body.success, true);

    const aliceNotifs = mockNotifications.filter((n) => n.userId === '44444444-4444-4444-4444-444444444441');
    assert.ok(aliceNotifs.every((n) => n.isRead === true), 'All Alice notifications must be marked isRead: true');
    recordPass('Scenario 16: Student can mark all notifications as read (PATCH /read-all)');
  } catch (err) {
    recordFail('Scenario 16: Mark all notifications read', err);
  }

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 17: Unauthenticated request rejected (401 MISSING_TOKEN)
  // ---------------------------------------------------------------------------
  try {
    const res = await fetch(`${baseUrl}/api/v1/notifications`);
    const body = await res.json();
    assert.strictEqual(res.status, 401);
    assert.strictEqual(body.error.code, 'MISSING_TOKEN');
    recordPass('Scenario 17: Unauthenticated request rejected with 401 MISSING_TOKEN');
  } catch (err) {
    recordFail('Scenario 17: Unauthenticated request', err);
  }

  // Cleanup
  prisma.user.findUnique = originalUserFindUnique;
  prisma.community.findUnique = originalCommunityFindUnique;
  prisma.communityHead.findUnique = originalCommunityHeadFindUnique;
  prisma.event.create = originalEventCreate;
  prisma.event.findUnique = originalEventFindUnique;
  prisma.event.findMany = originalEventFindMany;
  prisma.event.update = originalEventUpdate;
  if (originalEventRegistrationFindMany) prisma.eventRegistration.findMany = originalEventRegistrationFindMany;
  if (originalEventRegistrationCount) prisma.eventRegistration.count = originalEventRegistrationCount;
  if (originalNotificationCreateMany) prisma.notification.createMany = originalNotificationCreateMany;
  if (originalNotificationFindMany) prisma.notification.findMany = originalNotificationFindMany;
  if (originalNotificationFindUnique) prisma.notification.findUnique = originalNotificationFindUnique;
  if (originalNotificationUpdate) prisma.notification.update = originalNotificationUpdate;
  if (originalNotificationUpdateMany) prisma.notification.updateMany = originalNotificationUpdateMany;
  if (originalTransaction) prisma.$transaction = originalTransaction;

  await new Promise((resolve) => server.close(resolve));

  console.log('\n================================================================');
  console.log(`  B-2b NOTIFICATION TEST RESULTS: ${passedTests} / ${totalTests} TESTS PASSED`);
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal Notification test failure:', err);
  process.exit(1);
});
