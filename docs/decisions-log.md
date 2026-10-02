# Architectural Decisions Log (ADR)

> **Purpose:** This document records critical architectural and organizational decisions agreed upon for the Centralized College Society Event Management Platform. These decisions provide binding context for developers, reviewers, and future contributors.

---

## 📜 Recorded Decisions

### ADR-001: Selection of Core Technology Foundation
- **Status:** APPROVED (Faculty & Team Confirmed)
- **Context:** The original Review I and project planning documentation presented several architectural options and recommended a primary technology direction for discussion, noting that final technology choices remained subject to faculty guidance and team confirmation. Proposals to alter this direction (such as switching to MERN with MongoDB or adopting complex microservice frameworks) were reviewed.
- **Decision:** Following faculty approval and project team confirmation, the team has formally finalized and approved the following technology foundation for implementation:
  - **Frontend:** React + Vite + Progressive Web App (PWA) support (providing an app-like mobile experience for students without native app overhead).
  - **Backend:** Node.js + Express.js REST API (leveraging unified JavaScript across client and server with modular routing and middleware-based RBAC).
  - **Database:** PostgreSQL (ensuring strict ACID transactional safety, relational foreign keys, and concurrency-safe seat quotas).
- **Consequence & Governance:**
  - This confirmed stack serves as the project's binding technology foundation for subsequent phases.
  - The team will avoid arbitrary stack deviations or adopting MongoDB merely because MERN is taught in coursework.
  - The project will strictly avoid introducing heavy or unnecessary enterprise infrastructure (such as Kafka, Kubernetes, Redis, or microservices) without a demonstrated and documented requirement.

---

### ADR-002: Strict Phased Development (Phase 0 Foundation Before Features)
- **Status:** APPROVED
- **Context:** Building complex application features without foundational alignment leads to technical debt, mismatched API contracts, inconsistent schemas, and merge conflicts.
- **Decision:** The project will establish Phase 0 (Project Foundation) in its entirety before any application features, screens, or database migrations are implemented.
- **Consequence:** No authentication, registration logic, CRUD endpoints, or dashboard screens may be built during Phase 0. Feature development begins only in planned, sequential phases.

---

### ADR-003: Single Shared Repository (Monorepo Structure)
- **Status:** APPROVED
- **Context:** Deciding between separate Git repositories for frontend and backend versus a single repository.
- **Decision:** The project will be developed as one shared Git repository containing both `frontend/` and `backend/` subdirectories, along with shared `docs/`.
- **Consequence:** The team maintains a single source of truth. Disconnected standalone projects developed on individual laptops that require painful manual merging later are strictly prohibited. Pull requests and feature branches manage updates across the stack.

---

### ADR-004: Protected Shared Contracts & Collaborative Governance
- **Status:** APPROVED
- **Context:** Ad-hoc changes to database schemas, REST endpoint routes, user roles, or business rules by individual team members create integration breakage.
- **Decision:** Major shared contracts—specifically `schema.md`, `api-contract.md`, `roles.md`, and `business-rules.md`—must be formally proposed, discussed, and updated in `/docs` before corresponding code is written or merged.
- **Consequence:** Front-end and back-end team members work against documented, immutable expectations. Breaking changes must be flagged in pull requests.

---

### ADR-005: Alignment with Source Material Requirements (Revision 2 Review)
- **Status:** APPROVED
- **Context:** Following the consistency review of `Event_Management_Platform_Project_Document_v2-1.docx`, foundational documentation was refined to incorporate explicit project constraints:
- **Clarifications Recorded:**
  1. **Time-Conflict Prevention:** The registration engine must validate that a student's attempted registration does not overlap with any existing active registered event timings (`EVENT_TIME_CONFLICT`).
  2. **Community "Notify Me" & Followers:** A dedicated follower relation (`community_followers`) allows students to subscribe to society updates and receive automated alerts on newly published events without registering for a specific event.
  3. **Event Deletion vs. Cancellation:** Admin retains sole unrestricted permanent deletion authority across the system. Community Heads have restricted rights and must use the event cancellation/withdrawal workflow.
  4. **Attendance Staging:** Manual attendance marking (by Admin/entry coordinators) is the Core/MVP launch requirement. QR-code check-in is an optional Advanced feature and must not block core delivery.
  5. **Multi-Attribute Feedback:** Post-event feedback is structured across multiple rating dimensions (Overall, Organization, Venue, Content Quality, Management) plus comments.
  6. **Public Certificate Verification Staging:** Public certificate verification is reclassified as a Future Enhancement (Section 11.4); automated certificate generation and the student's "My Certificates" digital repository remain Core MVP.
  7. **Mandatory Load Testing:** Dedicated concurrency load testing simulating registration rushes on limited capacity is a required milestone before college-wide deployment.
  8. **Separate Login Entry Points:** The platform mandates separate login interfaces for Student, Community Head, and Admin rather than a single shared login screen.
  9. **Dynamic Community Theming:** The homepage navigates dynamically to dedicated community pages, which consume reusable theme tokens rather than hard-coded designs.

