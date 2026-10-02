# Database Schema Design (Initial Draft)

> **Status:** INITIAL DESIGN — SUBJECT TO TEAM REVIEW & CONFIRMATION
> **Target Database Engine:** PostgreSQL (Relational / ACID-Compliant)
> **Notice:** Do NOT create SQL tables or execute database migrations yet. This document establishes the conceptual and logical relational data model for Phase 1 planning.

---

## 🏛️ Architectural Rationale for PostgreSQL

The Centralized College Society Event Management Platform requires strict data integrity, foreign key relational constraints, and transaction-safe concurrency control (specifically for limited-seat event registrations). PostgreSQL was chosen over NoSQL alternatives (such as MongoDB) to provide:
1. Strict relational guarantees between users, societies, registrations, and certificates.
2. ACID transaction isolation to prevent overbooking past seat capacity.
3. Native composite unique constraints (e.g., ensuring a student cannot register more than once for an event).
4. Relational integrity to guarantee certificates can only link to verified attendances.

---

## 🗺️ Entity Relationship Overview

```
                      +-------------------+
                      |       users       |
                      +-------------------+
                        | 1        1 |  1
                        |            |  |
           +------------+            |  +--------------------+
           | 1                       |                       | *
+--------------------+               |             +--------------------+
|  student_profiles  |               |             |community_followers |
+--------------------+               |             +--------------------+
           | 1                       |                       | * (follows)
           |                         | 1                     | 1
           |               +--------------------+  +--------------------+
           |               |  community_heads   |->|    communities     |
           |               +--------------------+  +--------------------+
           |                         | * (assigned)          | 1
           |                         |                       |
           |                         +-----------+           | *
           |                                     | +--------------------+
           |                                     +-|       events       |
           |                                       +--------------------+
           |                                                 | 1
           |                                                 |
           | *                                               | *
+--------------------+                             +--------------------+
| event_registrations|<----------------------------+    attendances     |
+--------------------+        (verified)           +--------------------+
           | 1                                               | 1
           |                                                 |
           | 1                                               | 1
+--------------------+                             +--------------------+
|     feedbacks      |                             |    certificates    |
+--------------------+                             +--------------------+
```

---

## 📦 Planned Entities & Field Specifications

### 1. `users`
- **Purpose:** Central authentication identity for all platform actors (Students, Community Heads, Admins).
- **Important Fields:**
  - `id` (UUID / BIGINT, PK): Unique system identifier.
  - `email` (VARCHAR(255), UNIQUE, NOT NULL): Institutional email address (e.g., `@college.edu`).
  - `password_hash` (VARCHAR(255), NOT NULL): Securely salted hash (e.g., bcrypt/argon2).
  - `full_name` (VARCHAR(150), NOT NULL): Official name of the individual.
  - `role` (ENUM: `'STUDENT'`, `'COMMUNITY_HEAD'`, `'ADMIN'`, NOT NULL, DEFAULT `'STUDENT'`).
  - `is_active` (BOOLEAN, DEFAULT TRUE): Soft-disable or suspension flag.
  - `created_at` (TIMESTAMPTZ, DEFAULT NOW()).
  - `updated_at` (TIMESTAMPTZ, DEFAULT NOW()).
- **Relationships:**
  - One-to-One with `student_profiles` (if `role == 'STUDENT'`).
  - One-to-Many with `community_heads` (a user may manage one or more communities).
  - One-to-Many with `community_followers` (a student follows communities for event notifications).
  - One-to-Many with `notifications`.

---

