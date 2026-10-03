# Core Business Rules & Operational Policies

> **Status:** FOUNDATIONAL SPECIFICATION — PRESERVE ACROSS ALL PHASES
> **Notice:** Do NOT implement these rules in Phase 0. These rules represent the immutable domain logic of the Centralized College Society Event Management Platform. Every backend service and frontend workflow must adhere to these policies during future phases.

---

## 📌 Rule 1: Scoped Community Authorization & Deletion Governance
- **Statement:** Only authorized Community Heads (or system Admins) can manage events and appoint event coordinators belonging to their assigned society. Unrestricted permanent deletion is strictly reserved for the Admin.
- **Details:**
  - A Community Head assigned to Society A cannot view draft events, edit details, access rosters, appoint coordinators, or trigger certificates for Society B.
  - Revoking a Community Head's assignment immediately terminates their administrative privileges for that community.
  - **Event Coordinator Governance:** Event coordinators are normal `STUDENT` accounts who hold an active assignment for specific events. Community Heads can only assign/revoke coordinators for events in their own society; Admins can assign/revoke coordinators globally. Only active users with role `STUDENT` can be appointed.
  - **Deletion Authority Distinction:** `ADMIN` possesses unrestricted permanent deletion authority. `COMMUNITY_HEAD` does **not** have unrestricted permanent deletion authority and cannot delete events or critical participation records. Instead, Community Heads must use the cancellation/withdrawal workflow (`PATCH /events/:id/cancel`).
- **Enforcement:**
  - Verified on the backend inside resource authorization middleware querying `community_heads` and checking user role.

---

## 📌 Rule 2: Event Governance & Approval Workflow
- **Statement:** Events adhere to a strict state machine lifecycle before appearing on the public student portal.
- **Lifecycle States:**
  1. `DRAFT`: Under preparation by Community Head; visible only to the community's organizers.
  2. `PENDING_APPROVAL`: Submitted by Community Head for administrative review.
  3. `PUBLISHED`: Approved by Admin (or created directly by Admin); visible to all students for discovery and registration.
  4. `COMPLETED`: Event conclusion timestamp passed; registration closed; attendance finalized; feedback open.
  5. `CANCELLED`: Withdrawn by organizer (cancellation workflow) or rejected by admin; registrations invalidated; notifications dispatched to registrants.
- **Visibility Constraint:** An event created by a Community Head is strictly invisible to students while pending review, approval, or publishing. Students cannot register for events in `DRAFT`, `PENDING_APPROVAL`, or `CANCELLED` status.
- **Published Event Editing & Lifecycle Transitions:**
  - A Community Head may edit an existing `PUBLISHED` event belonging strictly to their own assigned community.
  - A successful published-event edit atomically updates event fields and transitions status from `PUBLISHED` to `PENDING_APPROVAL`.
  - The event requires Admin re-approval (`POST /api/v1/events/:id/approve` -> `PUBLISHED` or rejection back to `DRAFT`) before becoming `PUBLISHED` again.
  - While in `PENDING_APPROVAL`, the event is excluded from published discovery and blocks new registrations (`EVENT_NOT_AVAILABLE`). Existing confirmed registrations remain active and visible in students' personal rosters.
  - Events in `PENDING_APPROVAL`, `COMPLETED`, or `CANCELLED` cannot be edited by Community Heads (`INVALID_STATUS_TRANSITION`).
- **Capacity Safety Guard:**
  - When updating event capacity, `newCapacity` cannot be reduced below the count of active confirmed student registrations (`status === 'REGISTERED'`).
  - If `newCapacity < activeRegisteredCount`, the update is rejected with HTTP 400 and error code `CAPACITY_TOO_LOW`.
  - Existing registrations, coordinator assignments, attendance, feedback, and certificates are preserved intact.

---

## 📌 Rule 3: Prevention of Duplicate Registrations
- **Statement:** A student is strictly prohibited from registering more than once for the same event.
- **Details:**
  - Re-submitting a registration request must return HTTP `409 Conflict` with code `ALREADY_REGISTERED`.
  - If a student previously cancelled a registration, re-registration is permitted only if seats remain available.
- **Enforcement:**
  - Database composite unique constraint: `UNIQUE (event_id, user_id)` on `event_registrations`.
  - Application-level pre-check within the registration transaction.

---