---

### ADR-006: Selection of Prisma ORM & Database Foundation (Phase 1)
- **Status:** APPROVED
- **Context:** Following ADR-001 confirming PostgreSQL, the database access layer and relational schema needed concrete establishment. Options under consideration were Prisma ORM, Drizzle ORM, and native `pg` queries. Furthermore, the operational ambiguity regarding attendance check-in authority needed resolution without granting general administrative privileges to check-in operators.
- **Decision:**
  1. **ORM Selection:** Prisma ORM is confirmed and implemented as the database abstraction and migration layer for Node.js/Express with PostgreSQL.
  2. **Core Schema Entities:** Formally implemented 11 relational models in `schema.prisma`: `users`, `communities`, `community_heads`, `events`, `event_registrations`, `attendance`, `feedback`, `certificates`, `notifications`, `community_followers`, and `audit_logs`.
  3. **Attendance Authority (`ATTENDANCE_COORDINATOR`):** Resolved the operational ambiguity by establishing an `ATTENDANCE_COORDINATOR` role in the schema. This role allows designated venue volunteers/coordinators to mark attendance at event check-in points under administrative oversight, without possessing event editing, publishing, or deletion rights. *(Note: This is an implementation decision based on the team's finalized design, not an original role from the initial document).*
  4. **Non-Destructive History Preservation:** Applied `onDelete: Restrict` on critical relations (`events`, `registrations`, `attendance`, `feedback`, `certificates`) to ensure that soft deactivation (`is_active`, `status = CANCELLED`, `status = REVOKED`) preserves academic and participation history.
- **Consequence:** Provides type-safe database queries, repeatable automated migrations, explicit relation naming, and guarantees that destructive foreign-key cascades cannot accidentally erase student participation history.

---

### ADR-007: Authentication & Server-Side Role-Based Access Control (RBAC)
- **Status:** Accepted & Implemented (Phase 2 Review MVP)
- **Date:** 2026-09-27
- **Context:** Evaluated custom JWT + bcrypt authentication against third-party managed authentication providers (Supabase Auth, Firebase, Clerk, Auth0). The platform required a self-contained, review-ready authentication foundation enforcing server-side RBAC across four roles (`ADMIN`, `COMMUNITY_HEAD`, `STUDENT`, `ATTENDANCE_COORDINATOR`), account deactivation enforcement, and credential security.
- **Decision:**
  1. **JWT + bcrypt Architecture:** Confirmed custom JWT access tokens (`jsonwebtoken`) and bcrypt password hashing (`bcryptjs`, 10 salt rounds). Third-party managed auth providers were explicitly ruled out to maintain infrastructure portability and avoid external cloud dependencies that may conflict with college server hosting policies.
  2. **Minimal Token Claims & Server-Side RBAC:** Access tokens are signed containing only minimal identity claims (`userId`, `role`). Authorization is strictly enforced server-side against fresh database state via `authenticate` and `requireRole(...)` middleware, verifying account active status (`is_active: true`) on protected access.
  3. **Controlled Initial Accounts:** Prohibited public registration endpoints that allow client-selected roles to prevent privilege escalation vulnerabilities. Created a controlled development seed mechanism (`prisma/seed.js`) generating isolated dummy test accounts for Review MVP verification.
- **Consequence:** Eliminates external vendor lock-in and ongoing third-party auth costs, guarantees full server-side control over user lifecycle and session state, and ensures complete deployment portability.

---

### ADR-008: Event Approval State Machine and Community Scoping
- **Status:** Accepted & Implemented (Phase 3 Review MVP)
- **Date:** 2026-09-27
- **Context:** Implementing the core event management lifecycle required enforcing rigorous boundaries between organizer draft creation, administrative publication approval, and student visibility, as well as strict community-level scoping for Community Heads.
- **Decision:**
  1. **Event State Machine:** Events adhere to a strict linear workflow: `DRAFT` (initial creation by authorized Community Head) -> `PENDING_APPROVAL` (submitted by Community Head for review) -> `PUBLISHED` (approved exclusively by Admin). Invalid state transitions (e.g. attempting to submit an already published event, or Community Head approving an event) are rejected by backend validation (`INVALID_STATUS_TRANSITION`).
  2. **Community Head Resource Scoping:** Community Heads are strictly mapped to their assigned society via the `community_heads` relation. Backend middleware and services enforce that Community Heads can only view, create, and submit events for their own assigned community. Attempts to target other communities are rejected with HTTP 403 `FORBIDDEN`.
  3. **Strict Student Visibility Barrier:** Student event discovery endpoints (`GET /api/v1/events/published`) strictly query events with `status === 'PUBLISHED'`. Draft and pending events are inaccessible to students.
- **Consequence:** Guarantees absolute event governance and data isolation across collegiate societies, preventing premature event leaks and unauthorized cross-society operations.

---

### ADR-009: Concurrency-Safe Student Event Registration & Overlap Prevention
- **Status:** Accepted & Implemented (Phase 4A)
- **Date:** 2026-09-28
- **Context:** Student event registration requires mathematical guarantees against seat quota overages during sudden registration spikes, prevention of duplicate registrations, server-side detection of overlapping schedule conflicts across independent societies, and strictly scoped attendee roster visibility.
- **Decision:**
  1. **Atomic Capacity & Concurrency Protection:** Registrations execute within database transactions enforcing seat limits. PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) is applied to the target event row, paired with process-level event mutexing, ensuring serialized capacity evaluation and zero overbooking without introducing Redis or external queues.
  2. **Duplicate Registration Prevention:** Enforced via composite unique constraint `UNIQUE (event_id, user_id)` on `event_registrations`. Re-registration following prior cancellation updates the existing record back to `REGISTERED` within the atomic transaction if capacity allows.
  3. **Time-Conflict Validation:** Server-side schedule overlap check (`existing.startTime < new.endTime AND existing.endTime > new.startTime`) evaluates all active `REGISTERED` events for the student. Conflicting signups are rejected with HTTP 409 `EVENT_TIME_CONFLICT`. Cancelled registrations are explicitly excluded from conflict checks.
  4. **Strict Student Identity & Scoping:** Identity is derived exclusively from validated JWT claims (`req.user.id`). Students cannot register on behalf of other users, view another student's registrations, or cancel registrations after an event has begun.
  5. **Attendee Roster RBAC:** Community Heads are restricted to viewing rosters (`GET /api/v1/events/:id/roster`) for events belonging exclusively to their assigned community. System Admins maintain platform-wide roster oversight.
