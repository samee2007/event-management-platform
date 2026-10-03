# REST API Contract Specifications (Initial Draft)

> **Status:** PLANNED — NOT YET IMPLEMENTED
> **Base URL:** `/api/v1`
> **Format:** JSON (`Content-Type: application/json`)
> **Notice:** This document defines the planned RESTful API routes, request payloads, response structures, and authorization requirements for future development phases. Do NOT implement these endpoints in Phase 0.

---

## 🌐 Standard Response Conventions

### Success Response Envelope
```json
{
  "success": true,
  "data": {},
  "message": "Operation completed successfully"
}
```

### Error Response Envelope
```json
{
  "success": false,
  "error": {
    "code": "EVENT_TIME_CONFLICT",
    "message": "You are already registered for an event at an overlapping time",
    "details": [
      {
        "conflictingEventId": "evt_123",
        "conflictingEventTitle": "Web Development Bootcamp",
        "startTime": "2026-10-15T10:00:00Z",
        "endTime": "2026-10-15T12:00:00Z"
      }
    ]
  }
}
```

### Standard Business Error Codes (Planned)
- `EVENT_TIME_CONFLICT`: Student is already registered for another event with overlapping start/end time.
- `CAPACITY_REACHED`: Event has reached maximum participant limit.
- `ALREADY_REGISTERED`: Student is already registered for this event.
- `REGISTRATION_CLOSED`: Event registration deadline has passed or event is not published.
- `UNAUTHORIZED_COMMUNITY_ACCESS`: Community Head attempting to manage a community they are not assigned to.
- `DELETION_NOT_PERMITTED`: Non-admin role attempting permanent record deletion.

### HTTP Status Code Conventions
- `200 OK`: Successful GET, PUT, PATCH.
- `201 Created`: Successful POST creation.
- `400 Bad Request`: Validation failure or malformed payload.
- `401 Unauthorized`: Missing or invalid authentication token.
- `403 Forbidden`: Authenticated user lacks permission (RBAC failure).
- `404 Not Found`: Requested resource does not exist.
- `409 Conflict`: Business rule violation (e.g., time conflict, duplicate registration, capacity reached).
- `500 Internal Server Error`: Unhandled server exception.

---

## 📋 API Modules & Planned Endpoints

### 1. Authentication (`/api/v1/auth`)
*Scope: User registration, role-specific session entry, and token verification.*
*Architectural Requirement: The platform requires separate login entry points/interfaces for Student, Community Head, and Admin rather than a single shared login screen.*

| Method | Endpoint | Access Role | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/student/register` | Public | Register a new student account (roll number, email, department). |
| `POST` | `/api/v1/auth/student/login` | Public | Student login entry point; issues JWT token scoped to `STUDENT`. |
| `POST` | `/api/v1/auth/community/login`| Public | Community Head login entry point; issues JWT token scoped to `COMMUNITY_HEAD`. |
| `POST` | `/api/v1/auth/admin/login` | Public | Admin login entry point; issues JWT token scoped to `ADMIN`. |
| `POST` | `/api/v1/auth/logout` | Authenticated | Invalidate or clear current session. |
| `GET` | `/api/v1/auth/me` | Authenticated | Retrieve current authenticated user's profile and active role. |

---

### 2. Users & Profiles (`/api/v1/users`)
*Scope: Profile viewing, academic profile management, and admin oversight.*

| Method | Endpoint | Access Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/users/profile` | Authenticated | Get detailed profile of the current user. |
| `PATCH` | `/api/v1/users/profile` | Authenticated | Update user profile details (e.g., phone, department). |
| `GET` | `/api/v1/users` | `ADMIN` | List all users with pagination and filtering by role/status. |
| `PATCH` | `/api/v1/users/:id/status` | `ADMIN` | Activate or suspend a user account. |

---

### 3. Communities & Societies (`/api/v1/communities`)
*Scope: Club profiles, community directories, coordinator management, and student "Notify Me" following.*

