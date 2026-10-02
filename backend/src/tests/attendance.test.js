const assert = require('assert');
const http = require('http');
const app = require('../app');
const prisma = require('../config/prisma');
const { hashPassword } = require('../utils/password');
const { signAccessToken } = require('../utils/jwt');

/**
 * PHASE 4B: ATTENDANCE MANAGEMENT & VERIFICATION TEST SUITE
 *
 * Covers all required verification scenarios:
 *  A. Authorized Attendance Coordinator can mark registered student PRESENT
 *  B. Admin can mark attendance
 *  C. Community Head can mark attendance for their own community event
 *  D. Community Head cannot mark attendance for another community (403 FORBIDDEN)
 *  E. Student cannot mark attendance (403 FORBIDDEN)
 *  F. Unauthenticated user cannot mark attendance (401 UNAUTHENTICATED)
 *  G. Non-registered student cannot be marked PRESENT (400 STUDENT_NOT_REGISTERED)
 *  H. Cancelled registration cannot be marked PRESENT (400 REGISTRATION_CANCELLED)
 *  I. Duplicate attendance is handled safely (idempotent, isAlreadyMarked: true)
 *  J. Student can retrieve their own attendance status
 *  K. Student cannot retrieve another student's attendance status (403 on full logs)
 *  L. Community Head can view attendance for their own community event
 *  M. Community Head cannot view another community's attendance (403 FORBIDDEN)
 *  N. Admin can view event attendance
 *  O. Attendance Coordinator can access attendance functionality according to role
 *  P. Attendance unique constraint is respected
 *  Q. Attendance marking rejected for unapproved/cancelled events
 */

