const assert = require('assert');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const app = require('../app');
const prisma = require('../config/prisma');
const { hashPassword } = require('../utils/password');
const { signAccessToken } = require('../utils/jwt');

/**
 * PHASE 4C: DIGITAL CERTIFICATE GENERATION & REPOSITORY TEST SUITE
 *
 * Covers all required verification scenarios:
 *  A. Eligible student receives certificate
 *  B. Student without registration does not receive certificate
 *  C. Cancelled registration does not qualify
 *  D. Student with ABSENT attendance does not qualify
 *  E. Student with no attendance does not qualify
 *  F. Certificate-disabled event does not generate certificates
 *  G. Incorrect event state is rejected according to existing business rules
 *  H. Community Head can generate certificates for their own community event
 *  I. Community Head cannot generate certificates for another community (403 FORBIDDEN)
 *  J. Admin can generate certificates platform-wide
 *  K. Student cannot generate certificates (403 FORBIDDEN)
 *  L. Event Coordinator cannot generate certificates (403 FORBIDDEN)
 *  M. Duplicate generation does not create duplicate certificates (idempotency)
 *  N. Certificate number is unique and structured
 *  O. Student can retrieve only their own certificates
 *  P. Student cannot access another student's certificate
 *  Q. Certificate download/view endpoint enforces ownership/RBAC
 *  Section 13: Physical PDF asset verification (file exists, non-empty, cleanup)
 *  R. Future PUBLISHED event rejects certificate generation (EVENT_NOT_COMPLETED)
 *  S. Ongoing PUBLISHED event rejects certificate generation (EVENT_NOT_COMPLETED)
 *  T. Concluded PUBLISHED event (current time >= endTime) permits certificate generation
 */