## 📌 Rule 4: Prevention of Overlapping Time Conflicts
- **Statement:** A student cannot register for two events with overlapping schedules.
- **Details:**
  - Because different societies schedule events independently, scheduling overlaps can occur (e.g., Coding Hackathon from 10:00 AM–1:00 PM and Photography Workshop from 11:30 AM–1:30 PM).
  - When a student attempts to register for an event, the registration service must inspect all active confirmed registrations for that student.
  - If the target event's `[start_time, end_time]` overlaps with any existing registration, the registration is rejected.
  - The API returns HTTP `409 Conflict` with error code `EVENT_TIME_CONFLICT` and displays a clear message identifying the conflicting event.
- **Enforcement:**
  - Enforced within the registration transaction using an overlapping time-range query (`NOT (new_end <= existing_start OR new_start >= existing_end)`).

---

## 📌 Rule 5: Concurrency-Safe Seat Quotas & Capacity Limits
- **Statement:** Event registrations must never exceed the stated `capacity` of an event.
- **Details:**
  - High-demand college events (e.g., guest lectures by industry leaders, limited-seat workshops) experience intense registration rushes.
  - Naive read-then-write logic causes race conditions where multiple students register concurrently for the last remaining seat, causing overbooking.
- **Enforcement:**
  - Registrations must execute within a database transaction using row-level locking:
    ```sql
    BEGIN;
    SELECT capacity, registered_count FROM events WHERE id = $1 FOR UPDATE;
    -- Verify: IF registered_count < capacity THEN insert registration and increment registered_count
    COMMIT;
    ```
  - Database table constraint: `CHECK (registered_count <= capacity)` provides a secondary mathematical safety net.

---

## 📌 Rule 6: Registration Deadlines & Cancellations
- **Statement:** Registrations and cancellations are bounded by timestamps.
- **Details:**
  - Students cannot register after `events.registration_deadline` has passed.
  - Cancellations after the event start time are forbidden.
  - When a student cancels an active registration before the deadline, `registered_count` is decremented within a database transaction, releasing the seat.

---

## 📌 Rule 7: Community Interest ("Notify Me") & Follower Alerts
- **Statement:** Students can express interest in a community by following it ("Notify Me") without registering for a specific event.
- **Details:**
  - A student selecting "Notify Me" becomes an interested follower of that society (`community_followers`).
  - When that society publishes a new event (after Admin approval and publishing), all subscribed followers receive an automated email/in-app notification.
  - "Notify Me" is distinct from registration: it conveys general community interest and does not reserve a seat.

---

## 📌 Rule 8: Verified Attendance as a Prerequisite & Implementation Staging
- **Statement:** Attendance can only be recorded for students who possess an active, confirmed registration for the event.
- **Attendance Authority & Scoping:**
  - `ADMIN`: Global attendance authority across all campus events.
  - `COMMUNITY_HEAD`: Attendance authority for events belonging strictly to their assigned community.
  - `EVENT_COORDINATOR`: Attendance authority **only** for events where they hold an active `EventCoordinatorAssignment`. An assignment for Event A confers zero access to Event B, even if Event B is in the same community.
  - Ordinary `STUDENT` without an assignment receives HTTP 403 `FORBIDDEN` on attendance management endpoints.
- **Implementation Staging:**
  - **Core / MVP Requirement:** Manual attendance marking by authorized operators (`MANUAL_CHECKIN`).
  - **Advanced / Optional Enhancement:** QR-code-based self check-in (`QR_SCAN`). QR scanning is explicitly an optional future enhancement and must not block core system launch.
- **Integrity Details:**
  - Walk-in participants must first be registered before attendance can be marked.
  - Each student can be checked in exactly once per event (`UNIQUE (event_id, user_id)` on `attendances`).
  - Recorded attendance is an immutable prerequisite for certificate eligibility.
  - The audit field `marked_by` tracks the user ID of the Admin, Community Head, or Event Coordinator who recorded check-in.

---

## 📌 Rule 9: Multi-Attribute Post-Event Feedback Eligibility
- **Statement:** Event feedback can only be submitted by verified participants after the event has concluded.
- **Details:**
  - Students who registered but did not attend cannot submit feedback.
  - Feedback forms open only when `events.status == 'COMPLETED'` or `NOW() >= events.end_time`.
  - Each attendee is limited to exactly one feedback submission per event (`UNIQUE (event_id, user_id)` on `feedbacks`).
  - Feedback captures ratings (1–5) across multiple criteria: **Overall Satisfaction**, **Organization**, **Venue**, **Content Quality**, and **Management**, plus optional free-text suggestions.