| Method | Endpoint | Access Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/communities` | Public | List all active collegiate societies (dynamic list for homepage). |
| `GET` | `/api/v1/communities/:slug` | Public | Retrieve detailed profile, theme config, heads, and events of a community. |
| `POST` | `/api/v1/communities` | `ADMIN` | Create a new community entity. |
| `PATCH` | `/api/v1/communities/:id` | `COMMUNITY_HEAD`, `ADMIN` | Update community description, logo, theme, and links. |
| `POST` | `/api/v1/communities/:id/heads` | `ADMIN` | Assign a user as a Community Head to the specified community. |
| `DELETE` | `/api/v1/communities/:id/heads/:userId` | `ADMIN` | Remove a Community Head assignment. |
| `POST` | `/api/v1/communities/:id/follow` | `STUDENT` | Follow community ("Notify Me") to receive email alerts on new event publications. |
| `DELETE` | `/api/v1/communities/:id/follow` | `STUDENT` | Unfollow community to stop receiving new event notifications. |
| `GET` | `/api/v1/communities/:id/follow-status` | `STUDENT` | Check whether current student follows this community. |

---

### 4. Events (`/api/v1/events`)
*Scope: Event creation, scheduling, approval workflows, cancellation, and public discovery.*

| Method | Endpoint | Access Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/events` | Public | List published events (filters: category, society, date, status). |
| `GET` | `/api/v1/events/:id` | Public | Retrieve full details of an event including seat availability and rules. |
| `POST` | `/api/v1/events` | `COMMUNITY_HEAD`, `ADMIN` | Create a new event draft for a community (submits for Admin approval). |
| `PATCH` | `/api/v1/events/:id` | `COMMUNITY_HEAD`, `ADMIN` | Update event details. Community Heads can edit `DRAFT` or `PUBLISHED` events in their assigned community. Editing a `PUBLISHED` event atomically transitions status to `PENDING_APPROVAL`. Enforces capacity guard (cannot reduce below active registrations count; rejects with `CAPACITY_TOO_LOW`). |
| `PATCH` | `/api/v1/events/:id/status` | `ADMIN` | Approve, reject, or mark an event as published. |
| `PATCH` | `/api/v1/events/:id/cancel` | `COMMUNITY_HEAD`, `ADMIN` | Cancel or withdraw an event (notifies registrants; available to Heads & Admin). |
| `DELETE` | `/api/v1/events/:id` | `ADMIN` | **Admin only:** Permanently delete an event (unrestricted delete authority is restricted exclusively to Admin). |
| `GET` | `/api/v1/events/:id/export.ics` | Public | Download `.ics` iCalendar file for the event ("Add to Calendar"). |
| `POST` | `/api/v1/events/:eventId/coordinators` | `COMMUNITY_HEAD`, `ADMIN` | Assign an active `STUDENT` user as coordinator for this event. Scoped to assigned community for Heads. |
| `GET` | `/api/v1/events/:eventId/coordinators` | `COMMUNITY_HEAD`, `ADMIN` | Retrieve list of coordinators assigned to this event. Scoped to assigned community for Heads. |
| `DELETE` | `/api/v1/events/:eventId/coordinators/:userId` | `COMMUNITY_HEAD`, `ADMIN` | Soft-deactivate coordinator assignment (`isActive = false`). Scoped to assigned community for Heads. |
| `GET` | `/api/v1/events/my-coordinated-events` | `STUDENT` | Retrieve events where authenticated student holds an active coordinator assignment. |

---

### 5. Registrations (`/api/v1/registrations`)
*Scope: Student event registration, capacity validation, time-conflict checks, and attendee rosters.*

