# Role-Based Access Control (RBAC) Specifications

> **Status:** INITIAL DESIGN — PLANNED SPECIFICATION
> **Notice:** Do NOT implement RBAC middleware or access control code in Phase 0. This document sets the security contracts for Phase 3.

---

## 🛡️ Core Security Principles

> ### ⚠️ Fundamental Rule
> **RBAC must be enforced on the server side. Frontend route hiding alone is not security.**
>
> Hiding a button, disabling a menu link, or using client-side routing guards (such as React Router protectors) only enhances user experience—it provides **zero actual security**. Malicious or curious users can inspect network requests, craft arbitrary HTTP calls using tools like Postman/cURL, or manipulate browser memory. Therefore, every incoming backend request must independently authenticate the caller and verify that the user's role and resource-level permissions allow the action.

### 🔑 Separate Login Interfaces & Role Routing
As specified in the project requirements (Section 9), the platform mandates **separate login entry points and distinct, role-appropriate interfaces** for Admin, Community Head, and Student. There is no shared login screen; users authenticate through their role-specific portal and are routed directly to their designated interface.

---

## 👥 Defined Roles & Responsibilities

The platform recognizes three primary user roles:

```
                  +--------------------------------+
                  |             ADMIN              |
                  |  Institutional Governance &    |
                  |     Global Event Approvals     |
                  +--------------------------------+
                                  ▲
                                  │
                  +--------------------------------+
                  |         COMMUNITY_HEAD         |
                  |   Club Lifecycle, Rosters,     |
                  |   Withdrawal & Event Drafting  |
                  +--------------------------------+
                                  ▲
                                  │
                  +--------------------------------+
                  |            STUDENT             |
                  |   Discovery, Registration,     |
                  |   "Notify Me" & Certificates   |
                  +--------------------------------+
```

### 1. `STUDENT`
*The core participant within the college ecosystem.*

- **Login Entry:** Student Login portal.
- **Expected Activities:**
  - Browse and search published campus events across all societies (Upcoming, Ongoing, Completed).
  - View individual event details, speaker profiles, schedules, and remaining seat counts.
  - Register for open events with real-time seat validation, duplicate prevention, and time-conflict prevention.
  - Cancel registrations prior to the cancellation cutoff window to free up seats.
  - Follow communities via "Notify Me" to receive automated email/in-app alerts when new events are published.
  - Access a personal dashboard and "My Events" section tracking registration, attendance, feedback, and certificate statuses.
  - Submit multi-attribute feedback for attended, completed events.
  - View and download verified participation/merit certificates from a permanent "My Certificates" repository.
  - Add events to personal Google Calendar ("Add to Calendar").
- **Restrictions:**
  - Cannot create or edit events.
  - Cannot access attendee rosters of other students.
  - Cannot mark attendance or issue certificates.
  - No administrative deletion rights.

---

### 2. `COMMUNITY_HEAD`
*Designated student lead, core committee member, or faculty coordinator affiliated with a specific society.*

- **Login Entry:** Dedicated Community Head portal.
- **Expected Activities:**
  - Manage the profile, description, links, and banner of their assigned society.
  - Draft new event proposals, set agendas, venues, dates, capacity, and seat limits for their own society.
  - Submit drafted events for administrative review (events remain hidden from students until Admin approves and publishes).
  - Access live attendee rosters and participant contact details for their own community's events.
  - Cancel or withdraw events using the designated cancellation workflow (`PATCH /events/:id/cancel`).
  - Review aggregated student feedback and ratings post-event.
- **Critical Deletion & Scoping Restrictions:**
  - **No Unrestricted Deletion:** Community Heads do **not** have permanent delete authority over events or registrations; deletion is strictly reserved for the Admin.
  - **Scoped Permissions:** A `COMMUNITY_HEAD` has strictly scoped permissions. Being a head for "Coding Society" gives zero permission to view rosters, edit events, or cancel events for "Cultural Society". The backend verifies `community_heads (user_id, community_id)` on every action.
  - **Cannot Approve/Publish:** Community Heads cannot approve or publish their own events; publishing remains an Admin function.

---

### 3. `ADMIN`
*College administration, Dean of Student Affairs, or central institutional coordinator.*

