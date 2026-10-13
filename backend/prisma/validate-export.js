/**
 * Validate PostgreSQL Export before MongoDB Import
 * Checkpoint 2D-B: Strict read-only audit of .temp/data-backup.json
 */
const fs = require('fs');
const path = require('path');

const backupPath = path.resolve(__dirname, '../../.temp/data-backup.json');

function validate() {
  console.log('=== Pre-Import Data Validation ===\n');

  if (!fs.existsSync(backupPath)) {
    console.error(`Backup file not found at: ${backupPath}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(backupPath, 'utf8');
  const backup = JSON.parse(raw);

  const models = [
    'users',
    'communities',
    'communityHeads',
    'events',
    'eventRegistrations',
    'attendances',
    'feedbacks',
    'certificates',
    'notifications',
    'communityFollowers',
    'auditLogs',
    'eventCoordinatorAssignments'
  ];

  const expectedCounts = {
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

  let totalRecords = 0;
  for (const m of models) {
    const list = backup.data[m];
    if (!Array.isArray(list)) {
      throw new Error(`Model ${m} is missing from data or not an array`);
    }
    const count = list.length;
    totalRecords += count;
    const expected = expectedCounts[m];
    if (count !== expected) {
      throw new Error(`Count mismatch for ${m}: got ${count}, expected ${expected}`);
    }
    console.log(`[OK] Model ${m.padEnd(28)}: ${count} records (Matches expected)`);
  }

  console.log(`\nTotal Records: ${totalRecords} (Expected: 27)`);

  // Check ID duplicates
  for (const m of models) {
    const ids = new Set();
    for (const item of backup.data[m]) {
      if (!item.id || typeof item.id !== 'string') {
        throw new Error(`Model ${m} record missing string id`);
      }
      if (ids.has(item.id)) {
        throw new Error(`Duplicate id detected in model ${m}: ${item.id}`);
      }
      ids.add(item.id);
    }
  }
  console.log('[OK] Primary Key IDs: Zero duplicates found across all 12 models.');

  // Validate Foreign Key references
  const userIds = new Set(backup.data.users.map(u => u.id));
  const communityIds = new Set(backup.data.communities.map(c => c.id));
  const eventIds = new Set(backup.data.events.map(e => e.id));

  // Check CommunityHeads
  for (const ch of backup.data.communityHeads) {
    if (!userIds.has(ch.userId)) throw new Error(`CommunityHead references missing userId`);
    if (!communityIds.has(ch.communityId)) throw new Error(`CommunityHead references missing communityId`);
  }

  // Check Events
  for (const ev of backup.data.events) {
    if (!communityIds.has(ev.communityId)) throw new Error(`Event references missing communityId`);
    if (!userIds.has(ev.createdBy)) throw new Error(`Event references missing createdBy`);
  }

  // Check EventRegistrations
  for (const reg of backup.data.eventRegistrations) {
    if (!eventIds.has(reg.eventId)) throw new Error(`Registration references missing eventId`);
    if (!userIds.has(reg.userId)) throw new Error(`Registration references missing userId`);
  }

  // Check Attendance
  for (const att of backup.data.attendances) {
    if (!eventIds.has(att.eventId)) throw new Error(`Attendance references missing eventId`);
    if (!userIds.has(att.userId)) throw new Error(`Attendance references missing userId`);
    if (!userIds.has(att.markedBy)) throw new Error(`Attendance references missing markedBy`);
  }

  // Check Certificates
  for (const cert of backup.data.certificates) {
    if (!eventIds.has(cert.eventId)) throw new Error(`Certificate references missing eventId`);
    if (!userIds.has(cert.userId)) throw new Error(`Certificate references missing userId`);
  }

  // Check Notifications
  for (const notif of backup.data.notifications) {
    if (!userIds.has(notif.userId)) throw new Error(`Notification references missing userId`);
    if (notif.eventId && !eventIds.has(notif.eventId)) throw new Error(`Notification references missing eventId`);
  }

  // Check EventCoordinatorAssignments
  for (const coord of backup.data.eventCoordinatorAssignments) {
    if (!eventIds.has(coord.eventId)) throw new Error(`Coordinator references missing eventId`);
    if (!userIds.has(coord.userId)) throw new Error(`Coordinator references missing userId`);
    if (coord.assignedBy && !userIds.has(coord.assignedBy)) throw new Error(`Coordinator references missing assignedBy`);
  }

  console.log('[OK] Referential Integrity: All foreign key references resolve cleanly.');

  // Validate dates
  const DATE_FIELDS = new Set([
    'createdAt', 'updatedAt', 'assignedAt', 'registeredAt', 'cancelledAt',
    'markedAt', 'submittedAt', 'issuedAt', 'readAt', 'followedAt',
    'startTime', 'endTime', 'registrationDeadline'
  ]);
  for (const m of models) {
    for (const item of backup.data[m]) {
      for (const [k, v] of Object.entries(item)) {
        if (DATE_FIELDS.has(k)) {
          if (v && isNaN(Date.parse(v))) {
            throw new Error(`Invalid date string in ${m}.${k}: ${v}`);
          }
        }
      }
    }
  }
  console.log('[OK] Timestamps: All date/time fields serialize to valid ISO 8601 timestamps.');

  console.log('\nPre-Import Validation PASSED completely. Ready for repeat-safe import!\n');
}

validate();