- **Consequence:** Completely prevents overbooking and double-booking bugs, guarantees ACID integrity in pure PostgreSQL + Prisma, and satisfies all collegiate event governance policies.

---

### ADR-010: Manual Attendance Verification and Role Scoping
- **Status:** Accepted & Implemented (Phase 4B)
- **Date:** 2026-10-01
- **Context:** Attendance marking and verification requires strict authorization, validation of active student registration, idempotency, and role-based visibility control without premature QR, certificate, or external service dependencies.
- **Decision:**
  1. **Manual Roster Check-In Workflow:** Implemented manual check-in verification allowing authorized event operators (`ADMIN`, assigned `COMMUNITY_HEAD`, and `ATTENDANCE_COORDINATOR`) to mark registered students `PRESENT` via `POST /api/v1/events/:eventId/attendance/verify`.
  2. **Strict Registration Validation:** Attendance can only be recorded for students with an active `REGISTERED` status for that event. Non-registered students and students with cancelled registrations are rejected (`STUDENT_NOT_REGISTERED` / `REGISTRATION_CANCELLED`).
  3. **Event Lifecycle Preconditions:** Attendance verification is strictly permitted on published or completed event records; draft, pending approval, and cancelled events reject attendance marking.
  4. **Idempotency & Unique Constraint Safety:** Leverages the existing Prisma schema composite constraint `@@unique([eventId, userId])`. Repeated check-in attempts for an already marked student safely return HTTP 200 with `isAlreadyMarked: true` without creating duplicate records.
  5. **Strict RBAC & Scoped Visibility:** `ADMIN` maintains platform-wide check-in and audit visibility. `COMMUNITY_HEAD` is strictly scoped to events belonging to their assigned community. `ATTENDANCE_COORDINATOR` holds designated check-in and roster review permissions without general event management capabilities. `STUDENT` users are strictly restricted to querying their personal attendance status (`GET /api/v1/events/:eventId/attendance/my-status`).
  6. **Zero Database Migrations:** Reuses the existing Prisma `Attendance` model and initial migration (`20260927000000_init`) with zero schema adjustments.
- **Consequence:** Guarantees tamper-resistant, audit-trailed attendance records with clear `markedBy` attribution while preserving complete system simplicity and zero external service overhead.

---

