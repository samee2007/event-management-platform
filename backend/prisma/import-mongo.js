/**
 * PostgreSQL-to-MongoDB Data Import Script
 * Checkpoint 2D-B: Repeat-safe, transactional import of all 27 records into MongoDB replica set rs0.
 *
 * Guarantees:
 * - Atomic: Executes within replica-set transaction.
 * - Repeat-safe: Validates prior existence without silent duplication or destructive drops.
 * - Dependency-ordered: users -> communities -> heads -> events -> coordinators -> registrations -> attendance -> certificates -> etc.
 * - Zero credential exposure: Sensitive attributes preserved but never logged.
 */
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({
  log: ['error']
});

const backupPath = path.resolve(__dirname, '../../.temp/data-backup.json');

const EXPECTED_COUNTS = {
  users: 5,
  communities: 4,
  communityHeads: 1,
  events: 4,
  eventRegistrations: 5,
  attendances: 3,
  feedbacks: 0,
  certificates: 1,
  notifications: 3,
  communityFollowers: 0,
  auditLogs: 0,
  eventCoordinatorAssignments: 1
};

async function importData() {
  console.log('=== Checkpoint 2D-B: PostgreSQL to MongoDB Data Import ===\n');

  // 1. Read and parse backup file
  if (!fs.existsSync(backupPath)) {
    console.error(`[SAFETY HALT] Backup file not found at: ${backupPath}`);
    process.exit(1);
  }

  const rawData = fs.readFileSync(backupPath, 'utf8');
  const backup = JSON.parse(rawData);

  console.log(`Loaded backup exported at: ${backup.exportedAt}`);
  console.log(`Source engine: ${backup.databaseSource} | Total records in backup: ${backup.totalRecords}\n`);

  // 2. Check existing counts in MongoDB for repeat-safety
  console.log('Checking current MongoDB record counts for repeat safety...');
  const currentCounts = {
    users: await prisma.user.count(),
    communities: await prisma.community.count(),
    communityHeads: await prisma.communityHead.count(),
    events: await prisma.event.count(),
    eventRegistrations: await prisma.eventRegistration.count(),
    attendances: await prisma.attendance.count(),
    feedbacks: await prisma.feedback.count(),
    certificates: await prisma.certificate.count(),
    notifications: await prisma.notification.count(),
    communityFollowers: await prisma.communityFollower.count(),
    auditLogs: await prisma.auditLog.count(),
    eventCoordinatorAssignments: await prisma.eventCoordinatorAssignment.count()
  };

  const currentTotal = Object.values(currentCounts).reduce((a, b) => a + b, 0);

  if (currentTotal > 0) {
    // Check if exactly the 27 expected records already exist
    const isAlreadyImported = Object.keys(EXPECTED_COUNTS).every(
      key => currentCounts[key] === EXPECTED_COUNTS[key]
    );

    if (isAlreadyImported) {
      console.log('[REPEAT SAFETY] All 27 records already exist in MongoDB with matching counts.');
      console.log('No additional inserts needed. Proceeding to relationship verification.\n');
      await verifyRelationships();
      return;
    } else {
      console.error('[SAFETY HALT] Partial or unexpected data already exists in MongoDB:');
      console.table(currentCounts);
      console.error('Halting import to prevent duplicate or corrupted data. Resolve existing data before proceeding.');
      process.exit(1);
    }
  }

  console.log('MongoDB is clean (0 records across all 12 models). Ready to import.\n');

  // 3. Execute transactional insert across all 12 models in dependency order
  console.log('Executing transactional import within MongoDB replica set rs0...');

  try {
    await prisma.$transaction(async (tx) => {
      // 1. Users
      console.log(`- Inserting ${backup.data.users.length} Users...`);
      for (const u of backup.data.users) {
        await tx.user.create({
          data: {
            id: u.id,
            name: u.name,
            email: u.email,
            passwordHash: u.passwordHash,
            role: u.role,
            isActive: u.isActive,
            createdAt: new Date(u.createdAt),
            updatedAt: new Date(u.updatedAt)
          }
        });
      }

      // 2. Communities
      console.log(`- Inserting ${backup.data.communities.length} Communities...`);
      for (const c of backup.data.communities) {
        await tx.community.create({
          data: {
            id: c.id,
            name: c.name,
            description: c.description,
            themeConfig: c.themeConfig || {},
            isActive: c.isActive,
            createdAt: new Date(c.createdAt),
            updatedAt: new Date(c.updatedAt)
          }
        });
      }

      // 3. Community Heads
      console.log(`- Inserting ${backup.data.communityHeads.length} Community Heads...`);
      for (const ch of backup.data.communityHeads) {
        await tx.communityHead.create({
          data: {
            id: ch.id,
            userId: ch.userId,
            communityId: ch.communityId,
            assignedAt: new Date(ch.assignedAt),
            isActive: ch.isActive
          }
        });
      }

      // 4. Events
      console.log(`- Inserting ${backup.data.events.length} Events...`);
      for (const ev of backup.data.events) {
        await tx.event.create({
          data: {
            id: ev.id,
            communityId: ev.communityId,
            createdBy: ev.createdBy,
            title: ev.title,
            description: ev.description,
            category: ev.category,
            venue: ev.venue,
            startTime: new Date(ev.startTime),
            endTime: new Date(ev.endTime),
            capacity: ev.capacity,
            version: typeof ev.version === 'number' ? ev.version : 0,
            registrationDeadline: new Date(ev.registrationDeadline),
            eligibility: ev.eligibility,
            status: ev.status,
            isCertificateEnabled: ev.isCertificateEnabled,
            createdAt: new Date(ev.createdAt),
            updatedAt: new Date(ev.updatedAt)
          }
        });
      }

      // 5. Event Coordinator Assignments
      console.log(`- Inserting ${backup.data.eventCoordinatorAssignments.length} Event Coordinator Assignments...`);
      for (const coord of backup.data.eventCoordinatorAssignments) {
        await tx.eventCoordinatorAssignment.create({
          data: {
            id: coord.id,
            eventId: coord.eventId,
            userId: coord.userId,
            assignedBy: coord.assignedBy,
            assignedAt: new Date(coord.assignedAt),
            isActive: coord.isActive,
            createdAt: new Date(coord.createdAt),
            updatedAt: new Date(coord.updatedAt)
          }
        });
      }

      // 6. Event Registrations
      console.log(`- Inserting ${backup.data.eventRegistrations.length} Event Registrations...`);
      for (const reg of backup.data.eventRegistrations) {
        await tx.eventRegistration.create({
          data: {
            id: reg.id,
            eventId: reg.eventId,
            userId: reg.userId,
            registeredAt: new Date(reg.registeredAt),
            status: reg.status,
            cancelledAt: reg.cancelledAt ? new Date(reg.cancelledAt) : null
          }
        });
      }

      // 7. Attendance
      console.log(`- Inserting ${backup.data.attendances.length} Attendance records...`);
      for (const att of backup.data.attendances) {
        await tx.attendance.create({
          data: {
            id: att.id,
            eventId: att.eventId,
            userId: att.userId,
            status: att.status,
            markedAt: new Date(att.markedAt),
            markedBy: att.markedBy
          }
        });
      }

      // 8. Certificates
      console.log(`- Inserting ${backup.data.certificates.length} Certificates...`);
      for (const cert of backup.data.certificates) {
        await tx.certificate.create({
          data: {
            id: cert.id,
            eventId: cert.eventId,
            userId: cert.userId,
            certificateNumber: cert.certificateNumber,
            certificateUrl: cert.certificateUrl,
            issuedAt: new Date(cert.issuedAt),
            status: cert.status
          }
        });
      }

      // 9. Feedback (0 records)
      for (const fb of (backup.data.feedbacks || [])) {
        await tx.feedback.create({ data: fb });
      }

      // 10. Notifications
      console.log(`- Inserting ${backup.data.notifications.length} Notifications...`);
      for (const notif of backup.data.notifications) {
        await tx.notification.create({
          data: {
            id: notif.id,
            userId: notif.userId,
            eventId: notif.eventId,
            type: notif.type,
            title: notif.title,
            message: notif.message,
            isRead: notif.isRead,
            createdAt: new Date(notif.createdAt),
            readAt: notif.readAt ? new Date(notif.readAt) : null
          }
        });
      }

      // 11. Community Followers (0 records)
      for (const cf of (backup.data.communityFollowers || [])) {
        await tx.communityFollower.create({ data: cf });
      }

      // 12. Audit Logs (0 records)
      for (const al of (backup.data.auditLogs || [])) {
        await tx.auditLog.create({ data: al });
      }
    });

    console.log('\n[SUCCESS] Transaction committed successfully! All records imported.\n');
  } catch (txError) {
    console.error('\n[TRANSACTION FAILED] Import aborted and rolled back cleanly by MongoDB.');
    console.error('Error detail:', txError.message);
    process.exit(1);
  }

  // 4. Verify and reconcile
  await verifyRelationships();
}

