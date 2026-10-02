const assert = require('assert');
const http = require('http');
const app = require('../app');
const prisma = require('../config/prisma');
const { hashPassword } = require('../utils/password');
const { signAccessToken } = require('../utils/jwt');

/**
 * PHASE 4D: FEEDBACK / EVENT FEEDBACK TEST SUITE
 *
 * Covers required verification scenarios:
 *  A. Eligible PRESENT student can submit feedback
 *  B. Non-student cannot submit feedback (403 FORBIDDEN)
 *  C. Unregistered student rejected (400 STUDENT_NOT_REGISTERED)
 *  D. Cancelled registration rejected (400 REGISTRATION_CANCELLED)
 *  E. Student with no attendance rejected (400 ATTENDANCE_REQUIRED)
 *  F. ABSENT student rejected (400 ATTENDANCE_NOT_PRESENT)
 *  G. Draft event rejected (400 EVENT_NOT_AVAILABLE)
 *  H. Pending approval event rejected (400 EVENT_NOT_AVAILABLE)
 *  I. Published but not completed event rejected (400 EVENT_NOT_COMPLETED)
 *  J. Cancelled event rejected (400 EVENT_CANCELLED)
 *  K. Invalid rating below 1 rejected (400 VALIDATION_ERROR)
 *  L. Invalid rating above 5 rejected (400 VALIDATION_ERROR)
 *  M. Non-integer rating rejected (400 VALIDATION_ERROR)
 *  N. Duplicate feedback rejected (409 DUPLICATE_FEEDBACK)
 *  O. Student can retrieve only own feedback (GET /api/v1/feedback/my-feedback & GET /events/:id/feedback/my)
 *  P. Student cannot retrieve another student's feedback / summary (403 FORBIDDEN)
 *  Q. Community Head can view aggregate feedback for own community
 *  R. Community Head cannot view another community's feedback (403 FORBIDDEN)
 *  S. Admin can view aggregate feedback platform-wide
 *  T. Event Coordinator cannot access feedback summary (403 FORBIDDEN)
 */