### ADR-011: Automated Digital Certificate Generation and Student Repository
- **Status:** Accepted & Implemented (Phase 4C)
- **Date:** 2026-10-02
- **Context:** Issuing official digital credentials for event participation requires strict verification of attendee attendance, tamper-resistant PDF generation, persistent student repository storage, idempotency, and server-side RBAC without premature cloud storage, template editors, or external service dependencies.
- **Decision:**
  1. **Strict Attendance & Registration Eligibility:** Certificate issuance strictly requires that the student holds an active event registration (`REGISTERED`) and a verified `PRESENT` attendance record. Cancelled registrations, absent attendees, non-registered students, and events where certificates are disabled (`isCertificateEnabled = false`) are disqualified.
  2. **Event State Preconditions:** Certificate generation is permitted exclusively for published or completed events; draft, pending approval, and cancelled events reject certificate issuance.
  3. **Idempotent Issuance:** Enforces database uniqueness on `@@unique([eventId, userId])` and unique `certificate_number`. Repeat generation runs safely return existing credentials without duplicate database records or orphaned PDF files.
  4. **PDF Generation Engine:** Implemented server-side PDF generation using lightweight `pdfkit`, producing professional A4 landscape certificates containing student name, event title, issuing society, event date, issue date, unique credential token, and authorized signatures.
  5. **Local Secure Storage & Access Control:** Generated PDFs are stored in the server `uploads/certificates` directory (Git-ignored). Retrieval via `GET /api/v1/certificates/:certificateId/download` verifies ownership and role (students strictly restricted to their own certificates; Community Heads scoped to their society; Admins platform-wide).
  6. **Zero Database Migrations:** Reuses the existing Prisma `Certificate` model and initial migration (`20260927000000_init`) with zero schema adjustments.
- **Consequence:** Provides verifiable, durable participation credentials in a student "My Certificates" digital repository with complete data integrity and zero external service overhead.

---

### ADR-012: Multi-Attribute Post-Event Feedback and Scoped Aggregations
- **Status:** Accepted & Implemented (Phase 4D)
- **Date:** 2026-10-02
- **Context:** Event evaluation requires capturing nuanced attendee sentiment across distinct dimensions (overall satisfaction, organization, venue, content quality, management) and qualitative feedback, while ensuring server-side validation, duplicate prevention, and strict role scoping.
- **Decision:**
  1. **Strict Attendance & Lifecycle Eligibility:** A student may submit feedback only when:
     - The student holds an active registration (`status === 'REGISTERED'`).
     - The student has a verified attendance record marked `PRESENT`.
     - The event is in a concluded lifecycle state (`status === 'COMPLETED'` or `new Date() >= new Date(event.endTime)`).
     - The student has not previously submitted feedback for that event.
     Unregistered students, cancelled registrations, absent attendees, unverified students, draft/pending/cancelled events, and future/ongoing events are strictly rejected server-side.
  2. **Multi-Attribute Rating Scale:** Feedback captures integer ratings from 1 to 5 for `overallRating` (required), `organizationRating`, `venueRating`, `contentQualityRating`, `managementRating`, and optional qualitative `comments` (maximum 2,000 characters). All inputs are validated server-side.
  3. **Duplicate Submission Prevention:** Enforces database uniqueness on `@@unique([eventId, userId])`. Concurrent or repeat submissions return a 409 `DUPLICATE_FEEDBACK` conflict response without corrupting data.
  4. **Strict RBAC & Privacy Scoping:**
     - **Student:** Can submit feedback for eligible events and view only their own feedback via `/feedback/my-feedback` and `/events/:id/feedback/my`. Students cannot access other students' feedback or event summary aggregates.
     - **Community Head:** Can view aggregate statistics (`responseCount`, average dimension scores, qualitative attendee comments) only for events belonging to their assigned community.
     - **Admin:** Platform-wide access to event feedback aggregate summaries.
     - **Attendance Coordinator:** Denied access to feedback submission and management endpoints.
  5. **Zero Database Migrations:** Reuses the existing Prisma `Feedback` model and schema definitions from the initial database migration (`20260927000000_init`).
- **Consequence:** Provides transparent, actionable post-event feedback metrics for society organizers and administrators while safeguarding student evaluation integrity and privacy.

---

