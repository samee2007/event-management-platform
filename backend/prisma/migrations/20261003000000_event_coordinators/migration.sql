-- ==============================================================================
-- Migration: 20261003000000_event_coordinators
-- Purpose: Introduce event_coordinators table and migrate Role enum to remove ATTENDANCE_COORDINATOR
-- ==============================================================================

-- Step 1: Convert any existing users with ATTENDANCE_COORDINATOR role to STUDENT
UPDATE "users" SET "role" = 'STUDENT' WHERE "role"::text = 'ATTENDANCE_COORDINATOR';

-- Step 2: Safe PostgreSQL Enum Migration for Role
CREATE TYPE "Role_new" AS ENUM ('ADMIN', 'COMMUNITY_HEAD', 'STUDENT');
ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "users" ALTER COLUMN "role" TYPE "Role_new" USING ("role"::text::"Role_new");
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'STUDENT'::"Role_new";
DROP TYPE "Role";
ALTER TYPE "Role_new" RENAME TO "Role";

-- Step 3: Create event_coordinators table
CREATE TABLE "event_coordinators" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "assigned_by" UUID,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "event_coordinators_pkey" PRIMARY KEY ("id")
);

-- Step 4: Create Indexes
CREATE UNIQUE INDEX "event_coordinators_event_id_user_id_key" ON "event_coordinators"("event_id", "user_id");
CREATE INDEX "event_coordinators_event_id_idx" ON "event_coordinators"("event_id");
CREATE INDEX "event_coordinators_user_id_idx" ON "event_coordinators"("user_id");
CREATE INDEX "event_coordinators_event_id_is_active_idx" ON "event_coordinators"("event_id", "is_active");
CREATE INDEX "event_coordinators_user_id_is_active_idx" ON "event_coordinators"("user_id", "is_active");

-- Step 5: Add Foreign Keys
ALTER TABLE "event_coordinators" ADD CONSTRAINT "event_coordinators_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "event_coordinators" ADD CONSTRAINT "event_coordinators_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "event_coordinators" ADD CONSTRAINT "event_coordinators_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