| Method | Endpoint | Access Role | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/events/:eventId/register` | `STUDENT` | Register for an event. **Validates:** (1) seat capacity with row-lock, (2) duplicate registration, and (3) time conflict against active registered events (`EVENT_TIME_CONFLICT`). |
| `POST` | `/api/v1/events/:eventId/cancel` | `STUDENT` | Cancel an active registration to release a seat. |
| `GET` | `/api/v1/registrations/my-registrations` | `STUDENT` | Get list of events current student has registered for ("My Events"). |
| `GET` | `/api/v1/events/:eventId/roster` | `ADMIN`, `COMMUNITY_HEAD` *(scoped)*, `STUDENT` *(active coordinator for this event)* | View list of registered attendees for an event (enforces event-level coordinator access). |

---

### 6. Attendance (`/api/v1/attendance`)
*Scope: Check-in verification and attendance tracking.*
*Staging: Manual roster check-in is the Core / MVP requirement. QR code scanning is an optional Advanced feature.*
*Authorization: Enforces server-side `assertEventAttendanceAccess` — Admin (global), Community Head (own community), or active Event Coordinator (assigned to that specific event).*

| Method | Endpoint | Access Role | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/events/:eventId/attendance/verify` | `ADMIN`, `COMMUNITY_HEAD` *(scoped)*, `STUDENT` *(active coordinator for this event)* | Mark a student present (manual roster check-in by student ID). Idempotent. |
| `GET` | `/api/v1/events/:eventId/attendance` | `ADMIN`, `COMMUNITY_HEAD` *(scoped)*, `STUDENT` *(active coordinator for this event)* | Retrieve attendance log/roster for an event. |
| `GET` | `/api/v1/events/:eventId/attendance/my-status` | `STUDENT` | Check personal attendance verification status for an event. |

---

### 7. Feedback (`/api/v1/feedback`)
*Scope: Post-event reviews and ratings by verified attendees across multiple dimensions.*
*Eligibility Rules: Authenticated STUDENT with active registration (`REGISTERED`), verified attendance (`PRESENT`), concluded event lifecycle (`COMPLETED` or past `endTime`), and non-duplicate submission (`UNIQUE(eventId, userId)`).*

| Method | Endpoint | Access Role | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/events/:eventId/feedback` | `STUDENT` | Submit multi-attribute feedback: `overallRating` (required 1-5), `organizationRating` (1-5), `venueRating` (1-5), `contentQualityRating` (1-5), `managementRating` (1-5), and optional `comments` (<=2000 chars). |
| `GET` | `/api/v1/feedback/my-feedback` | `STUDENT` | Retrieve personal event feedback history for authenticated student. |
| `GET` | `/api/v1/events/:eventId/feedback/my` | `STUDENT` | Retrieve authenticated student's personal feedback evaluation for a specific event. |
| `GET` | `/api/v1/events/:eventId/feedback/summary` | `COMMUNITY_HEAD`, `ADMIN` | View aggregate statistics (`responseCount`, `averageOverallRating`, `averageOrganizationRating`, `averageVenueRating`, `averageContentQualityRating`, `averageManagementRating`) and qualitative attendee comments. Scoped to assigned community for Community Heads. |
| `GET` | `/api/v1/events/:eventId/feedback` | `COMMUNITY_HEAD`, `ADMIN` | Alias to `/summary` for contract compliance. |

---

### 8. Certificates (`/api/v1/certificates`)
*Scope: Certificate issuance, student retrieval, and public verification.*
*Staging: Certificate generation and student "My Certificates" repository are Core. Public verification is a Future Enhancement.*
*Eligibility Rules: Authenticated COMMUNITY_HEAD (own community) or ADMIN, active registration (`REGISTERED`), verified attendance (`PRESENT`), certificate enabled (`isCertificateEnabled = true`), concluded event lifecycle (`COMPLETED` or `NOW() >= events.end_time`), and idempotent duplicate prevention (`UNIQUE(eventId, userId)`).*

| Method | Endpoint | Access Role | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/events/:eventId/certificates/generate` | `COMMUNITY_HEAD`, `ADMIN` | **Core:** Trigger automated certificate generation for eligible verified attendees once event has concluded (`COMPLETED` or `NOW() >= end_time`). Idempotent. |
| `GET` | `/api/v1/certificates/my-certificates` | `STUDENT` | **Core:** List all certificates awarded to the logged-in student ("My Certificates"). |
| `GET` | `/api/v1/certificates/:certificateId/download` | Authenticated (Owner `STUDENT`, `COMMUNITY_HEAD`, `ADMIN`) | **Core:** Download/stream generated PDF certificate. Enforces strict ownership/RBAC. |
| `GET` | `/api/v1/certificates/:uuid/verify` | Public | **Future Enhancement (Section 11.4):** Publicly verify authenticity of a certificate using its unique token. |