### ADR-013: Event-Level Coordinator Model and Elimination of Global Attendance Coordinator
- **Status:** Accepted & Implemented (Checkpoint A)
- **Date:** 2026-10-03
- **Context:** The original temporary design introduced a global `ATTENDANCE_COORDINATOR` role. In real college society operations, there is no permanent college-wide Attendance Coordinator. Rather, societies organize specific events and appoint student volunteers to coordinate check-in and attendance for that specific event. A coordinator for Coding Hackathon should not have access to a Coding Workshop or an event from another society.
- **Decision:**
  1. **Canonical Platform Roles:** The canonical platform user roles are strictly reduced to three: `ADMIN`, `COMMUNITY_HEAD`, and `STUDENT`. The global `ATTENDANCE_COORDINATOR` role is permanently eliminated from the PostgreSQL enum and application role model.
  2. **Safe PostgreSQL Migration:** Converted existing `ATTENDANCE_COORDINATOR` users (including `coordinator@college.edu`) to `STUDENT` without data loss, followed by safe PostgreSQL enum recreation (`Role_new` -> column cast -> rename).
  3. **EventCoordinatorAssignment Relation:** Introduced `EventCoordinatorAssignment` (`event_coordinators`) linking `(eventId, userId)` with `isActive`, `assignedBy`, and `assignedAt`. Composite unique constraint `@@unique([eventId, userId])` prevents duplicate assignments.
  4. **Strict Student Eligibility:** Only active users with role `STUDENT` can be appointed as event coordinators. Admins and Community Heads cannot be appointed as coordinators.
  5. **Hierarchical Management Authority:**
     - `ADMIN`: Global authority to assign and revoke coordinators for any campus event.
     - `COMMUNITY_HEAD`: Scoped authority to assign and revoke coordinators only for events belonging to their assigned community.
     - `STUDENT`: Cannot create or revoke assignments; can only query their personal assigned events via `GET /api/v1/events/my-coordinated-events`.
  6. **Server-Side Event-Level Attendance Authorization (`assertEventAttendanceAccess`):**
     - `ADMIN`: Global attendance authority.
     - `COMMUNITY_HEAD`: Scoped to events belonging to their assigned community.
     - `STUDENT`: Permitted only if an active `EventCoordinatorAssignment` exists for `user.id + event.id`. Unassigned students receive HTTP 403 `FORBIDDEN`.
     - Cross-event boundary: An assigned coordinator for Event A receives 403 on Event B even within the same society.
  7. **Roster Scoping Symmetry:** `GET /api/v1/events/:eventId/roster` enforces the same event-level access rule as attendance verification.
  8. **Zero Capability Leakage:** Event Coordinators do not gain event editing, event cancellation, certificate generation, or feedback summary capabilities.
- **Consequence:** Perfectly mirrors real-world collegiate society workflows with mathematically guaranteed isolation between events and zero external infrastructural overhead.

---

## ⏳ Architectural & Domain Choices Pending Confirmation

The following technical and operational selections are documented as proposed directions from the source materials, but their exact library/provider or policy selection remains **Pending Confirmation**:

| Domain | Proposed Direction | Options Under Consideration | Status |
| :--- | :--- | :--- | :--- |
| **Attendance Authority Scope** | Operational Policy | Event-level coordinator assignment (`EventCoordinatorAssignment`) for students; global ATTENDANCE_COORDINATOR removed | ✅ Resolved in Checkpoint A (ADR-013) |
| **Database Access Layer** | PostgreSQL Driver / ORM | Prisma ORM with type-safe client and migration tooling | ✅ Resolved in Phase 1 (ADR-006) |
| **Authentication Strategy** | JWT / Managed Auth | Custom Node/Express JWT with bcrypt + server-side RBAC | ✅ Resolved in Phase 2 (ADR-007) |
| **Calendar Integration Approach** | Personal Calendar Export | Direct Google Calendar API (OAuth) vs. Downloadable `.ics` calendar file generation | ⏳ Pending confirmation in Phase 4 |
| **Object File Storage** | Cloud Object Storage | Cloudinary (simple image uploads) vs. AWS S3 (direct binary/PDF storage) | ⏳ Pending confirmation in Phase 4 |
| **Transactional Email Service** | Cloud Email API | Resend vs. SendGrid vs. Amazon SES | ⏳ Pending confirmation in Phase 4 |
| **Certificate PDF Engine** | Server-side PDF generation | PDFKit vs. Puppeteer vs. HTML-to-PDF micro-template | ✅ Resolved in Phase 4 (ADR-011, PDFKit) |
| **Deployment Target** | Institutional / Cloud-Portable Hosting | **Primary:** College-managed server/infrastructure (subject to institutional approval, campus IT/security policies, and server availability). <br>**Alternative:** Approved cloud hosting environment (e.g., Vercel, Render/Railway, managed PostgreSQL) if institutional hosting is unavailable or not permitted. <br>*Design requirement:* Architecture must remain deployment-portable without vendor lock-in. | ⏳ Pending institutional confirmation & IT policy review |