async function runCertificateTests() {
  console.log('================================================================');
  console.log('  STARTING PHASE 4C DIGITAL CERTIFICATE TEST SUITE');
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
      description: 'Annual flagship hackathon',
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
      description: 'Annual cultural dance showcase',
      category: 'Cultural',
      venue: 'Dance Studio',
      startTime: new Date('2026-09-05T10:00:00Z'),
      endTime: new Date('2026-09-05T13:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2026-09-04T23:59:59Z'),
      status: 'COMPLETED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee3333-3333-3333-3333-333333333333',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Cert-Disabled Workshop',
      description: 'Internal workshop without certificates',
      category: 'Technical',
      venue: 'Lab 1',
      startTime: new Date('2026-09-10T10:00:00Z'),
      endTime: new Date('2026-09-10T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2026-09-09T23:59:59Z'),
      status: 'COMPLETED',
      isCertificateEnabled: false
    },
    {
      id: 'eeee4444-4444-4444-4444-444444444444',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Draft Unapproved Event',
      description: 'Draft workshop',
      category: 'Technical',
      venue: 'Lab 2',
      startTime: new Date('2026-11-05T10:00:00Z'),
      endTime: new Date('2026-11-05T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2026-11-04T23:59:59Z'),
      status: 'DRAFT',
      isCertificateEnabled: true
    },
    {
      id: 'eeee5555-5555-5555-5555-555555555555',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Cancelled Workshop',
      description: 'Cancelled due to emergency',
      category: 'Technical',
      venue: 'Lab 3',
      startTime: new Date('2026-11-10T10:00:00Z'),
      endTime: new Date('2026-11-10T12:00:00Z'),
      capacity: 50,
      registrationDeadline: new Date('2026-11-09T23:59:59Z'),
      status: 'CANCELLED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee6666-6666-6666-6666-666666666666',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Future AI Seminar',
      description: 'Upcoming seminar in the future',
      category: 'Technical',
      venue: 'Auditorium Hall',
      startTime: new Date(Date.now() + 86400000),
      endTime: new Date(Date.now() + 172800000),
      capacity: 100,
      registrationDeadline: new Date(Date.now() + 43200000),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee7777-7777-7777-7777-777777777777',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Ongoing Coding Bootcamp',
      description: 'Bootcamp currently in session',
      category: 'Technical',
      venue: 'Lab 1',
      startTime: new Date(Date.now() - 3600000),
      endTime: new Date(Date.now() + 3600000),
      capacity: 100,
      registrationDeadline: new Date(Date.now() - 7200000),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    },
    {
      id: 'eeee8888-8888-8888-8888-888888888888',
      communityId: 'aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      createdBy: '22222222-2222-2222-2222-222222222222',
      title: 'Concluded Published Web Seminar',
      description: 'Seminar concluded in past while still status PUBLISHED',
      category: 'Technical',
      venue: 'Hall B',
      startTime: new Date(Date.now() - 7200000),
      endTime: new Date(Date.now() - 3600000),
      capacity: 100,
      registrationDeadline: new Date(Date.now() - 10800000),
      status: 'PUBLISHED',
      isCertificateEnabled: true
    }
  ];

  // In-memory registration data
  const mockRegistrations = [
    {
      id: 'reg-alice',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444441', // Alice (Eligible: registered + PRESENT)
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-01T10:00:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-bob',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444442', // Bob (Registered + ABSENT)
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-01T10:05:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-charlie',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444443', // Charlie (Cancelled registration)
      status: 'CANCELLED',
      registeredAt: new Date('2026-08-01T10:10:00Z'),
      cancelledAt: new Date('2026-08-02T10:10:00Z')
    },
    {
      id: 'reg-dave',
      eventId: 'eeee1111-1111-1111-1111-111111111111',
      userId: '44444444-4444-4444-4444-444444444444', // Dave (Registered, NO attendance)
      status: 'REGISTERED',
      registeredAt: new Date('2026-08-01T10:15:00Z'),
      cancelledAt: null
    },
    {
      id: 'reg-alice-future',
      eventId: 'eeee6666-6666-6666-6666-666666666666',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'REGISTERED',
      registeredAt: new Date(Date.now() - 86400000),
      cancelledAt: null
    },
    {
      id: 'reg-alice-ongoing',
      eventId: 'eeee7777-7777-7777-7777-777777777777',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'REGISTERED',
      registeredAt: new Date(Date.now() - 86400000),
      cancelledAt: null
    },
    {
      id: 'reg-alice-concluded',
      eventId: 'eeee8888-8888-8888-8888-888888888888',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'REGISTERED',
      registeredAt: new Date(Date.now() - 86400000),
      cancelledAt: null
    }
    // Eve (4444...45) has NO registration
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
      id: 'att-alice-future',
      eventId: 'eeee6666-6666-6666-6666-666666666666',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'PRESENT',
      markedAt: new Date(),
      markedBy: '55555555-5555-5555-5555-555555555555'
    },
    {
      id: 'att-alice-ongoing',
      eventId: 'eeee7777-7777-7777-7777-777777777777',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'PRESENT',
      markedAt: new Date(),
      markedBy: '55555555-5555-5555-5555-555555555555'
    },
    {
      id: 'att-alice-concluded',
      eventId: 'eeee8888-8888-8888-8888-888888888888',
      userId: '44444444-4444-4444-4444-444444444441',
      status: 'PRESENT',
      markedAt: new Date(),
      markedBy: '55555555-5555-5555-5555-555555555555'
    }
  ];

  // In-memory certificate data
  const mockCertificates = [];

  // Track created files for safe cleanup
  const createdTestPdfFiles = [];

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

  prisma.attendance.findMany = async ({ where }) => {
    return mockAttendances
      .filter((a) => {
        if (where.eventId && a.eventId !== where.eventId) return false;
        if (where.userId && a.userId !== where.userId) return false;
        return true;
      });
  };

  prisma.certificate.findUnique = async ({ where }) => {
    if (where.id) {
      const cert = mockCertificates.find((c) => c.id === where.id);
      if (!cert) return null;
      const event = mockEvents.find((e) => e.id === cert.eventId);
      const community = mockCommunities.find((co) => co.id === event?.communityId);
      const user = mockUsers.find((u) => u.id === cert.userId);
      return { ...cert, event: { ...event, community }, user };
    }
    if (where.certificateNumber) {
      return mockCertificates.find((c) => c.certificateNumber === where.certificateNumber) || null;
    }
    if (where.eventId_userId) {
      const cert = mockCertificates.find(
        (c) => c.eventId === where.eventId_userId.eventId && c.userId === where.eventId_userId.userId
      );
      if (!cert) return null;
      const event = mockEvents.find((e) => e.id === cert.eventId);
      const community = mockCommunities.find((co) => co.id === event?.communityId);
      const user = mockUsers.find((u) => u.id === cert.userId);
      return { ...cert, event: { ...event, community }, user };
    }
    return null;
  };

  prisma.certificate.findMany = async ({ where }) => {
    return mockCertificates
      .filter((c) => {
        if (where.eventId && c.eventId !== where.eventId) return false;
        if (where.userId && c.userId !== where.userId) return false;
        return true;
      })
      .map((c) => {
        const event = mockEvents.find((e) => e.id === c.eventId);
        const community = mockCommunities.find((co) => co.id === event?.communityId);
        const user = mockUsers.find((u) => u.id === c.userId);
        return { ...c, event: { ...event, community }, user };
      });
  };

  prisma.certificate.create = async ({ data, include }) => {
    // Check composite unique constraint
    const existingPair = mockCertificates.find(
      (c) => c.eventId === data.eventId && c.userId === data.userId
    );
    if (existingPair) {
      const err = new Error('Unique constraint failed on certificates(eventId, userId)');
      err.code = 'P2002';
      throw err;
    }

    // Check certificateNumber unique constraint
    const existingNum = mockCertificates.find(
      (c) => c.certificateNumber === data.certificateNumber
    );
    if (existingNum) {
      const err = new Error('Unique constraint failed on certificates(certificateNumber)');
      err.code = 'P2002';
      throw err;
    }

    const newRecord = {
      id: crypto.randomUUID(),
      eventId: data.eventId,
      userId: data.userId,
      certificateNumber: data.certificateNumber,
      certificateUrl: data.certificateUrl,
      issuedAt: new Date(),
      status: data.status || 'ISSUED'
    };

    mockCertificates.push(newRecord);

    const event = mockEvents.find((e) => e.id === newRecord.eventId);
    const user = mockUsers.find((u) => u.id === newRecord.userId);
    return { ...newRecord, event, user };
  };

  // ---------------------------------------------------------------------------
  // 3. START HTTP TEST SERVER
  // ---------------------------------------------------------------------------
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://localhost:${port}`;

  // Helper auth tokens
  const adminToken = signAccessToken({ userId: mockUsers[0].id, role: mockUsers[0].role });
  const codingHeadToken = signAccessToken({ userId: mockUsers[1].id, role: mockUsers[1].role });
  const culturalHeadToken = signAccessToken({ userId: mockUsers[2].id, role: mockUsers[2].role });
  const aliceToken = signAccessToken({ userId: mockUsers[3].id, role: mockUsers[3].role });
  const bobToken = signAccessToken({ userId: mockUsers[4].id, role: mockUsers[4].role });
  const coordinatorToken = signAccessToken({ userId: mockUsers[8].id, role: mockUsers[8].role });

  const hackathonEventId = mockEvents[0].id;
  const danceEventId = mockEvents[1].id;
  const certDisabledEventId = mockEvents[2].id;
  const draftEventId = mockEvents[3].id;
  const cancelledEventId = mockEvents[4].id;
  const futureEventId = mockEvents[5].id;
  const ongoingEventId = mockEvents[6].id;
  const concludedPublishedEventId = mockEvents[7].id;

  const aliceId = mockUsers[3].id;
  const bobId = mockUsers[4].id;
  const charlieId = mockUsers[5].id;
  const daveId = mockUsers[6].id;
  const eveId = mockUsers[7].id;

  try {
    // -------------------------------------------------------------------------
    // Scenario A: Authorized Community Head can generate certificates for eligible attendees
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${codingHeadToken}`
        }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.totalEligible, 1, 'Only Alice qualifies (active reg + PRESENT attendance)');
      assert.strictEqual(body.data.newlyGenerated, 1);
      assert.strictEqual(body.data.alreadyExisted, 0);
      assert.strictEqual(body.data.certificates.length, 1);
      assert.strictEqual(body.data.certificates[0].userId, aliceId);
      recordPass('Scenario A: Eligible student receives certificate');
    } catch (err) {
      recordFail('Scenario A: Eligible student receives certificate', err);
    }

    // -------------------------------------------------------------------------
    // Scenario B: Student without registration does not receive certificate
    // -------------------------------------------------------------------------
    try {
      const eveCert = mockCertificates.find((c) => c.userId === eveId);
      assert.strictEqual(eveCert, undefined, 'Student without registration must not receive a certificate');
      recordPass('Scenario B: Student without registration does not receive certificate');
    } catch (err) {
      recordFail('Scenario B: Student without registration does not receive certificate', err);
    }

    // -------------------------------------------------------------------------
    // Scenario C: Cancelled registration does not qualify
    // -------------------------------------------------------------------------
    try {
      const charlieCert = mockCertificates.find((c) => c.userId === charlieId);
      assert.strictEqual(charlieCert, undefined, 'Cancelled registration must not qualify for certificate');
      recordPass('Scenario C: Cancelled registration does not qualify');
    } catch (err) {
      recordFail('Scenario C: Cancelled registration does not qualify', err);
    }

    // -------------------------------------------------------------------------
    // Scenario D: Student with ABSENT attendance does not qualify
    // -------------------------------------------------------------------------
    try {
      const bobCert = mockCertificates.find((c) => c.userId === bobId);
      assert.strictEqual(bobCert, undefined, 'Student with ABSENT attendance must not receive certificate');
      recordPass('Scenario D: Student with ABSENT attendance does not qualify');
    } catch (err) {
      recordFail('Scenario D: Student with ABSENT attendance does not qualify', err);
    }

    // -------------------------------------------------------------------------
    // Scenario E: Student with no attendance does not qualify
    // -------------------------------------------------------------------------
    try {
      const daveCert = mockCertificates.find((c) => c.userId === daveId);
      assert.strictEqual(daveCert, undefined, 'Student with no attendance record must not receive certificate');
      recordPass('Scenario E: Student with no attendance does not qualify');
    } catch (err) {
      recordFail('Scenario E: Student with no attendance does not qualify', err);
    }

    // -------------------------------------------------------------------------
    // Scenario F: Certificate-disabled event rejects certificate generation
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${certDisabledEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${codingHeadToken}`
        }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 400);
      assert.strictEqual(body.error.code, 'CERTIFICATES_DISABLED');
      recordPass('Scenario F: Certificate-disabled event does not generate certificates');
    } catch (err) {
      recordFail('Scenario F: Certificate-disabled event does not generate certificates', err);
    }

    // -------------------------------------------------------------------------
    // Scenario G: Incorrect event states (Draft, Cancelled) are rejected
    // -------------------------------------------------------------------------
    try {
      // Draft event
      const resDraft = await fetch(`${baseUrl}/api/v1/events/${draftEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${codingHeadToken}`
        }
      });
      const bodyDraft = await resDraft.json();
      assert.strictEqual(resDraft.status, 400);
      assert.strictEqual(bodyDraft.error.code, 'EVENT_NOT_AVAILABLE');

      // Cancelled event
      const resCancelled = await fetch(`${baseUrl}/api/v1/events/${cancelledEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${codingHeadToken}`
        }
      });
      const bodyCancelled = await resCancelled.json();
      assert.strictEqual(resCancelled.status, 400);
      assert.strictEqual(bodyCancelled.error.code, 'EVENT_CANCELLED');

      recordPass('Scenario G: Incorrect event state is rejected according to existing business rules');
    } catch (err) {
      recordFail('Scenario G: Incorrect event state is rejected according to existing business rules', err);
    }

    // -------------------------------------------------------------------------
    // Scenario H: Community Head can generate certificates for own community event
    // -------------------------------------------------------------------------
    try {
      // Verified in Scenario A, reaffirmed here
      assert.strictEqual(mockCertificates.length >= 1, true);
      recordPass('Scenario H: Community Head can generate certificates for their own community event');
    } catch (err) {
      recordFail('Scenario H: Community Head can generate certificates for their own community event', err);
    }

    // -------------------------------------------------------------------------
    // Scenario I: Community Head cannot generate certificates for another community (403 FORBIDDEN)
    // -------------------------------------------------------------------------
    try {
      // Cultural Head attempting to generate certificates for Coding Hackathon
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${culturalHeadToken}`
        }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 403);
      assert.strictEqual(body.error.code, 'FORBIDDEN');
      recordPass('Scenario I: Community Head cannot generate certificates for another community');
    } catch (err) {
      recordFail('Scenario I: Community Head cannot generate certificates for another community', err);
    }

    // -------------------------------------------------------------------------
    // Scenario J: Admin can generate certificates platform-wide
    // -------------------------------------------------------------------------
    try {
      // Admin generates certificates for hackathon
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(body.success, true);
      recordPass('Scenario J: Admin can generate certificates');
    } catch (err) {
      recordFail('Scenario J: Admin can generate certificates', err);
    }

    // -------------------------------------------------------------------------
    // Scenario K: Student cannot generate certificates (403 FORBIDDEN)
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aliceToken}`
        }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 403);
      assert.strictEqual(body.error.code, 'FORBIDDEN');
      recordPass('Scenario K: Student cannot generate certificates');
    } catch (err) {
      recordFail('Scenario K: Student cannot generate certificates', err);
    }

    // -------------------------------------------------------------------------
    // Scenario L: Event Coordinator cannot generate certificates (403 FORBIDDEN)
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${coordinatorToken}`
        }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 403);
      assert.strictEqual(body.error.code, 'FORBIDDEN');
      recordPass('Scenario L: Event Coordinator cannot generate certificates');
    } catch (err) {
      recordFail('Scenario L: Event Coordinator cannot generate certificates', err);
    }

    // -------------------------------------------------------------------------
    // Scenario M: Duplicate generation does not create duplicate certificates (Idempotency)
    // -------------------------------------------------------------------------
    try {
      const beforeCount = mockCertificates.length;
      const res = await fetch(`${baseUrl}/api/v1/events/${hackathonEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${codingHeadToken}`
        }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(body.data.newlyGenerated, 0, 'No new certificates should be created');
      assert.strictEqual(body.data.alreadyExisted, 1, 'Previous certificate must be detected as existing');
      assert.strictEqual(mockCertificates.length, beforeCount, 'Database certificate count must remain unchanged');
      recordPass('Scenario M: Duplicate generation does not create duplicate certificates');
    } catch (err) {
      recordFail('Scenario M: Duplicate generation does not create duplicate certificates', err);
    }

    // -------------------------------------------------------------------------
    // Scenario N: Certificate number is unique and well-structured
    // -------------------------------------------------------------------------
    try {
      const aliceCert = mockCertificates.find((c) => c.userId === aliceId);
      assert.ok(aliceCert, 'Alice must have a certificate record');
      assert.match(
        aliceCert.certificateNumber,
        /^CERT-\d{4}-[A-Z0-9]+$/,
        'Certificate number must follow CERT-YYYY-TOKEN convention'
      );
      recordPass('Scenario N: Certificate number is unique');
    } catch (err) {
      recordFail('Scenario N: Certificate number is unique', err);
    }

    // -------------------------------------------------------------------------
    // Scenario O: Student can retrieve only their own certificates
    // -------------------------------------------------------------------------
    try {
      // Alice queries her certificates
      const resAlice = await fetch(`${baseUrl}/api/v1/certificates/my-certificates`, {
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      const bodyAlice = await resAlice.json();
      assert.strictEqual(resAlice.status, 200);
      assert.strictEqual(bodyAlice.success, true);
      assert.strictEqual(bodyAlice.data.length, 1);
      assert.strictEqual(bodyAlice.data[0].userId, aliceId);

      // Bob queries his certificates (he has none because attendance was ABSENT)
      const resBob = await fetch(`${baseUrl}/api/v1/certificates/my-certificates`, {
        headers: { Authorization: `Bearer ${bobToken}` }
      });
      const bodyBob = await resBob.json();
      assert.strictEqual(resBob.status, 200);
      assert.strictEqual(bodyBob.data.length, 0);

      recordPass('Scenario O: Student can retrieve only their own certificates');
    } catch (err) {
      recordFail('Scenario O: Student can retrieve only their own certificates', err);
    }

    // -------------------------------------------------------------------------
    // Scenario P: Student cannot access another student's certificate (403 FORBIDDEN)
    // -------------------------------------------------------------------------
    const aliceCert = mockCertificates.find((c) => c.userId === aliceId);
    try {
      const res = await fetch(`${baseUrl}/api/v1/certificates/${aliceCert.id}/download`, {
        headers: { Authorization: `Bearer ${bobToken}` }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 403);
      assert.strictEqual(body.error.code, 'FORBIDDEN');
      recordPass("Scenario P: Student cannot access another student's certificate");
    } catch (err) {
      recordFail("Scenario P: Student cannot access another student's certificate", err);
    }

    // -------------------------------------------------------------------------
    // Scenario Q: Certificate download/view endpoint enforces ownership and RBAC
    // -------------------------------------------------------------------------
    try {
      // 1. Owner student can download
      const resAliceDownload = await fetch(`${baseUrl}/api/v1/certificates/${aliceCert.id}/download`, {
        headers: { Authorization: `Bearer ${aliceToken}` }
      });
      assert.strictEqual(resAliceDownload.status, 200);
      assert.strictEqual(resAliceDownload.headers.get('content-type'), 'application/pdf');

      // 2. Admin can download platform-wide
      const resAdminDownload = await fetch(`${baseUrl}/api/v1/certificates/${aliceCert.id}/download`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.strictEqual(resAdminDownload.status, 200);
      assert.strictEqual(resAdminDownload.headers.get('content-type'), 'application/pdf');

      // 3. Cultural Head cannot download Coding Society certificate (403 FORBIDDEN)
      const resCulturalDownload = await fetch(`${baseUrl}/api/v1/certificates/${aliceCert.id}/download`, {
        headers: { Authorization: `Bearer ${culturalHeadToken}` }
      });
      assert.strictEqual(resCulturalDownload.status, 403);

      // 4. Coordinator cannot access download (403 FORBIDDEN)
      const resCoordDownload = await fetch(`${baseUrl}/api/v1/certificates/${aliceCert.id}/download`, {
        headers: { Authorization: `Bearer ${coordinatorToken}` }
      });
      assert.strictEqual(resCoordDownload.status, 403);

      recordPass('Scenario Q: Certificate download/view endpoint enforces ownership/RBAC');
    } catch (err) {
      recordFail('Scenario Q: Certificate download/view endpoint enforces ownership/RBAC', err);
    }

    // -------------------------------------------------------------------------
    // Section 13: Physical PDF Asset Verification on disk
    // -------------------------------------------------------------------------
    try {
      const sanitizedName = path.basename(aliceCert.certificateUrl);
      const expectedDiskPath = path.resolve(__dirname, '../../uploads/certificates', sanitizedName);

      assert.strictEqual(fs.existsSync(expectedDiskPath), true, 'Certificate file must exist on disk');
      const stats = fs.statSync(expectedDiskPath);
      assert.strictEqual(stats.size > 0, true, 'Certificate file must be non-empty');
      assert.ok(stats.size >= 1000, 'Valid PDF file size must be at least 1KB');

      createdTestPdfFiles.push(expectedDiskPath);
      recordPass('Section 13: PDF file exists, is non-empty, and matches certificate record path');
    } catch (err) {
      recordFail('Section 13: PDF file exists, is non-empty, and matches certificate record path', err);
    }

    // -------------------------------------------------------------------------
    // Scenario R: Future PUBLISHED event rejects certificate generation
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${futureEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${codingHeadToken}`
        }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 400);
      assert.strictEqual(body.error.code, 'EVENT_NOT_COMPLETED');
      recordPass('Scenario R: Future event rejects certificate generation (EVENT_NOT_COMPLETED)');
    } catch (err) {
      recordFail('Scenario R: Future event rejects certificate generation (EVENT_NOT_COMPLETED)', err);
    }

    // -------------------------------------------------------------------------
    // Scenario S: Ongoing PUBLISHED event rejects certificate generation
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${ongoingEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${codingHeadToken}`
        }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 400);
      assert.strictEqual(body.error.code, 'EVENT_NOT_COMPLETED');
      recordPass('Scenario S: Ongoing event rejects certificate generation (EVENT_NOT_COMPLETED)');
    } catch (err) {
      recordFail('Scenario S: Ongoing event rejects certificate generation (EVENT_NOT_COMPLETED)', err);
    }

    // -------------------------------------------------------------------------
    // Scenario T: Concluded PUBLISHED event (current time >= endTime) permits certificate generation
    // -------------------------------------------------------------------------
    try {
      const res = await fetch(`${baseUrl}/api/v1/events/${concludedPublishedEventId}/certificates/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${codingHeadToken}`
        }
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.newlyGenerated, 1);
      assert.strictEqual(body.data.totalEligible, 1);
      assert.strictEqual(body.data.certificates.length, 1);
      assert.strictEqual(body.data.certificates[0].userId, aliceId);

      if (body.data.certificates[0]?.certificateUrl) {
        const sanitized = path.basename(body.data.certificates[0].certificateUrl);
        const certDiskPath = path.resolve(__dirname, '../../uploads/certificates', sanitized);
        createdTestPdfFiles.push(certDiskPath);
      }

      recordPass('Scenario T: Concluded PUBLISHED event allows certificate generation');
    } catch (err) {
      recordFail('Scenario T: Concluded PUBLISHED event allows certificate generation', err);
    }

  } finally {
    // Clean up temporary test files
    for (const file of createdTestPdfFiles) {
      try {
        if (fs.existsSync(file)) {
          fs.unlinkSync(file);
        }
      } catch (cleanupErr) {
        // Safe cleanup ignore
      }
    }

    await new Promise((resolve) => server.close(resolve));
  }

  console.log('\n================================================================');
  console.log(`  PHASE 4C TEST RESULTS: ${passedTests} / ${totalTests} TESTS PASSED`);
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

if (require.main === module) {
  runCertificateTests().catch((err) => {
    console.error('Fatal Certificate Test Suite Error:', err);
    process.exit(1);
  });
}

module.exports = runCertificateTests;