---

### 9. Notifications (`/api/v1/notifications`)
*Scope: In-app notifications, event-change alerts, and read state tracking.*
*Status: IMPLEMENTED (Checkpoint B-2b)*

| Method | Endpoint | Access Role | Description / Notes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/notifications` | Authenticated | Retrieve in-app notifications for authenticated user, sorted by `createdAt` descending. |
| `PATCH` | `/api/v1/notifications/:id/read` | Authenticated | Mark a single notification as read (`is_read: true`, `read_at: timestamp`). |
| `PATCH` | `/api/v1/notifications/read-all` | Authenticated | Mark all notifications for authenticated user as read. |

#### Request & Response Schemas:

- **GET `/api/v1/notifications` Response (200 OK):**
```json
{
  "success": true,
  "message": "Notifications retrieved successfully",
  "data": [
    {
      "id": "77777777-7777-7777-7777-777777777771",
      "userId": "44444444-4444-4444-4444-444444444441",
      "eventId": "99999999-9999-9999-9999-999999999999",
      "type": "EVENT_CHANGE",
      "title": "Event Update: AI & Innovation Hackathon 2026",
      "message": "AI & Innovation Hackathon 2026 has been updated and approved by the administrator.",
      "isRead": false,
      "createdAt": "2026-10-03T11:00:00.000Z",
      "readAt": null,
      "event": {
        "id": "99999999-9999-9999-9999-999999999999",
        "title": "AI & Innovation Hackathon 2026",
        "status": "PUBLISHED"
      }
    }
  ]
}
```

- **PATCH `/api/v1/notifications/:id/read` Response (200 OK):**
```json
{
  "success": true,
  "message": "Notification marked as read",
  "data": {
    "id": "77777777-7777-7777-7777-777777777771",
    "userId": "44444444-4444-4444-4444-444444444441",
    "isRead": true,
    "readAt": "2026-10-03T11:15:00.000Z"
  }
}
```

- **PATCH `/api/v1/notifications/read-all` Response (200 OK):**
```json
{
  "success": true,
  "message": "All notifications marked as read",
  "data": {
    "updatedCount": 3
  }
}
```

- **Error Codes:**
  - `NOTIFICATION_NOT_FOUND` (404): Notification with specified ID does not exist.
  - `FORBIDDEN` (403): Notification belongs to another user.
  - `MISSING_TOKEN` (401): Missing or malformed Authorization header.

---

## 🔒 Security & Authorization Requirements

1. **Server-Side Verification:** Every route tagged with `COMMUNITY_HEAD` or `ADMIN` must pass through authentication and authorization middleware.
2. **Resource-Level Scoping:** A `COMMUNITY_HEAD` is only authorized to modify events and rosters belonging to their specifically assigned community (e.g., the ACM head cannot edit Robotics Club events).
3. **Deletion Rights:** Only `ADMIN` possesses unrestricted permanent deletion rights. Community Heads are limited to event cancellation workflows (`PATCH /events/:id/cancel`).
4. **Idempotency & Concurrency:** Registration endpoints must use database-level transactional locking (`SELECT ... FOR UPDATE`) to prevent race conditions during sudden spikes in registrations.