async function runFeedbackTests() {
  console.log('================================================================');
  console.log('  STARTING PHASE 4D FEEDBACK / EVENT FEEDBACK TEST SUITE');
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
    },
    {
      id: '44444444-4444-4444-4444-444444444446',
      name: 'Student Frank',
      email: 'frank@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: true
    },
    {
      id: '55555555-5555-5555-5555-555555555555',
      name: 'Sam Coordinator',
      email: 'coordinator@college.edu',
      passwordHash: testPasswordHash,
      role: 'STUDENT',
      isActive: true
    }
  ];

  const mockCommunities = [
    {
      id: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      name: 'Coding Society',
      description: 'Official collegiate programming society',
      isActive: true
    },
    {
      id: 'bbbb2222-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      name: 'Cultural Society',
      description: 'Official collegiate arts & culture society',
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
      title: 'Coding Flagship Hackathon',
      description: 'Concluded flagship hackathon',
      category: 'Technical',
      venue: 'Auditorium Hall',
      startTime: new Date('2026-09-01T09:00:00Z'),
      endTime: new Date('2026-09-01T18:00:00Z'),
      capacity: 100,
      registrationDeadline: new Date('2026-08-31T23:59:59Z'),
      status: 'COMPLETED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee2222-2222-2222-2222-222222222222',
      communityId: 'bbbb2222-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      createdBy: '33333333-3333-3333-3333-333333333333',
      title: 'Cultural Dance Showcase',
      description: 'Concluded cultural showcase',
      category: 'Cultural',
      venue: 'Dance Studio',
      startTime: new Date('2026-09-02T10:00:00Z'),
      endTime: new Date('2026-09-02T13:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2026-09-01T23:59:59Z'),
      status: 'COMPLETED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee3333-3333-3333-3333-333333333333',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Future Upcoming Workshop',
      description: 'Workshop scheduled for future',
      category: 'Technical',
      venue: 'Lab 1',
      startTime: new Date('2028-11-01T10:00:00Z'),
      endTime: new Date('2028-11-01T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2028-10-31T23:59:59Z'),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee4444-4444-4444-4444-444444444444',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Draft Unapproved Event',
      description: 'Draft workshop',
      category: 'Technical',
      venue: 'Lab 2',
      startTime: new Date('2026-09-10T10:00:00Z'),
      endTime: new Date('2026-09-10T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2026-09-09T23:59:59Z'),
      status: 'DRAFT',
      isCertificateEnabled: true
    },
    {
      id: 'eeee5555-5555-5555-5555-555555555555',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Pending Review Event',
      description: 'Pending event',
      category: 'Technical',
      venue: 'Lab 3',
      startTime: new Date('2026-09-15T10:00:00Z'),
      endTime: new Date('2026-09-15T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2026-09-14T23:59:59Z'),
      status: 'PENDING_APPROVAL',
      isCertificateEnabled: true
    },
    {
      id: 'eeee6666-6666-6666-6666-666666666666',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Cancelled Workshop',
      description: 'Cancelled due to emergency',
      category: 'Technical',
      venue: 'Lab 4',
      startTime: new Date('2026-09-20T10:00:00Z'),
      endTime: new Date('2026-09-20T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2026-09-19T23:59:59Z'),
      status: 'CANCELLED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee7777-7777-7777-7777-777777777777',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Concluded Published Workshop',
      description: 'Published workshop whose conclusion timestamp has passed',
      category: 'Technical',
      venue: 'Lab 5',
      startTime: new Date('2026-09-05T10:00:00Z'),
      endTime: new Date('2026-09-05T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2026-09-04T23:59:59Z'),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    }
  ];

  // In-memory registration data for Hackathon (Event 1)
  const mockRegistrations = [
    {
      id: 'reg-alice',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444441', // Alice: registered
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-20T10:00:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-bob',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444442', // Bob: registered
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-20T10:05:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-charlie',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444443', // Charlie: cancelled
      status: 'CANCELLED',
      registeredAt: new Date('2026-08-20T10:10:00Z'),
      cancelledAt: new Date('2026-08-21T10:10:00Z')
    },
    {
      id: 'reg-dave',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444444', // Dave: registered, no attendance
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-20T10:15:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-frank',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444446', // Frank: registered + PRESENT
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-20T10:20:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-alice-future',
      eventId: 'eeee3333-3333-3333-3333-333333333333',
      userId: '44444444-4444-4444-4444-444444444441', // Alice registered for future event
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-20T10:00:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-alice-draft',
      eventId: 'eeee4444-4444-4444-4444-444444444444',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-20T10:00:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-alice-pending',
      eventId: 'eeee5555-5555-5555-5555-555555555555',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-20T10:00:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-alice-cancelled',
      eventId: 'eeee6666-6666-6666-6666-666666666666',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-20T10:00:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-alice-concluded-pub',
      eventId: 'eeee7777-7777-7777-7777-777777777777',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-25T10:00:00Z'),
      cancelledAt: null
    }
  ];

  // In-memory attendance data
  const mockAttendances = [
    {
      id: 'att-alice',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444441', // Alice -> PRESENT
      status: 'PRESENT',
      markedAt: new Date('2026-09-01T09:30:00Z'),
      markedBy: '55555555-5555-5555-5555-555555555555'
    },
    {
      id: 'att-bob',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444442', // Bob -> ABSENT
      status: 'ABSENT',
      markedAt: new Date('2026-09-01T09:35:00Z'),
      markedBy: '55555555-5555-5555-5555-555555555555'
    },
    {
      id: 'att-frank',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444446', // Frank -> PRESENT
      status: 'PRESENT',
      markedAt: new Date('2026-09-01T09:40:00Z'),
      markedBy: '55555555-5555-5555-5555-555555555555'
    },
    {
      id: 'att-alice-future',
      eventId: 'eeee3333-3333-3333-3333-333333333333',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'PRESENT',
      markedAt: new Date('2026-09-01T09:30:00Z'),
      markedBy: '55555555-5555-5555-5555-555555555555'
    },
    {
      id: 'att-alice-draft',
      eventId: 'eeee4444-4444-4444-4444-444444444444',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'PRESENT',
      markedAt: new Date('2026-09-01T09:30:00Z'),
      markedBy: '55555555-5555-5555-5555-555555555555'
    },
    {
      id: 'att-alice-pending',
      eventId: 'eeee5555-5555-5555-5555-555555555555',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'PRESENT',
      markedAt: new Date('2026-09-01T09:30:00Z'),
      markedBy: '55555555-5555-5555-5555-555555555555'
    },
    {
      id: 'att-alice-cancelled',
      eventId: 'eeee6666-6666-6666-6666-666666666666',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'PRESENT',
      markedAt: new Date('2026-09-01T09:30:00Z'),
      markedBy: '55555555-5555-5555-5555-555555555555'
    },
    {
      id: 'att-alice-concluded-pub',
      eventId: 'eeee7777-7777-7777-7777-777777777777',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'PRESENT',
      markedAt: new Date('2026-09-05T10:30:00Z'),
      markedBy: '55555555-5555-5555-5555-555555555555'
    }
  ];

  // In-memory feedback data
  const mockFeedbacks = [];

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
    if (where.eventId_userId) {
      const { eventId, userId } = where.eventId_userId;
      return mockRegistrations.find((r) => r.eventId === eventId && r.userId === userId) || null;
    }
    if (where.id) {
      return mockRegistrations.find((r) => r.id === where.id) || null;
    }
    return null;
  };

  prisma.attendance.findUnique = async ({ where }) => {
    if (where.eventId_userId) {
      const { eventId, userId } = where.eventId_userId;
      return mockAttendances.find((a) => a.eventId === eventId && a.userId === userId) || null;
    }
    if (where.id) {
      return mockAttendances.find((a) => a.id === where.id) || null;
    }
    return null;
  };

  prisma.feedback.findUnique = async ({ where }) => {
    if (where.eventId_userId) {
      const { eventId, userId } = where.eventId_userId;
      const fb = mockFeedbacks.find((f) => f.eventId === eventId && f.userId === userId);
      if (!fb) return null;
      const event = mockEvents.find((e) => e.id === fb.eventId);
      return { ...fb, event };
    }
    if (where.id) {
      const fb = mockFeedbacks.find((f) => f.id === where.id);
      if (!fb) return null;
      const event = mockEvents.find((e) => e.id === fb.eventId);
      return { ...fb, event };
    }
    return null;
  };

  prisma.feedback.findMany = async ({ where, orderBy }) => {
    return mockFeedbacks
      .filter((fb) => {
        if (where?.userId && fb.userId !== where.userId) return false;
        if (where?.eventId && fb.eventId !== where.eventId) return false;
        return true;
      })
      .map((fb) => {
        const event = mockEvents.find((e) => e.id === fb.eventId);
        return { ...fb, event };
      });
  };

  prisma.feedback.create = async ({ data }) => {
    const existing = mockFeedbacks.find((fb) => fb.eventId === data.eventId && fb.userId === data.userId);
    if (existing) {
      const err = new Error('Unique constraint failed on the fields: (`eventId`,`userId`)');
      err.code = 'P2002';
      throw err;
    }
    const newFeedback = {
      id: `fb-${mockFeedbacks.length + 1}`,
      eventId: data.eventId,
      userId: data.userId,
      overallRating: data.overallRating,
      organizationRating: data.organizationRating,
      venueRating: data.venueRating,
      contentQualityRating: data.contentQualityRating,
      managementRating: data.managementRating,
      comments: data.comments,
      submittedAt: new Date(),
      updatedAt: new Date()
    };
    mockFeedbacks.push(newFeedback);
    const event = mockEvents.find((e) => e.id === newFeedback.eventId);
    return { ...newFeedback, event };
  };

  // ---------------------------------------------------------------------------
  // 3. START EPHEMERAL HTTP SERVER FOR TESTING
  // ---------------------------------------------------------------------------
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  function makeRequest({ method, path, token, body }) {
    return new Promise((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : null;
      const headers = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      if (payload) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload);
      }

      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path,
          method,
          headers
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            let json = null;
            try {
              json = JSON.parse(data);
            } catch (e) {
              json = { raw: data };
            }
            resolve({ status: res.statusCode, headers: res.headers, body: json });
          });
        }
      );

      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  // Pre-generate authentication tokens for test users
  const adminToken = signAccessToken({ userId: mockUsers[0].id, role: mockUsers[0].role });
  const codingHeadToken = signAccessToken({ userId: mockUsers[1].id, role: mockUsers[1].role });
  const culturalHeadToken = signAccessToken({ userId: mockUsers[2].id, role: mockUsers[2].role });
  const aliceToken = signAccessToken({ userId: mockUsers[3].id, role: mockUsers[3].role });
  const bobToken = signAccessToken({ userId: mockUsers[4].id, role: mockUsers[4].role });
  const charlieToken = signAccessToken({ userId: mockUsers[5].id, role: mockUsers[5].role });
  const daveToken = signAccessToken({ userId: mockUsers[6].id, role: mockUsers[6].role });
  const eveToken = signAccessToken({ userId: mockUsers[7].id, role: mockUsers[7].role });
  const frankToken = signAccessToken({ userId: mockUsers[8].id, role: mockUsers[8].role });
  const coordinatorToken = signAccessToken({ userId: mockUsers[9].id, role: mockUsers[9].role });

  const event1Id = mockEvents[0].id; // Coding Hackathon (COMPLETED)
  const event3Id = mockEvents[2].id; // Future Workshop (PUBLISHED, not completed)
  const event4Id = mockEvents[3].id; // Draft Event
  const event5Id = mockEvents[4].id; // Pending Approval Event
  const event6Id = mockEvents[5].id; // Cancelled Event
  const event7Id = mockEvents[6].id; // Concluded Workshop (PUBLISHED, past endTime)

  try {
    // -------------------------------------------------------------------------
    // TEST A: Eligible PRESENT student can submit feedback
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event1Id}/feedback`,
        token: aliceToken,
        body: {
          overallRating: 5,
          organizationRating: 4,
          venueRating: 5,
          contentQualityRating: 5,
          managementRating: 4,
          comments: 'Incredible hackathon! Well structured and inspiring.'
        }
      });

      assert.strictEqual(res.status, 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.overallRating, 5);
      assert.strictEqual(res.body.data.comments, 'Incredible hackathon! Well structured and inspiring.');
      assert.strictEqual(res.body.data.userId, mockUsers[3].id);
      recordPass('Scenario A: Eligible PRESENT student Alice successfully submits feedback (201 Created)');
    } catch (err) {
      recordFail('Scenario A: Eligible PRESENT student feedback submission', err);
    }

    // -------------------------------------------------------------------------
    // TEST B: Non-student cannot submit feedback
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event1Id}/feedback`,
        token: codingHeadToken,
        body: {
          overallRating: 5,
          comments: 'Attempting submission as community head'
        }
      });

      assert.strictEqual(res.status, 403, `Expected 403 FORBIDDEN, got ${res.status}`);
      recordPass('Scenario B: Non-student (Community Head) cannot submit feedback (403 Forbidden)');
    } catch (err) {
      recordFail('Scenario B: Non-student submission rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST C: Unregistered student rejected
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event1Id}/feedback`,
        token: eveToken,
        body: {
          overallRating: 4,
          comments: 'Unregistered student comment'
        }
      });

      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
      assert.strictEqual(res.body.error?.code, 'STUDENT_NOT_REGISTERED');
      recordPass('Scenario C: Unregistered student Eve is rejected (400 STUDENT_NOT_REGISTERED)');
    } catch (err) {
      recordFail('Scenario C: Unregistered student rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST D: Cancelled registration rejected
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event1Id}/feedback`,
        token: charlieToken,
        body: {
          overallRating: 3,
          comments: 'Cancelled registration attempt'
        }
      });

      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
      assert.strictEqual(res.body.error?.code, 'REGISTRATION_CANCELLED');
      recordPass('Scenario D: Student with cancelled registration Charlie is rejected (400 REGISTRATION_CANCELLED)');
    } catch (err) {
      recordFail('Scenario D: Cancelled registration rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST E: Student with no attendance rejected
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event1Id}/feedback`,
        token: daveToken,
        body: {
          overallRating: 4,
          comments: 'No attendance record'
        }
      });

      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
      assert.strictEqual(res.body.error?.code, 'ATTENDANCE_REQUIRED');
      recordPass('Scenario E: Student with no attendance Dave is rejected (400 ATTENDANCE_REQUIRED)');
    } catch (err) {
      recordFail('Scenario E: No attendance rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST F: ABSENT student rejected
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event1Id}/feedback`,
        token: bobToken,
        body: {
          overallRating: 2,
          comments: 'Absent student attempt'
        }
      });

      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
      assert.strictEqual(res.body.error?.code, 'ATTENDANCE_NOT_PRESENT');
      recordPass('Scenario F: Student marked ABSENT Bob is rejected (400 ATTENDANCE_NOT_PRESENT)');
    } catch (err) {
      recordFail('Scenario F: ABSENT student rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST G: Draft event rejected
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event4Id}/feedback`,
        token: aliceToken,
        body: {
          overallRating: 5
        }
      });

      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
      assert.strictEqual(res.body.error?.code, 'EVENT_NOT_AVAILABLE');
      recordPass('Scenario G: Draft event is rejected (400 EVENT_NOT_AVAILABLE)');
    } catch (err) {
      recordFail('Scenario G: Draft event rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST H: Pending approval event rejected
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event5Id}/feedback`,
        token: aliceToken,
        body: {
          overallRating: 5
        }
      });

      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
      assert.strictEqual(res.body.error?.code, 'EVENT_NOT_AVAILABLE');
      recordPass('Scenario H: Pending approval event is rejected (400 EVENT_NOT_AVAILABLE)');
    } catch (err) {
      recordFail('Scenario H: Pending approval rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST I: Published but not completed event rejected; concluded published accepted
    // -------------------------------------------------------------------------
    try {
      // Part 1: Ongoing / future published event is rejected (now < endTime)
      const resFuture = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event3Id}/feedback`,
        token: aliceToken,
        body: {
          overallRating: 5
        }
      });

      assert.strictEqual(resFuture.status, 400, `Expected 400, got ${resFuture.status}`);
      assert.strictEqual(resFuture.body.error?.code, 'EVENT_NOT_COMPLETED');

      // Part 2: Concluded published event (status PUBLISHED, past endTime) is accepted per Rule 9
      const resConcluded = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event7Id}/feedback`,
        token: aliceToken,
        body: {
          overallRating: 5,
          organizationRating: 5,
          venueRating: 4,
          contentQualityRating: 5,
          managementRating: 5,
          comments: 'Concluded published event accepted feedback!'
        }
      });

      assert.strictEqual(resConcluded.status, 201, `Expected 201, got ${resConcluded.status}`);
      assert.strictEqual(resConcluded.body.success, true);
      assert.strictEqual(resConcluded.body.data.overallRating, 5);

      recordPass('Scenario I: Published ongoing event rejected (400 EVENT_NOT_COMPLETED); concluded published event accepted (201 Created)');
    } catch (err) {
      recordFail('Scenario I: Not completed event rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST J: Cancelled event rejected
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event6Id}/feedback`,
        token: aliceToken,
        body: {
          overallRating: 4
        }
      });

      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
      assert.strictEqual(res.body.error?.code, 'EVENT_CANCELLED');
      recordPass('Scenario J: Cancelled event rejected (400 EVENT_CANCELLED)');
    } catch (err) {
      recordFail('Scenario J: Cancelled event rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST K: Invalid rating below 1 rejected
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event1Id}/feedback`,
        token: frankToken,
        body: {
          overallRating: 0,
          comments: 'Rating 0 should fail'
        }
      });

      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
      assert.strictEqual(res.body.error?.code, 'VALIDATION_ERROR');
      recordPass('Scenario K: Rating below 1 is rejected (400 VALIDATION_ERROR)');
    } catch (err) {
      recordFail('Scenario K: Rating below 1 rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST L: Invalid rating above 5 rejected
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event1Id}/feedback`,
        token: frankToken,
        body: {
          overallRating: 6,
          comments: 'Rating 6 should fail'
        }
      });

      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
      assert.strictEqual(res.body.error?.code, 'VALIDATION_ERROR');
      recordPass('Scenario L: Rating above 5 is rejected (400 VALIDATION_ERROR)');
    } catch (err) {
      recordFail('Scenario L: Rating above 5 rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST M: Non-integer rating rejected
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event1Id}/feedback`,
        token: frankToken,
        body: {
          overallRating: 4.5,
          comments: 'Float rating should fail'
        }
      });

      assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
      assert.strictEqual(res.body.error?.code, 'VALIDATION_ERROR');
      recordPass('Scenario M: Non-integer rating is rejected (400 VALIDATION_ERROR)');
    } catch (err) {
      recordFail('Scenario M: Non-integer rating rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST N: Duplicate feedback rejected
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event1Id}/feedback`,
        token: aliceToken,
        body: {
          overallRating: 4,
          comments: 'Second attempt from Alice should be rejected'
        }
      });

      assert.strictEqual(res.status, 409, `Expected 409 CONFLICT, got ${res.status}`);
      assert.strictEqual(res.body.error?.code, 'DUPLICATE_FEEDBACK');
      recordPass('Scenario N: Duplicate feedback submission from Alice is rejected (409 DUPLICATE_FEEDBACK)');
    } catch (err) {
      recordFail('Scenario N: Duplicate feedback rejection', err);
    }

    // Submit Frank's valid feedback to have multiple records for summaries
    await makeRequest({
      method: 'POST',
      path: `/api/v1/events/${event1Id}/feedback`,
      token: frankToken,
      body: {
        overallRating: 4,
        organizationRating: 4,
        venueRating: 4,
        contentQualityRating: 5,
        managementRating: 4,
        comments: 'Great mentors and clear agenda!'
      }
    });

    // -------------------------------------------------------------------------
    // TEST O: Student can retrieve only own feedback
    // -------------------------------------------------------------------------
    try {
      const resMyFeedback = await makeRequest({
        method: 'GET',
        path: '/api/v1/feedback/my-feedback',
        token: aliceToken
      });

      assert.strictEqual(resMyFeedback.status, 200, `Expected 200, got ${resMyFeedback.status}`);
      assert.strictEqual(resMyFeedback.body.success, true);
      assert.strictEqual(Array.isArray(resMyFeedback.body.data), true);
      assert.strictEqual(resMyFeedback.body.data.length, 2);
      assert.strictEqual(resMyFeedback.body.data.every((f) => f.userId === mockUsers[3].id), true);

      const resEventMy = await makeRequest({
        method: 'GET',
        path: `/api/v1/events/${event1Id}/feedback/my`,
        token: aliceToken
      });

      assert.strictEqual(resEventMy.status, 200, `Expected 200, got ${resEventMy.status}`);
      assert.strictEqual(resEventMy.body.success, true);
      assert.strictEqual(resEventMy.body.data.userId, mockUsers[3].id);

      recordPass('Scenario O: Student retrieves only own feedback via /my-feedback and /events/:id/feedback/my');
    } catch (err) {
      recordFail('Scenario O: Student retrieving own feedback', err);
    }

    // -------------------------------------------------------------------------
    // TEST P: Student cannot retrieve another student's feedback or summary
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'GET',
        path: `/api/v1/events/${event1Id}/feedback/summary`,
        token: aliceToken
      });

      assert.strictEqual(res.status, 403, `Expected 403 FORBIDDEN, got ${res.status}`);
      recordPass('Scenario P: Student cannot access event feedback summary (403 Forbidden)');
    } catch (err) {
      recordFail('Scenario P: Student accessing summary forbidden', err);
    }

    // -------------------------------------------------------------------------
    // TEST Q: Community Head can view aggregate feedback for own community
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'GET',
        path: `/api/v1/events/${event1Id}/feedback/summary`,
        token: codingHeadToken
      });

      assert.strictEqual(res.status, 200, `Expected 200, got ${res.status}`);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.responseCount, 2);
      assert.strictEqual(res.body.data.averageOverallRating, 4.5); // (5 + 4) / 2 = 4.5
      assert.strictEqual(res.body.data.averageOrganizationRating, 4);
      assert.strictEqual(res.body.data.comments.length, 2);
      recordPass('Scenario Q: Community Head views aggregate feedback summary for own community event');
    } catch (err) {
      recordFail('Scenario Q: Community Head view own community feedback summary', err);
    }

    // -------------------------------------------------------------------------
    // TEST R: Community Head cannot view another community's feedback
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'GET',
        path: `/api/v1/events/${event1Id}/feedback/summary`,
        token: culturalHeadToken
      });

      assert.strictEqual(res.status, 403, `Expected 403 FORBIDDEN, got ${res.status}`);
      recordPass('Scenario R: Community Head cannot view another community’s feedback summary (403 Forbidden)');
    } catch (err) {
      recordFail('Scenario R: Cross-community feedback access rejection', err);
    }

    // -------------------------------------------------------------------------
    // TEST S: Admin can view aggregate feedback platform-wide
    // -------------------------------------------------------------------------
    try {
      const res = await makeRequest({
        method: 'GET',
        path: `/api/v1/events/${event1Id}/feedback/summary`,
        token: adminToken
      });

      assert.strictEqual(res.status, 200, `Expected 200, got ${res.status}`);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.responseCount, 2);
      assert.strictEqual(res.body.data.averageOverallRating, 4.5);
      recordPass('Scenario S: Admin views aggregate feedback summary platform-wide (200 OK)');
    } catch (err) {
      recordFail('Scenario S: Admin platform-wide feedback summary', err);
    }

    // -------------------------------------------------------------------------
    // TEST T: Event Coordinator cannot access feedback summary (403 FORBIDDEN)
    // -------------------------------------------------------------------------
    try {
      const resSummary = await makeRequest({
        method: 'GET',
        path: `/api/v1/events/${event1Id}/feedback/summary`,
        token: coordinatorToken
      });

      assert.strictEqual(resSummary.status, 403, `Expected 403 FORBIDDEN, got ${resSummary.status}`);

      const resSubmit = await makeRequest({
        method: 'POST',
        path: `/api/v1/events/${event1Id}/feedback`,
        token: coordinatorToken,
        body: { overallRating: 5 }
      });

      assert.strictEqual(resSubmit.status, 400, `Expected 400 STUDENT_NOT_REGISTERED, got ${resSubmit.status}`);
      assert.strictEqual(resSubmit.body.error?.code, 'STUDENT_NOT_REGISTERED');

      recordPass('Scenario T: Event Coordinator cannot access feedback summary (403 Forbidden)');
    } catch (err) {
      recordFail('Scenario T: Event Coordinator access rejection', err);
    }

  } finally {
    server.close();
  }

  // ---------------------------------------------------------------------------
  // FINAL TEST SUITE REPORT
  // ---------------------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`  PHASE 4D TEST EXECUTION SUMMARY: ${passedTests}/${totalTests} TESTS PASSED`);
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    console.error(`FAILURE: Only ${passedTests} of ${totalTests} tests passed.`);
    process.exit(1);
  }
}

if (require.main === module) {
  runFeedbackTests().catch((err) => {
    console.error('Unhandled failure in feedback test suite:', err);
    process.exit(1);
  });
}

module.exports = runFeedbackTests;
