const { PrismaClient } = require('@prisma/client');
const { hashPassword } = require('../src/utils/password');

const prisma = new PrismaClient();

// Default development dummy password - only for local testing / review MVP
const DEV_SEED_PASSWORD = process.env.DEV_SEED_PASSWORD || 'DevPass123!';

/**
 * Seed script to populate initial development test accounts for Review MVP.
 * Provides isolated accounts for all 4 roles plus an inactive account for verification.
 */
async function main() {
  console.log('--- Initializing Development Account Seeding ---');
  const passwordHash = await hashPassword(DEV_SEED_PASSWORD);

  const seedUsers = [
    {
      email: 'admin@college.edu',
      name: 'System Administrator',
      role: 'ADMIN',
      isActive: true
    },
    {
      email: 'head.coding@college.edu',
      name: 'Coding Club Lead',
      role: 'COMMUNITY_HEAD',
      isActive: true
    },
    {
      email: 'student@college.edu',
      name: 'Alex Student',
      role: 'STUDENT',
      isActive: true
    },
    {
      email: 'coordinator@college.edu',
      name: 'Sam Coordinator',
      role: 'ATTENDANCE_COORDINATOR',
      isActive: true
    },
    {
      email: 'inactive.student@college.edu',
      name: 'Inactive Student',
      role: 'STUDENT',
      isActive: false
    }
  ];

  for (const user of seedUsers) {
    const upserted = await prisma.user.upsert({
      where: { email: user.email },
      update: {
        name: user.name,
        passwordHash,
        role: user.role,
        isActive: user.isActive
      },
      create: {
        name: user.name,
        email: user.email,
        passwordHash,
        role: user.role,
        isActive: user.isActive
      }
    });

    console.log(`[SEED] ${upserted.email} | Role: ${upserted.role} | Active: ${upserted.isActive}`);
  }

  // Seed demo community: Coding Society
  const codingCommunity = await prisma.community.upsert({
    where: { name: 'Coding Society' },
    update: {
      description: 'Official collegiate programming, hackathons, and technical projects society.',
      themeConfig: {
        primaryAccent: '#2563EB',
        accentSoft: '#EFF6FF',
        badgeVariant: 'blue'
      },
      isActive: true
    },
    create: {
      name: 'Coding Society',
      description: 'Official collegiate programming, hackathons, and technical projects society.',
      themeConfig: {
        primaryAccent: '#2563EB',
        accentSoft: '#EFF6FF',
        badgeVariant: 'blue'
      },
      isActive: true
    }
  });
  console.log(`[SEED] Community: ${codingCommunity.name} (${codingCommunity.id})`);

  // Assign head.coding@college.edu as Community Head for Coding Society
  const headUser = await prisma.user.findUnique({
    where: { email: 'head.coding@college.edu' }
  });

  if (headUser) {
    const headAssignment = await prisma.communityHead.upsert({
      where: { userId: headUser.id },
      update: {
        communityId: codingCommunity.id,
        isActive: true
      },
      create: {
        userId: headUser.id,
        communityId: codingCommunity.id,
        isActive: true
      }
    });
    console.log(`[SEED] Assigned ${headUser.email} as head of ${codingCommunity.name}`);
  }

  console.log('--- Seeding Completed Successfully ---');
  console.log(`Development password for all accounts: ${DEV_SEED_PASSWORD}`);
  console.log('NOTE: These are dummy development credentials for Review MVP verification only.');
}

main()
  .catch((e) => {
    console.error('Seeding failed with error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