### 2. `student_profiles`
- **Purpose:** Stores academic and demographic data specific to students for event rosters and certificate generation.
- **Important Fields:**
  - `id` (UUID / BIGINT, PK).
  - `user_id` (UUID / BIGINT, UNIQUE, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
  - `roll_number` / `student_id` (VARCHAR(50), UNIQUE, NOT NULL): College registration number.
  - `department` (VARCHAR(100), NOT NULL): Department/branch (e.g., Computer Science, Mechanical).
  - `year_of_study` (SMALLINT, NOT NULL): Current academic year (e.g., 1, 2, 3, 4).
  - `phone_number` (VARCHAR(20), NULLABLE): Emergency/operational contact number.
- **Relationships:**
  - Belongs to `users` (1:1).
  - One-to-Many with `event_registrations`.
  - One-to-Many with `feedbacks`.
  - One-to-Many with `certificates`.

---

### 3. `communities` (Societies / Clubs)
- **Purpose:** Represents an official collegiate society, technical club, or student chapter (e.g., Coding Society, Cultural Society, Literary Society, Quiz Society, Photography Society, Entrepreneurship Society).
- **Important Fields:**
  - `id` (UUID / BIGINT, PK).
  - `name` (VARCHAR(150), UNIQUE, NOT NULL): Name of the society.
  - `slug` (VARCHAR(150), UNIQUE, NOT NULL): URL-safe identifier.
  - `description` (TEXT, NOT NULL): Overview and mission statement of the club.
  - `category` (VARCHAR(50), NOT NULL): e.g., "Technical", "Cultural", "Sports", "Literary".
  - `logo_url` (VARCHAR(500), NULLABLE): Media asset path.
  - `theme_config` (JSONB, NULLABLE): Reusable styling tokens (primary accent color, banner style, badge theme) to support community-specific themed pages.
  - `is_active` (BOOLEAN, DEFAULT TRUE).
  - `created_at` (TIMESTAMPTZ, DEFAULT NOW()).
- **Relationships:**
  - One-to-Many with `community_heads` (a community may have multiple leads/faculty coordinators).
  - One-to-Many with `community_followers` (students subscribed via "Notify Me").
  - One-to-Many with `events` (a community organizes multiple events).

---

### 4. `community_heads`
- **Purpose:** Explicit mapping of authorized users to communities they are permitted to govern.
- **Important Fields:**
  - `id` (UUID / BIGINT, PK).
  - `community_id` (UUID / BIGINT, NOT NULL, FK -> `communities.id` ON DELETE CASCADE).
  - `user_id` (UUID / BIGINT, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
  - `designation` (VARCHAR(100), NOT NULL): e.g., "President", "Secretary", "Faculty Coordinator".
  - `assigned_at` (TIMESTAMPTZ, DEFAULT NOW()).
- **Constraints & Rules:**
  - **Unique Composite:** `UNIQUE (community_id, user_id)` prevents assigning the same head multiple times to a single community.
- **Relationships:**
  - Belongs to `communities` (Many-to-One).
  - Belongs to `users` (Many-to-One).

---

### 5. `community_followers` (Community "Notify Me" Subscriptions)
- **Purpose:** Enables students to express interest in a specific society ("Notify Me") without registering for a specific event, triggering automated notification/email alerts whenever that society publishes a new event.
- **Important Fields:**
  - `id` (UUID / BIGINT, PK).
  - `user_id` (UUID / BIGINT, NOT NULL, FK -> `users.id` ON DELETE CASCADE): Subscribed student.
  - `community_id` (UUID / BIGINT, NOT NULL, FK -> `communities.id` ON DELETE CASCADE): Followed society.
  - `followed_at` (TIMESTAMPTZ, DEFAULT NOW()).
- **Constraints & Rules:**
  - **Unique Composite:** `UNIQUE (user_id, community_id)` guarantees a student cannot follow the same community multiple times.
- **Relationships:**
  - Belongs to `users` (Many-to-One).
  - Belongs to `communities` (Many-to-One).

---

### 6. `events`
- **Purpose:** Represents a scheduled workshop, seminar, competition, or hackathon.
- **Important Fields:**
  - `id` (UUID / BIGINT, PK).
  - `community_id` (UUID / BIGINT, NOT NULL, FK -> `communities.id`).
  - `created_by` (UUID / BIGINT, NOT NULL, FK -> `users.id`): Organizer who created the event draft.
  - `title` (VARCHAR(200), NOT NULL): Official event title.
  - `description` (TEXT, NOT NULL): Comprehensive details, agenda, and guidelines.
  - `banner_image_url` (VARCHAR(500), NULLABLE): Promotional poster image asset.
  - `venue` (VARCHAR(200), NOT NULL): Physical hall or virtual link.
  - `start_time` (TIMESTAMPTZ, NOT NULL): Event beginning timestamp.
  - `end_time` (TIMESTAMPTZ, NOT NULL): Event conclusion timestamp.
  - `registration_deadline` (TIMESTAMPTZ, NOT NULL): Cutoff time for student signups.
  - `capacity` (INTEGER, NOT NULL): Maximum permissible registrants.
  - `registered_count` (INTEGER, NOT NULL, DEFAULT 0): Cache of confirmed registrations, protected by transactions.
  - `status` (ENUM: `'DRAFT'`, `'PENDING_APPROVAL'`, `'PUBLISHED'`, `'CANCELLED'`, `'COMPLETED'`).
  - `is_certificate_enabled` (BOOLEAN, DEFAULT TRUE): Flag indicating whether attendees qualify for automated certificates.
  - `created_at` (TIMESTAMPTZ, DEFAULT NOW()).
  - `updated_at` (TIMESTAMPTZ, DEFAULT NOW()).
- **Relationships:**
  - Belongs to `communities` (Many-to-One).
  - Created by `users` (Many-to-One).
  - One-to-Many with `event_registrations`.
  - One-to-Many with `attendances`.
  - One-to-Many with `feedbacks`.
  - One-to-Many with `certificates`.

---

### 7. `event_registrations`
- **Purpose:** Tracks student registration for an event, seat reservation status, and lifecycle.
- **Important Fields:**
  - `id` (UUID / BIGINT, PK).
  - `event_id` (UUID / BIGINT, NOT NULL, FK -> `events.id` ON DELETE CASCADE).
  - `user_id` (UUID / BIGINT, NOT NULL, FK -> `users.id` ON DELETE CASCADE): Student registering.
  - `status` (ENUM: `'CONFIRMED'`, `'WAITLISTED'`, `'CANCELLED'`).
  - `registered_at` (TIMESTAMPTZ, DEFAULT NOW()).
- **Critical Constraints & Concurrency Rules:**
  - **Duplicate Prevention:** A composite unique key constraint `UNIQUE (event_id, user_id)` MUST be enforced at the database level to mathematically prevent duplicate registrations.
  - **Time-Conflict Prevention:** The application transaction must check that the student does not have another active registration whose `[start_time, end_time]` overlaps with the target event (`EVENT_TIME_CONFLICT`).
  - **Capacity / Seat Safety:** When a registration is inserted, it must execute within a database transaction that verifies `registered_count < capacity` using row-level locking (`SELECT ... FOR UPDATE` on the event row) to ensure concurrency safety during registration rushes.
- **Relationships:**
  - Belongs to `events` (Many-to-One).
  - Belongs to `users` (Many-to-One).
  - One-to-One with `attendances`.

---

### 8. `attendances`
- **Purpose:** Records verified physical/virtual attendance during the event.
- **Implementation Staging Note:**
  - **Core / MVP Requirement:** Manual attendance marking by Admin or designated entry coordinator (`MANUAL_CHECKIN`).
  - **Advanced / Optional Enhancement:** QR-code-based check-in (`QR_SCAN`). QR scanning is explicitly NOT a dependency for initial system launch.
- **Important Fields:**
  - `id` (UUID / BIGINT, PK).
  - `event_id` (UUID / BIGINT, NOT NULL, FK -> `events.id`).
  - `user_id` (UUID / BIGINT, NOT NULL, FK -> `users.id`).
  - `registration_id` (UUID / BIGINT, UNIQUE, NOT NULL, FK -> `event_registrations.id`): Verification link.
  - `marked_by` (UUID / BIGINT, NOT NULL, FK -> `users.id`): Coordinator/Admin who verified.
  - `check_in_time` (TIMESTAMPTZ, DEFAULT NOW()).
  - `method` (ENUM: `'MANUAL_CHECKIN'`, `'QR_SCAN'`, DEFAULT `'MANUAL_CHECKIN'`).
- **Constraints & Rules:**
  - **Unique Check-in:** `UNIQUE (event_id, user_id)` ensures a participant can only be marked present once per event.
  - Attendance is a strict prerequisite for certificate eligibility.
- **Relationships:**
  - Belongs to `events` (Many-to-One).
  - Belongs to `users` (Many-to-One).
  - Belongs to `event_registrations` (One-to-One).

---

### 9. `feedbacks`
- **Purpose:** Captures multi-attribute student evaluations, ratings, and qualitative comments after attending a completed event.
- **Important Fields:**
  - `id` (UUID / BIGINT, PK).
  - `event_id` (UUID / BIGINT, NOT NULL, FK -> `events.id`).
  - `user_id` (UUID / BIGINT, NOT NULL, FK -> `users.id`).
  - `overall_rating` (SMALLINT, NOT NULL): Scale 1 to 5 (`CHECK (overall_rating >= 1 AND overall_rating <= 5)`).
  - `organization_rating` (SMALLINT, NULLABLE): Scale 1 to 5 (`CHECK (organization_rating >= 1 AND organization_rating <= 5)`).
  - `venue_rating` (SMALLINT, NULLABLE): Scale 1 to 5 (`CHECK (venue_rating >= 1 AND venue_rating <= 5)`).
  - `content_quality_rating` (SMALLINT, NULLABLE): Scale 1 to 5 (`CHECK (content_quality_rating >= 1 AND content_quality_rating <= 5)`).
  - `management_rating` (SMALLINT, NULLABLE): Scale 1 to 5 (`CHECK (management_rating >= 1 AND management_rating <= 5)`).
  - `comments` (TEXT, NULLABLE): Detailed suggestions and free-text remarks.
  - `submitted_at` (TIMESTAMPTZ, DEFAULT NOW()).
- **Constraints & Rules:**
  - **Single Submission:** `UNIQUE (event_id, user_id)` prevents multiple feedback entries from the same user for the same event.
  - Feedback can only be submitted if the student was marked present in `attendances` and the event status is `'COMPLETED'`.
- **Relationships:**
  - Belongs to `events` (Many-to-One).
  - Belongs to `users` (Many-to-One).

---

### 10. `certificates`
- **Purpose:** Stores issued credential metadata, unique verification codes, and generated PDF asset links in the student's permanent "My Certificates" digital record.
- **Implementation Staging Note:**
  - **Core Functionality:** Automated certificate generation based on attendance and permanent student storage in "My Certificates".
  - **Future Enhancement (Section 11.4):** A public certificate verification portal (allowing unauthenticated public lookup via `certificate_uuid`) is classified as a future enhancement rather than an MVP launch blocker.
- **Important Fields:**
  - `id` (UUID / BIGINT, PK).
  - `certificate_uuid` (UUID, UNIQUE, NOT NULL): Unique verification token.
  - `event_id` (UUID / BIGINT, NOT NULL, FK -> `events.id`).
  - `user_id` (UUID / BIGINT, NOT NULL, FK -> `users.id`).
  - `attendance_id` (UUID / BIGINT, UNIQUE, NOT NULL, FK -> `attendances.id`): Direct audit link proving attendance.
  - `certificate_url` (VARCHAR(500), NOT NULL): Cloud storage path to the generated PDF.
  - `issued_at` (TIMESTAMPTZ, DEFAULT NOW()).
- **Constraints & Rules:**
  - **Eligibility Verification:** A certificate record can ONLY be issued if the student has an active `REGISTERED` status, a corresponding valid `PRESENT` record in `attendances`, the event has `is_certificate_enabled = TRUE`, and the event has concluded (`events.status == 'COMPLETED'` or `NOW() >= events.end_time`).
  - **Unique Issuance:** `UNIQUE (event_id, user_id)` guarantees each participant receives exactly one certificate per event.
- **Relationships:**
  - Belongs to `events` (Many-to-One).
  - Belongs to `users` (Many-to-One).
  - Belongs to `attendances` (One-to-One).

---

### 11. `notifications`
- **Purpose:** System-level and user-specific alerts (e.g., event approvals, registration confirmations, reminder alerts, community "Notify Me" updates, certificate availability).
- **Important Fields:**
  - `id` (UUID / BIGINT, PK).
  - `user_id` (UUID / BIGINT, NOT NULL, FK -> `users.id` ON DELETE CASCADE).
  - `title` (VARCHAR(150), NOT NULL).
  - `message` (TEXT, NOT NULL).
  - `type` (ENUM: `'INFO'`, `'EVENT_UPDATE'`, `'REGISTRATION'`, `'CERTIFICATE'`, `'APPROVAL'`, `'COMMUNITY_UPDATE'`).
  - `is_read` (BOOLEAN, DEFAULT FALSE).
  - `action_url` (VARCHAR(255), NULLABLE): Deep link to relevant screen in application.
  - `created_at` (TIMESTAMPTZ, DEFAULT NOW()).
- **Relationships:**
  - Belongs to `users` (Many-to-One).

---

### 12. `event_coordinators` (`EventCoordinatorAssignment`)
- **Purpose:** Explicit mapping of authorized student coordinators to specific events they are permitted to conduct check-in and roster verification for.
- **Important Fields:**
  - `id` (UUID, PK).
  - `event_id` (UUID, NOT NULL, FK -> `events.id` ON DELETE RESTRICT).
  - `user_id` (UUID, NOT NULL, FK -> `users.id` ON DELETE RESTRICT): Assigned student coordinator (must have role `STUDENT`).
  - `assigned_by` (UUID, NULLABLE, FK -> `users.id` ON DELETE SET NULL): Community Head or Admin who created assignment.
  - `assigned_at` (TIMESTAMPTZ, DEFAULT NOW()).
  - `is_active` (BOOLEAN, DEFAULT TRUE): Soft-revocation flag preserving historical audit records.
  - `created_at` (TIMESTAMPTZ, DEFAULT NOW()).
  - `updated_at` (TIMESTAMPTZ, DEFAULT NOW()).
- **Constraints & Rules:**
  - **Unique Composite:** `UNIQUE (event_id, user_id)` mathematically prevents duplicate coordinator assignment rows for the same event.
  - **Role Constraint:** Only active users with role `STUDENT` can be assigned. Admins and Community Heads cannot be assigned.
  - **Scoping:** Grants attendance and roster access strictly to the assigned event; zero access to other events.
- **Indexes:**
  - `(event_id)`
  - `(user_id)`
  - `(event_id, is_active)`
  - `(user_id, is_active)`
- **Relationships:**
  - Belongs to `events` (Many-to-One).
  - Belongs to `users` (Many-to-One via `EventCoordinator`).
  - Belongs to `users` (Many-to-One via `CoordinatorAssigner`).

---

## 🔒 Critical Integrity Policies & Safeguards

| Area | Policy Description | Database Mechanism |
| :--- | :--- | :--- |
| **Duplicate Registrations** | A student must never register for the same event multiple times. | `UNIQUE (event_id, user_id)` on `event_registrations` |
| **Time-Conflict Safeguard** | A student cannot register for events with overlapping timings. | Enforced in registration transaction querying active registered event time ranges (`EVENT_TIME_CONFLICT`) |
| **Capacity Safeguard** | Number of confirmed registrations must not exceed `events.capacity`. | Handled via transaction row-lock (`SELECT ... FOR UPDATE`) + `CHECK (registered_count <= capacity)` |
| **Community Following** | A student can follow a community once for "Notify Me" alerts. | `UNIQUE (user_id, community_id)` on `community_followers` |
| **Attendance Linkage** | Attendance can only be recorded for students who possess a valid registration. | FK `registration_id` on `attendances` |
| **Certificate Eligibility** | Certificates must only be generated for attendees with confirmed attendance once the event has concluded (`COMPLETED` or `NOW() >= events.end_time`). | 1:1 FK `attendance_id` on `certificates` + `UNIQUE (event_id, user_id)` |
| **Community Authorization** | Community Heads can only modify events belonging to their assigned community. | Verified through relation `community_heads (user_id, community_id)` |

---

## 📝 Pending Review Items

1. **Attendance Authority:** The source document notes attendance is managed by the Admin, with venue-level marking by event entry points. Team clarification is pending on whether Community Heads are granted default check-in permissions for their community events.
2. **Waitlist Mechanism:** Determine whether waitlisted students should be promoted automatically on cancellation, or manually by the Community Head.
3. **External / Guest Registrations:** Clarify whether users without institutional email addresses can register for open hackathons or inter-college events.
4. **ORM / Query Builder Selection:** Finalize whether to use Prisma, Drizzle, Kysely, or raw SQL migrations in Phase 1.