---

## 📌 Rule 10: Automated Certificate Issuance & Repository Staging
- **Statement:** Digital certificates are generated only when eligibility criteria are strictly satisfied and are permanently accessible to the student.
- **Eligibility Criteria:**
  1. The student has an active `REGISTERED` registration for the event.
  2. The student has a verified `PRESENT` record in `attendances`.
  3. The event must have `is_certificate_enabled = TRUE`.
  4. The event has concluded: `events.status == 'COMPLETED'` or `NOW() >= events.end_time`.
  5. The event is not cancelled (`events.status != 'CANCELLED'`).
  6. No certificate already exists for that student/event (`UNIQUE (event_id, user_id)`).
- **Core vs. Enhancement Staging:**
  - **Core Functionality:** Automated certificate generation containing college name, student name, event title, society name, date, unique ID, and authorized signature/seal, stored permanently in the student's "My Certificates" digital repository.
  - **Future Enhancement (Section 11.4):** A public certificate verification portal (allowing unauthenticated public lookup via `certificate_uuid`) is classified as a future enhancement rather than an MVP launch blocker.

---

## 📌 Rule 11: Mandatory Pre-Production Load Testing
- **Statement:** Dedicated performance and load testing is a mandatory milestone before any full college-wide production rollout.
- **Details:**
  - The platform is designed for an eventual student body of 1,000+ users.
  - The team must execute load tests specifically simulating simultaneous registration rushes on limited-seat events.
  - Testing must conclusively prove that under high concurrency, zero seat quota overages occur, database locks release promptly, and no double registrations slip through.
  - College-wide deployment without prior load testing is strictly prohibited (Source Section 8.2 & 12).

---

## 📌 Rule 12: Server-Side Authorization Invariance
- **Statement:** Authorization must always be evaluated and enforced on the server.
- **Details:**
  - No client-side parameter, header, or cookie can be trusted without server-side validation.
  - Identity must be drawn exclusively from the validated JWT claims, never from client-provided query or body parameters.

---

## 📌 Rule 13: In-App Event-Change Notifications (Checkpoint B-2b)
- **Statement:** In-app notifications of type `EVENT_CHANGE` are generated strictly when an Administrator approves an edited, previously published event.
- **Trigger Lifecycle:**
  `PUBLISHED` → Community Head edits → `PENDING_APPROVAL` → Admin APPROVES → `PUBLISHED`
- **Recipient Eligibility:**
  An in-app notification is created for a student if and only if ALL conditions are met:
  1. The student holds a registration record belonging to the approved event.
  2. The registration status is active (`status === 'REGISTERED'`).
  3. The student's account is active (`user.is_active === true`).
  4. The registration existed prior to the administrator's re-approval.
- **Exclusion Rules (No Notifications Created):**
  - First-time event approval/publication (`DRAFT` → `PENDING_APPROVAL` → `PUBLISHED`): emits 0 notifications because new events have no prior registrations.
  - Draft events or events entering `PENDING_APPROVAL` from `PUBLISHED`.
  - Administrator rejection or return to draft (`PENDING_APPROVAL` → `DRAFT`).
  - Students who cancelled their registration (`status === 'CANCELLED'`).
  - Inactive or suspended student accounts.
  - Students registering after the re-approval has already completed.
  - Non-registered organizers, Community Heads, and Administrators.
  - Event Coordinators who are not registered attendees.
- **Delivery & Persistence:**
  - Notifications are generated atomically within the Administrator's event approval database transaction.
  - Notification fields: `type = 'EVENT_CHANGE'`, dynamic event title, concise explanatory message, `is_read = FALSE`.
  - Duplicate Protection: Repeated or duplicate approval attempts are blocked by state-transition validation; identical reapproval calls do not duplicate notifications. Legitimate subsequent revisions and reapprovals emit fresh notifications.
  - Scoping & Privacy: Students can access and mutate only their own notification records (`GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id/read`, `PATCH /api/v1/notifications/read-all`). Cross-user access is strictly forbidden (HTTP 403).