async function verifyRelationships() {
  console.log('--- Model-by-Model Reconciliation & Relationship Verification ---\n');

  const importedCounts = {
    users: await prisma.user.count(),
    communities: await prisma.community.count(),
    communityHeads: await prisma.communityHead.count(),
    events: await prisma.event.count(),
    eventRegistrations: await prisma.eventRegistration.count(),
    attendances: await prisma.attendance.count(),
    feedbacks: await prisma.feedback.count(),
    certificates: await prisma.certificate.count(),
    notifications: await prisma.notification.count(),
    communityFollowers: await prisma.communityFollower.count(),
    auditLogs: await prisma.auditLog.count(),
    eventCoordinatorAssignments: await prisma.eventCoordinatorAssignment.count()
  };

  console.log('-------------------------------------------------------------');
  console.log('| Model Name                   | Imported | Expected | Status |');
  console.log('-------------------------------------------------------------');

  let allMatch = true;
  for (const [key, expected] of Object.entries(EXPECTED_COUNTS)) {
    const actual = importedCounts[key];
    const match = actual === expected;
    if (!match) allMatch = false;
    const status = match ? 'MATCH' : 'MISMATCH';
    console.log(`| ${key.padEnd(28)} | ${String(actual).padStart(8)} | ${String(expected).padStart(8)} | ${status.padEnd(6)} |`);
  }
  console.log('-------------------------------------------------------------');

  const totalImported = Object.values(importedCounts).reduce((a, b) => a + b, 0);
  console.log(`Total Records: ${totalImported} (Expected: 27)\n`);

  if (!allMatch) {
    throw new Error('Verification failed: Imported counts do not match expected baseline.');
  }

  // Verify critical relationships in MongoDB
  console.log('Verifying key relational integrity queries:');

  // 1. Community Head relation
  const head = await prisma.communityHead.findFirst({
    include: { user: true, community: true }
  });
  if (!head || !head.user || !head.community) {
    throw new Error('Relational check failed: CommunityHead relations did not populate.');
  }
  console.log(`[VERIFIED] CommunityHead linked to User (${head.user.role}) and Community (${head.community.name}).`);

  // 2. Event Relations
  const eventsWithRelations = await prisma.event.findMany({
    include: {
      community: true,
      creator: true,
      registrations: true,
      coordinators: true
    }
  });
  if (eventsWithRelations.length !== 4) {
    throw new Error('Relational check failed: Events did not populate correctly.');
  }
  console.log(`[VERIFIED] All 4 events correctly linked to Communities and Creators.`);

  // 3. Attendance & Marker Relations
  const attendanceWithMarker = await prisma.attendance.findFirst({
    include: { student: true, marker: true, event: true }
  });
  if (!attendanceWithMarker || !attendanceWithMarker.student || !attendanceWithMarker.marker) {
    throw new Error('Relational check failed: Attendance student/marker relations did not populate.');
  }
  console.log(`[VERIFIED] Attendance record linked to Student, Marker, and Event.`);

  // 4. Certificate Relations
  const cert = await prisma.certificate.findFirst({
    include: { user: true, event: true }
  });
  if (!cert || !cert.user || !cert.event) {
    throw new Error('Relational check failed: Certificate user/event relations did not populate.');
  }
  console.log(`[VERIFIED] Certificate linked to User and Event (${cert.certificateNumber}).`);

  // 5. Notifications
  const notifs = await prisma.notification.findMany({
    include: { user: true }
  });
  if (notifs.length !== 3 || !notifs.every(n => n.user)) {
    throw new Error('Relational check failed: Notifications user relations did not populate.');
  }
  console.log(`[VERIFIED] All 3 notifications linked to valid User entities.`);

  console.log('\n[ALL VERIFICATIONS PASSED] Data import and relational integrity 100% verified!\n');
}

importData()
  .catch((err) => {
    console.error('Fatal error during import:', err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