- **Login Entry:** Dedicated Administrative portal.
- **Expected Activities:**
  - Complete governance over all communities, societies, and chapters.
  - Add, edit, and deactivate societies.
  - Create and manage Community Head accounts for each society and assign/revoke access.
  - Review, approve, and publish events submitted by Community Heads (or create/publish events directly).
  - Global oversight of campus activities, calendar collisions, and venue reservations.
  - Manage user accounts (including suspension or role modifications).
  - Manage attendance records across all societies (manual attendance marking as core MVP).
  - Manage certificate generation and eligibility rules.
  - Sole holder of **unrestricted permanent delete authority** across the platform.
  - Access institutional analytics: total student participation, active societies, and student feedback benchmarks.

---

### 4. `EVENT_COORDINATOR` *(Contextual Assignment Model — Checkpoint A)*
> **Architecture Decision (ADR-013):** The platform operates with three canonical user roles: `ADMIN`, `COMMUNITY_HEAD`, and `STUDENT`. There is no permanent college-wide Attendance Coordinator role. Instead, an **Event Coordinator** is an active `STUDENT` who receives a scoped assignment (`EventCoordinatorAssignment`) for one or more specific events.

- **Identity & Entry Point:** A normal `STUDENT` account logging in through the Student portal.
- **Authority Scope:**
  - Strictly event-scoped: an assignment to Event A grants attendance verification authority **only** for Event A.
  - Zero access to other events, even if those events belong to the same community.
  - Can view the attendee roster and check-in attendees for their assigned event(s).
  - Can query their assigned events via `GET /api/v1/events/my-coordinated-events`.
- **Restrictions:**
  - Cannot create, edit, approve, or cancel events.
  - Cannot issue certificates (restricted to `COMMUNITY_HEAD` and `ADMIN`).
  - Cannot access aggregate feedback summaries or management analytics.
  - Cannot manage communities or appoint other coordinators.
  - Loses event access immediately upon assignment deactivation (`isActive = false`).

---

## 📊 Permission Matrix

| Capability / Action | `STUDENT` | `COMMUNITY_HEAD` | `EVENT COORDINATOR` *(Contextual)* | `ADMIN` |
| :--- | :---: | :---: | :---: | :---: |
| Role login entry point | ✅ *(Student)* | ✅ *(Community)* | ✅ *(via Student Login)* | ✅ *(Admin)* |
| Browse & search published events | ✅ | ✅ | ✅ | ✅ |
| Register / cancel own event registration | ✅ | ✅ | ✅ | ✅ |
| Follow community via "Notify Me" | ✅ | ❌ | ✅ *(as Student)* | ❌ |
| View own certificates & attendance ("My Events") | ✅ | ✅ | ✅ *(as Student)* | ✅ |
| Submit multi-attribute event feedback | ✅ | ✅ | ✅ *(as eligible Student)* | ✅ |
| Create event drafts | ❌ | ✅ *(scoped)* | ❌ | ✅ *(global)* |
| Edit community event details | ❌ | ✅ *(scoped)* | ❌ | ✅ *(global)* |
| Cancel / withdraw community event (workflow) | ❌ | ✅ *(scoped)* | ❌ | ✅ *(global)* |
| Permanently delete event or critical record | ❌ | ❌ | ❌ | ✅ *(sole authority)* |
| Manage Event Coordinators (Assign/Revoke) | ❌ | ✅ *(own community)* | ❌ | ✅ *(global)* |
| View event attendee roster | ❌ | ✅ *(scoped)* | ✅ *(assigned event only)* | ✅ *(global)* |
| Mark participant attendance (Manual Core MVP) | ❌ | ✅ *(scoped)* | ✅ *(assigned event only)* | ✅ *(global)* |
| Trigger certificate distribution | ❌ | ✅ *(scoped)* | ❌ | ✅ *(global)* |
| Approve / reject / publish pending events | ❌ | ❌ | ❌ | ✅ |
| Create / deactivate communities | ❌ | ❌ | ❌ | ✅ |
| Assign / remove Community Heads | ❌ | ❌ | ❌ | ✅ |
| System-wide user administration | ❌ | ❌ | ❌ | ✅ |

---

## ⚙️ Planned Middleware Architecture

In Phase 3, server-side access control will be implemented using composable Express middleware:

1. `authenticateToken`: Validates JWT token signature, expiration, and resolves `req.user`.
2. `requireRole(['ADMIN', 'COMMUNITY_HEAD'])`: Checks if `req.user.role` matches the permissible roles.
3. `requireCommunityOwnership`: Extracts `community_id` or `event_id` from route parameters and verifies in PostgreSQL that `req.user.id` is authorized for that entity, or that `req.user.role === 'ADMIN'`.
4. `requireAdminForPermanentDelete`: Restricts hard deletion operations exclusively to `req.user.role === 'ADMIN'`.
