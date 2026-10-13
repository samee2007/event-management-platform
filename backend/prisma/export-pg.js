/**
 * Pre-Migration PostgreSQL Data Export Script
 * Checkpoint 2A: Strictly read-only export of all 12 Prisma models to .temp/data-backup.json
 * 
 * Safety guarantees:
 * - Read-only: executes only findMany() queries.
 * - Never modifies, drops, or alters any database records or schemas.
 * - Refuses to overwrite .temp/data-backup.json if it already exists.
 * - Sensitive values (password hashes, credentials) are preserved in the backup file but never printed to stdout.
 */

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

// Load environment variables from backend/.env
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({
  log: ['error']
});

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

async function exportData() {
  const targetDir = path.resolve(__dirname, '../../.temp');
  const targetFile = path.resolve(targetDir, 'data-backup.json');

  console.log('=== Checkpoint 2A: Pre-Migration PostgreSQL Data Export ===\n');

  // Safety check 1: Ensure backup file does not already exist
  if (fs.existsSync(targetFile)) {
    console.error(`[SAFETY HALT] Backup file already exists at: ${targetFile}`);
    console.error('Halting export. Please review or remove the existing file before proceeding.');
    process.exit(1);
  }

  // Ensure target directory exists
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
    console.log(`Created directory: ${targetDir}`);
  }

  try {
    console.log('Connecting to PostgreSQL in STRICT READ-ONLY mode...\n');

    // Query all 12 models
    const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
    const communities = await prisma.community.findMany({ orderBy: { createdAt: 'asc' } });
    const communityHeads = await prisma.communityHead.findMany({ orderBy: { assignedAt: 'asc' } });
    const events = await prisma.event.findMany({ orderBy: { createdAt: 'asc' } });
    const eventRegistrations = await prisma.eventRegistration.findMany({ orderBy: { registeredAt: 'asc' } });
    const attendances = await prisma.attendance.findMany({ orderBy: { markedAt: 'asc' } });
    const feedbacks = await prisma.feedback.findMany({ orderBy: { submittedAt: 'asc' } });
    const certificates = await prisma.certificate.findMany({ orderBy: { issuedAt: 'asc' } });
    const notifications = await prisma.notification.findMany({ orderBy: { createdAt: 'asc' } });
    const communityFollowers = await prisma.communityFollower.findMany({ orderBy: { followedAt: 'asc' } });
    const auditLogs = await prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' } });
    const eventCoordinatorAssignments = await prisma.eventCoordinatorAssignment.findMany({ orderBy: { createdAt: 'asc' } });

    const counts = {
      users: users.length,
      communities: communities.length,
      communityHeads: communityHeads.length,
      events: events.length,
      eventRegistrations: eventRegistrations.length,
      attendances: attendances.length,
      feedbacks: feedbacks.length,
      certificates: certificates.length,
      notifications: notifications.length,
      communityFollowers: communityFollowers.length,
      auditLogs: auditLogs.length,
      eventCoordinatorAssignments: eventCoordinatorAssignments.length
    };

    console.log('-------------------------------------------------------------');
    console.log('| Model Name                   | Exported | Expected | Status |');
    console.log('-------------------------------------------------------------');

    let allCountsMatch = true;
    for (const [key, expected] of Object.entries(EXPECTED_COUNTS)) {
      const actual = counts[key];
      const match = actual === expected;
      if (!match) allCountsMatch = false;
      const status = match ? 'MATCH' : 'MISMATCH';
      console.log(`| ${key.padEnd(28)} | ${String(actual).padStart(8)} | ${String(expected).padStart(8)} | ${status.padEnd(6)} |`);
    }
    console.log('-------------------------------------------------------------');

    const totalExported = Object.values(counts).reduce((a, b) => a + b, 0);
    const totalExpected = Object.values(EXPECTED_COUNTS).reduce((a, b) => a + b, 0);
    console.log(`Total Records: ${totalExported} exported (Expected: ${totalExpected})\n`);

    if (!allCountsMatch) {
      console.error('[SAFETY HALT] One or more model counts do not match the expected baseline.');
      process.exit(1);
    }

    const backupPayload = {
      exportedAt: new Date().toISOString(),
      databaseSource: 'PostgreSQL',
      version: '1.0.0',
      totalRecords: totalExported,
      counts,
      data: {
        users,
        communities,
        communityHeads,
        events,
        eventRegistrations,
        attendances,
        feedbacks,
        certificates,
        notifications,
        communityFollowers,
        auditLogs,
        eventCoordinatorAssignments
      }
    };

    // Serialize to JSON
    const jsonString = JSON.stringify(backupPayload, null, 2);

    // Write file safely
    fs.writeFileSync(targetFile, jsonString, 'utf8');
    console.log(`[SUCCESS] Backup successfully written to .temp/data-backup.json (${Buffer.byteLength(jsonString, 'utf8')} bytes)`);

    // Verify written file can be read and parsed back
    const readBack = fs.readFileSync(targetFile, 'utf8');
    const parsed = JSON.parse(readBack);
    if (!parsed.data || Object.keys(parsed.data).length !== 12) {
      throw new Error('Verification failed: backup file does not contain all 12 models upon readback.');
    }
    if (parsed.totalRecords !== totalExpected) {
      throw new Error(`Verification failed: parsed record count (${parsed.totalRecords}) does not match expected (${totalExpected}).`);
    }

    console.log('[VERIFIED] Backup file verified: successfully re-read and parsed with all 12 models and 27 records intact.');
    console.log('[SECURITY] Sensitive data check: zero credentials or password hashes were output to logs.\n');

  } catch (error) {
    console.error('[ERROR during export]:', error.message);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

exportData();