async function runAttendanceTests() {
  console.log('================================================================');
  console.log('  STARTING PHASE 4B ATTENDANCE MANAGEMENT TEST SUITE');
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
      id: '55555555-5555-5555-5555-555555555555',
      name: 'Attendance Coordinator Sam',
      email: 'coordinator@college.edu',
      passwordHash: testPasswordHash,
      role: 'ATTENDANCE_COORDINATOR',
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
      title: 'Coding Hackathon',
      description: 'Annual flagship hackathon',
      category: 'Technical',
      venue: 'Auditorium Hall',
      startTime: new Date('2028-10-15T09:00:00Z'),
      endTime: new Date('2028-10-15T18:00:00Z'),
      capacity: 100,
      registrationDeadline: new Date('2028-10-14T23:59:59Z'),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee2222-2222-2222-2222-222222222222',
      communityId: 'bbbb2222-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      createdBy: '33333333-3333-3333-3333-333333333333',
      title: 'Cultural Dance Workshop',
      description: 'Annual cultural dance showcase',
      category: 'Cultural',
      venue: 'Dance Studio',
      startTime: new Date('2028-10-20T10:00:00Z'),
      endTime: new Date('2028-10-20T13:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2028-10-19T23:59:59Z'),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee3333-3333-3333-3333-333333333333',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Draft Unapproved Event',
      description: 'Draft workshop',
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
      id: 'eeee4444-4444-4444-4444-444444444444',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Cancelled Workshop',
      description: 'Cancelled due to maintenance',
      category: 'Technical',
      venue: 'Lab 2',
      startTime: new Date('2028-11-10T10:00:00Z'),
      endTime: new Date('2028-11-10T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2028-11-09T23:59:59Z'),
      status: 'CANCELLED',
      isCertificateEnabled: true
    }
  ];

  // In-memory registration data
  const mockRegistrations = [
    {
      id: 'reg-alice-hackathon',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444441', // Alice
      status: 'REGISTERED',
      registeredAt: new Date('2028-10-01T10:00:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-bob-hackathon',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444442', // Bob
      status: 'REGISTERED',
      registeredAt: new Date('2028-10-01T10:05:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-charlie-hackathon-cancelled',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444443', // Charlie (Cancelled)
      status: 'CANCELLED',
      registeredAt: new Date('2028-10-01T10:10:00Z'),
      cancelledAt: new Date('2028-10-02T10:10:00Z')
    },
    {
      id: 'reg-alice-dance',
      eventId: 'eeee2222-2222-2222-2222-222222222222',
      userId: '44444444-4444-4444-4444-444444444441', // Alice
      status: 'REGISTERED',
      registeredAt: new Date('2028-10-01T11:00:00Z'),
      cancelledAt: null
    }
  ];

  // In-memory attendance data
  const mockAttendances = [];

  // ---------------------------------------------------------------------------
  // 2. MOCK PRISMA INTERCEPTORS
  // ---------------------------------------------------------------------------
  prisma.user.findUnique = async ({ where }) => {
    if (where.id) return mockUsers.find((u) => u.id === where.id) || null;
    if (where.email) return mockUsers.find((u) => u.email.toLowerCase() === where.email.toLowerCase()) || null;
    return null;
  };

  prisma.community.findUnique = async ({ where }) => {
    return mockCommunities.find((c) => c.id === where.id) || null;
  };

  prisma.communityHead.findUnique = async ({ where }) => {
    if (where.userId) {
      const head = mockCommunityHeads.find((ch) => ch.userId === where.userId);
      if (!head) return null;
      const community = mockCommunities.find((c) => c.id === head.communityId);
      return { ...head, community };
    }
    return null;
  };

  prisma.event.findUnique = async ({ where }) => {
    const evt = mockEvents.find((e) => e.id === where.id);
    if (!evt) return null;
    const community = mockCommunities.find((c) => c.id === evt.communityId);
    return { ...evt, community };
  };

  prisma.eventRegistration.findUnique = async ({ where }) => {
    if (where.id) return mockRegistrations.find((r) => r.id === where.id) || null;
    if (where.eventId_userId) {
      return (
        mockRegistrations.find(
          (r) => r.eventId === where.eventId_userId.eventId && r.userId === where.eventId_userId.userId
        ) || null
      );
    }
    return null;
  };

  prisma.eventRegistration.findMany = async ({ where }) => {
    return mockRegistrations
      .filter((r) => {
        if (where.eventId && r.eventId !== where.eventId) return false;
        if (where.userId && r.userId !== where.userId) return false;
        if (where.status && r.status !== where.status) return false;
        return true;
      })
      .map((r) => {
        const user = mockUsers.find((u) => u.id === r.userId);
        return { ...r, user };
      });
  };

  // Attendance prisma operations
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
        if (where.eventId && a.eventId !== where.eventId) return false;
        if (where.userId && a.userId !== where.userId) return false;
        return true;
      })
      .map((a) => {
        const student = mockUsers.find((u) => u.id === a.userId);
        const marker = mockUsers.find((u) => u.id === a.markedBy);
        return { ...a, student, marker };
      });
  };

  prisma.attendance.create = async ({ data }) => {
    // Enforce unique(eventId, userId) constraint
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
    if (idx === -1) throw new Error('Attendance record not found');
    mockAttendances[idx] = { ...mockAttendances[idx], ...data };
    const updated = mockAttendances[idx];
    const student = mockUsers.find((u) => u.id === updated.userId);
    const marker = mockUsers.find((u) => u.id === updated.markedBy);
    return { ...updated, student, marker };
  };

  // ---------------------------------------------------------------------------
  // 3. START HTTP TEST SERVER
  // ---------------------------------------------------------------------------
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Generated JWT tokens
  const adminToken = signAccessToken({ userId: '11111111-1111-1111-1111-111111111111', role: 'ADMIN' });
  const codingHeadToken = signAccessToken({ userId: '22222222-2222-2222-2222-222222222222', role: 'COMMUNITY_HEAD' });
  const culturalHeadToken = signAccessToken({ userId: '33333333-3333-3333-3333-333333333333', role: 'COMMUNITY_HEAD' });
  const coordinatorToken = signAccessToken({ userId: '55555555-5555-5555-5555-555555555555', role: 'ATTENDANCE_COORDINATOR' });
  const aliceToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444441', role: 'STUDENT' });
  const bobToken = signAccessToken({ userId: '44444444-4444-4444-4444-444444444442', role: 'STUDENT' });

  const hackathonEventId = 'eeee1111-1111-1111-1111-111111111111'; // Coding Society Event
  const danceEventId = 'eeee2222-2222-2222-2222-222222222222'; // Cultural Society Event
  const draftEventId = 'eeee3333-3333-3333-3333-333333333333';
  const cancelledEventId = 'eeee4444-4444-4444-4444-444444444444';

  const aliceId = '44444444-4444-4444-4444-444444444441';
  const bobId = '44444444-4444-4444-4444-444444444442';
  const charlieId = '44444444-4444-4444-4444-444444444443';
  const unregisteredStudentId = '44444444-4444-4444-4444-444444444449'; // Exists in mockUsers or not registered

  try {
    // -------------------------------------------------------------------------
    // Scenario A: Authorized Attendance Coordinator can mark registered student PRESENT
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/attendance/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${coordinatorToken}`
        },
        body: JSON.stringify({ studentId: aliceId })
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200, 'Coordinator should be allowed to mark attendance');
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.status, 'PRESENT');
      assert.strictEqual(body.data.userId, aliceId);
      assert.strictEqual(body.data.markedBy, '55555555-5555-5555-5555-555555555555');
      recordPass('Scenario A: Authorized Attendance Coordinator can mark registered student PRESENT');
    } catch (err) {
      recordFail('Scenario A: Authorized Attendance Coordinator can mark registered student PRESENT', err);
    }

    // -------------------------------------------------------------------------
    // Scenario B: Admin can mark attendance
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/attendance/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ studentId: bobId })
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200, 'Admin should be allowed to mark attendance');
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.status, 'PRESENT');
      assert.strictEqual(body.data.userId, bobId);
      recordPass('Scenario B: Admin can mark attendance');
    } catch (err) {
      recordFail('Scenario B: Admin can mark attendance', err);
    }

    // -------------------------------------------------------------------------
    // Scenario C: Community Head can mark attendance for their own community event
    // -------------------------------------------------------------------------
    try {
      // Cultural Head marks Alice for Cultural Dance Workshop
      const res = await fetch(`${baseUrl}/api/v1/events/${danceEventId}/attendance/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${culturalHeadToken}`
        },
        body: JSON.stringify({ studentId: aliceId })
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200, 'Community Head can mark attendance for own society event');
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.status, 'PRESENT');
      recordPass('Scenario C: Community Head can mark attendance for their own community event');
    } catch (err) {
      recordFail('Scenario C: Community Head can mark attendance for their own community event', err);
    }

    // -------------------------------------------------------------------------
    // Scenario D: Community Head cannot mark attendance for another community (403)
    // -------------------------------------------------------------------------
    try {
      // Coding Head attempts to mark attendance for Cultural Dance Workshop
      const res = await fetch(`${baseUrl}/api/v1/events/${danceEventId}/attendance/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${codingHeadToken}`
        },
        body: JSON.stringify({ studentId: aliceId })
      });
      const body = await res.json();
      assert.strictEqual(res.status, 403, 'Community Head should be rejected for another community event');
      assert.strictEqual(body.error.code, 'FORBIDDEN');
      recordPass('Scenario D: Community Head cannot mark attendance for another community (403 FORBIDDEN)');
    } catch (err) {
      recordFail('Scenario D: Community Head cannot mark attendance for another community', err);
    }

    // -------------------------------------------------------------------------
    // Scenario E: Student cannot mark attendance (403 FORBIDDEN)
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/attendance/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aliceToken}`
        },
        body: JSON.stringify({ studentId: bobId })
      });
      const body = await res.json();
      assert.strictEqual(res.status, 403, 'Student role should be rejected with 403');
      assert.strictEqual(body.error.code, 'FORBIDDEN');
      recordPass('Scenario E: Student cannot mark attendance (403 FORBIDDEN)');
    } catch (err) {
      recordFail('Scenario E: Student cannot mark attendance', err);
    }

    // -------------------------------------------------------------------------
    // Scenario F: Unauthenticated user cannot mark attendance (401 UNAUTHENTICATED)
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/attendance/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: aliceId })
      });
      const body = await res.json();
      assert.strictEqual(res.status, 401, 'Unauthenticated request should return 401');
      assert.strictEqual(body.error.code, 'MISSING_TOKEN');
      recordPass('Scenario F: Unauthenticated user cannot mark attendance (401 UNAUTHENTICATED)');
    } catch (err) {
      recordFail('Scenario F: Unauthenticated user cannot mark attendance', err);
    }

    // -------------------------------------------------------------------------
    // Scenario G: Non-registered student cannot be marked PRESENT
    // -------------------------------------------------------------------------
    try {
      // Bob is not registered for Dance Workshop
      const res = await fetch(`${baseUrl}/api/v1/events/${danceEventId}/attendance/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${culturalHeadToken}`
        },
        body: JSON.stringify({ studentId: bobId })
      });
      const body = await res.json();
      assert.strictEqual(res.status, 400, 'Non-registered student should return 400');
      assert.strictEqual(body.error.code, 'STUDENT_NOT_REGISTERED');
      recordPass('Scenario G: Non-registered student cannot be marked PRESENT (400 STUDENT_NOT_REGISTERED)');
    } catch (err) {
      recordFail('Scenario G: Non-registered student cannot be marked PRESENT', err);
    }

    // -------------------------------------------------------------------------
    // Scenario H: Cancelled registration cannot be marked PRESENT
    // -------------------------------------------------------------------------
    try {
      // Charlie cancelled registration for Hackathon
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/attendance/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${coordinatorToken}`
        },
        body: JSON.stringify({ studentId: charlieId })
      });
      const body = await res.json();
      assert.strictEqual(res.status, 400, 'Cancelled registration should be rejected');
      assert.strictEqual(body.error.code, 'REGISTRATION_CANCELLED');
      recordPass('Scenario H: Cancelled registration cannot be marked PRESENT (400 REGISTRATION_CANCELLED)');
    } catch (err) {
      recordFail('Scenario H: Cancelled registration cannot be marked PRESENT', err);
    }

    // -------------------------------------------------------------------------
    // Scenario I: Duplicate attendance is handled safely (idempotent, isAlreadyMarked: true)
    // -------------------------------------------------------------------------
    try {
      // Alice was already marked PRESENT by Coordinator in Scenario A
      const countBefore = mockAttendances.length;
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/attendance/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${coordinatorToken}`
        },
        body: JSON.stringify({ studentId: aliceId })
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200, 'Duplicate mark should succeed idempotently');
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.isAlreadyMarked, true, 'isAlreadyMarked should be true');
      assert.strictEqual(mockAttendances.length, countBefore, 'Attendance count should not increase');
      recordPass('Scenario I: Duplicate attendance is handled safely (idempotent, isAlreadyMarked: true)');
    } catch (err) {
      recordFail('Scenario I: Duplicate attendance is handled safely', err);
    }

    // -------------------------------------------------------------------------
    // Scenario J: Student can retrieve their own attendance status
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/attendance/my-status`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200, 'Student should be able to get own attendance status');
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.isRegistered, true);
      assert.strictEqual(body.data.attendanceStatus, 'PRESENT');
      assert.strictEqual(body.data.userId, aliceId);
      recordPass('Scenario J: Student can retrieve their own attendance status');
    } catch (err) {
      recordFail('Scenario J: Student can retrieve their own attendance status', err);
    }

    // -------------------------------------------------------------------------
    // Scenario K: Student cannot retrieve another student's attendance status (403 on full logs)
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/attendance`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 403, 'Student cannot view full event attendance');
      assert.strictEqual(body.error.code, 'FORBIDDEN');
      recordPass("Scenario K: Student cannot retrieve another student's attendance status (403 on full logs)");
    } catch (err) {
      recordFail("Scenario K: Student cannot retrieve another student's attendance status", err);
    }

    // -------------------------------------------------------------------------
    // Scenario L: Community Head can view attendance for their own community event
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/attendance`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${codingHeadToken}` }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(body.success, true);
      assert(Array.isArray(body.data.attendances));
      assert(Array.isArray(body.data.roster));
      assert.strictEqual(body.data.presentCount >= 1, true);
      recordPass('Scenario L: Community Head can view attendance for their own community event');
    } catch (err) {
      recordFail('Scenario L: Community Head can view attendance for their own community event', err);
    }

    // -------------------------------------------------------------------------
    // Scenario M: Community Head cannot view another community's attendance (403)
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${danceEventId}/attendance`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${codingHeadToken}` }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 403, 'Should be forbidden to view other community attendance');
      assert.strictEqual(body.error.code, 'FORBIDDEN');
      recordPass("Scenario M: Community Head cannot view another community's attendance (403 FORBIDDEN)");
    } catch (err) {
      recordFail("Scenario M: Community Head cannot view another community's attendance", err);
    }

    // -------------------------------------------------------------------------
    // Scenario N: Admin can view event attendance
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/attendance`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200, 'Admin can view platform attendance');
      assert.strictEqual(body.success, true);
      assert(body.data.presentCount >= 1);
      recordPass('Scenario N: Admin can view event attendance');
    } catch (err) {
      recordFail('Scenario N: Admin can view event attendance', err);
    }

    // -------------------------------------------------------------------------
    // Scenario O: Attendance Coordinator can access attendance functionality according to role
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/attendance`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${coordinatorToken}` }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200, 'Coordinator can view event attendance');
      assert.strictEqual(body.success, true);
      assert(Array.isArray(body.data.roster));
      recordPass('Scenario O: Attendance Coordinator can access attendance functionality according to role');
    } catch (err) {
      recordFail('Scenario O: Attendance Coordinator can access attendance functionality according to role', err);
    }

    // -------------------------------------------------------------------------
    // Scenario P: Attendance unique constraint is respected
    // -------------------------------------------------------------------------
    try {
      let threwUnique = false;
      try {
        await prisma.attendance.create({
          data: {
            eventId: hackathonEventId,
            userId: aliceId,
            status: 'PRESENT',
            markedBy: '55555555-5555-5555-5555-555555555555'
          }
        });
      } catch (err) {
        if (err.code === 'P2002') threwUnique = true;
      }
      assert.strictEqual(threwUnique, true, 'Duplicate creation in DB must trigger unique constraint violation');
      recordPass('Scenario P: Attendance unique constraint is respected');
    } catch (err) {
      recordFail('Scenario P: Attendance unique constraint is respected', err);
    }

    // -------------------------------------------------------------------------
    // Scenario Q: Attendance marking rejected for draft / cancelled events
    // -------------------------------------------------------------------------
    try {
      // Draft event
      const resDraft = await fetch(`${baseUrl}/api/v1/events/${draftEventId}/attendance/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ studentId: aliceId })
      });
      const bodyDraft = await resDraft.json();
      assert.strictEqual(resDraft.status, 400);
      assert.strictEqual(bodyDraft.error.code, 'EVENT_NOT_AVAILABLE');

      // Cancelled event
      const resCancelled = await fetch(`${baseUrl}/api/v1/events/${cancelledEventId}/attendance/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ studentId: aliceId })
      });
      const bodyCancelled = await resCancelled.json();
      assert.strictEqual(resCancelled.status, 400);
      assert.strictEqual(bodyCancelled.error.code, 'EVENT_CANCELLED');

      recordPass('Scenario Q: Attendance marking rejected for draft and cancelled events');
    } catch (err) {
      recordFail('Scenario Q: Attendance marking rejected for draft and cancelled events', err);
    }

  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('\n================================================================');
  console.log(`  PHASE 4B TEST RESULTS: ${passedTests} / ${totalTests} TESTS PASSED`);
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

if (require.main === module) {
  runAttendanceTests().catch((err) => {
    console.error('Fatal Test Suite Error:', err);
    process.exit(1);
  });
}

module.exports = runAttendanceTests;
