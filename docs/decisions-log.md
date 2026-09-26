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

## ⏳ Architectural & Domain Choices Pending Confirmation

The following technical and operational selections are documented as proposed directions from the source materials, but their exact library/provider or policy selection remains **Pending Confirmation** for Phase 1:

| Domain | Proposed Direction | Options Under Consideration | Status |
| :--- | :--- | :--- | :--- |
| **Attendance Authority Scope** | Operational Policy | Admin-managed attendance with event entry point delegation vs. default Community Head check-in authority for their own community events | ⏳ Pending team & faculty confirmation |
| **Database Access Layer** | PostgreSQL Driver / ORM | Prisma ORM vs. Drizzle ORM vs. raw `pg` queries | ⏳ Pending confirmation in Phase 1 |
| **Authentication Strategy** | JWT / Managed Auth | Custom Node/Express JWT with bcrypt vs. Managed Auth (Supabase Auth / Firebase / Clerk) | ⏳ Pending confirmation in Phase 1 |
| **Calendar Integration Approach** | Personal Calendar Export | Direct Google Calendar API (OAuth) vs. Downloadable `.ics` calendar file generation | ⏳ Pending confirmation in Phase 1 |
| **Object File Storage** | Cloud Object Storage | Cloudinary (simple image uploads) vs. AWS S3 (direct binary/PDF storage) | ⏳ Pending confirmation in Phase 1 |
| **Transactional Email Service** | Cloud Email API | Resend vs. SendGrid vs. Amazon SES | ⏳ Pending confirmation in Phase 1 |
| **Certificate PDF Engine** | Server-side PDF generation | PDFKit vs. Puppeteer vs. HTML-to-PDF micro-template | ⏳ Pending confirmation in Phase 4 |
| **Deployment Target** | Institutional / Cloud-Portable Hosting | **Primary:** College-managed server/infrastructure (subject to institutional approval, campus IT/security policies, and server availability). <br>**Alternative:** Approved cloud hosting environment (e.g., Vercel, Render/Railway, managed PostgreSQL) if institutional hosting is unavailable or not permitted. <br>*Design requirement:* Architecture must remain deployment-portable without vendor lock-in. | ⏳ Pending institutional confirmation & IT policy review |
