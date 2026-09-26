# Centralized College Society Event Management Platform

> A unified digital ecosystem for college communities, student engagement, event lifecycle management, verified attendance, and automated certificate issuance.

---

## 📌 Project Overview

The **Centralized College Society Event Management Platform** is a web-based, mobile-friendly application engineered to streamline how college clubs, departmental associations, and student societies manage and conduct campus activities. It connects students, community leaders, and institutional authorities through a single, reliable hub.

### Problem Statement
In most collegiate environments, event management suffers from fragmented communication:
- **Scattered Information:** Events are promoted haphazardly across messaging groups (WhatsApp/Telegram), personal social media, and physical posters, leading to low visibility and missed opportunities for students.
- **Manual & Clunky Workflows:** Society organizers rely on disconnected Google Forms, spreadsheets, and manual attendance checklists that are vulnerable to duplicate entries, lack capacity controls, and risk data loss.
- **Verification & Certificate Bottlenecks:** Issuing participation and merit certificates requires laborious manual design, data-entry, and distribution, often resulting in typos and delays.
- **Lack of Institutional Oversight:** College administrators have minimal real-time visibility into society activities, budget utilisation, or genuine student engagement metrics.

### Solution
This platform centralizes the entire lifecycle into an auditable, real-time platform:
1. **Discovery & Registration:** Students easily discover, filter, and register for campus activities with seat limits and instant status confirmation.
2. **Event Operations:** Community heads publish events, track registrations with concurrency-safe limits, take digital attendance, and collect targeted feedback.
3. **Automated Credentialing:** Verified attendees automatically receive tamper-proof digital certificates.
4. **Administrative Governance:** College authorities review society submissions, approve major campus events, and observe campus-wide engagement.

---

## 👥 Target Users & Stakeholders

| User Role | Description & Primary Capabilities |
| :--- | :--- |
| **Student** | Browses active events, filters by category/society, registers (with seat validation), saves to calendar (.ics / Google Calendar), checks in via digital attendance, submits event feedback, and downloads earned certificates. |
| **Community / Society** | The institutional entity representing a club, cell, or department (e.g., Coding Club, Robotics Society, Cultural Committee) under which activities are hosted. |
| **Community Head** | The designated student organizer or faculty advisor authorized to draft event listings, track registered participants, oversee seat limits, conduct live attendance, review participant feedback, and trigger certificate generation for eligible participants. |
| **College Admin** | Institutional authority overseeing campus governance; reviews and approves pending event requests, monitors community profiles, manages global categories, and audits campus-wide analytics. |

---

## 🧩 High-Level Modules (Planned Scope)

- **Authentication & User Management:** Secure login/registration with institutional email verification and Role-Based Access Control (RBAC).
- **Society / Community Directory:** Official community profiles, lead member listings, and affiliated event history.
- **Event Lifecycle Management:** Event creation, review/approval workflow, schedule publication, media banners, and capacity controls.
- **Smart Registration Engine:** Real-time seat allocation, duplicate prevention, time-conflict prevention, and waitlist support.
- **Attendance Verification:** Structured manual check-in roster (Core MVP) with optional QR code scanning (Advanced).
- **Feedback & Quality Assurance:** Post-event surveys restricted to verified attendees covering multiple evaluation criteria.
- **Automated Certification Engine:** Dynamic certificate generation for attendees meeting qualification criteria and permanent "My Certificates" digital record.
- **Notification & Calendar Sync:** In-app updates, email reminders, community "Notify Me" follower alerts, and personal calendar sync (.ics / Google Calendar).

---

## 🛠️ Technology Direction

The platform's technology stack has been defined according to the project documentation and Review I presentation. It is designed to be maintainable, robust, and accessible for collegiate infrastructure:

- **Frontend:** [React](https://react.dev/) + [Vite](https://vitejs.dev/) with Progressive Web App (PWA) support for an app-like mobile experience.
- **Backend:** [Node.js](https://nodejs.org/) with [Express.js](https://expressjs.com/) for a clean, modular RESTful API architecture.
- **Database:** [PostgreSQL](https://www.postgresql.org/) for ACID-compliant, relational data integrity (strictly chosen over MongoDB to enforce rigid relational schemas, foreign keys, and transaction-safe seat quotas).
- **Authentication Direction:** JWT-based stateless authentication or managed auth (Pending confirmation in Phase 1).
- **Storage Direction:** Cloud object storage (AWS S3 or Cloudinary) for event banners and certificate PDFs (Pending confirmation in Phase 1).
- **Calendar & Notifications:** Google Calendar API / standard `.ics` generation and transactional email via SMTP (Pending confirmation in Phase 1).
- **Deployment Direction:** Modern web hosting platforms (Vercel for frontend, Render/Railway for backend, managed PostgreSQL).

> **Architectural Constraint:** To keep the codebase accessible and maintainable for student developers, no unwarranted complexity (such as microservices, Kafka, Redis, or Kubernetes) will be introduced unless explicitly dictated by project specifications.

---

## 📂 Repository Structure

```
event-management-platform/
│
├── frontend/             # React + Vite + PWA client application
├── backend/              # Node.js + Express.js REST API service
│
├── docs/                 # Single source of truth for architectural contracts & documentation
│   ├── README.md         # Documentation index and purpose
│   ├── schema.md         # Database relational model & entity definitions
│   ├── api-contract.md   # Planned RESTful endpoints & contracts
│   ├── roles.md          # Role-Based Access Control (RBAC) definitions
│   ├── business-rules.md # Core operational rules & concurrency constraints
│   ├── ui-guidelines.md  # UI/UX design tokens, state handling, & accessibility rules
│   ├── decisions-log.md  # Architectural Decision Records (ADRs)
│   ├── env-vars.md       # Environment configuration reference
│   └── AI_WORKING_RULES.md # Governance rules for AI-assisted development sessions
│
├── .gitignore            # Git exclusion rules for Node, Vite, logs, and OS files
├── .env.example          # Environment variables template (placeholders only)
└── README.md             # Project overview, team guidelines, & status
```

---

## 🚦 Development Status

**Current Phase:** `Phase 0 — Project Foundation`

- [x] Initial repository structure established
- [x] Comprehensive architectural documentation created
- [x] Database entities, business rules, and API contracts defined
- [x] AI working rules and team guidelines formalized
- [ ] Phase 1: Core backend setup & database connectivity (Pending)
- [ ] Phase 2: Core frontend scaffold & design system tokens (Pending)
- [ ] Phase 3: Authentication & RBAC implementation (Pending)
- [ ] Phase 4: Event lifecycle & registration engine (Pending)

> ⚠️ **Notice:** This project is strictly in its initial foundation stage. No application features, databases, endpoints, or UI screens have been implemented yet. Feature development will occur incrementally in planned phases.

---

## 🤝 Team Development Principles

This repository is maintained as a single, unified codebase by a cooperative development team. To preserve consistency, quality, and smooth collaboration, all team members must adhere to the following workflow:

1. **Single Monorepo / Shared Repository:** The project will be developed as one cohesive Git repository containing both `frontend/` and `backend/`. Do not build disconnected apps elsewhere with the intention of pasting them in later.
2. **Branching Strategy:**
   - `main`: Represents the production-ready, stable codebase. Direct commits to `main` are restricted.
   - `feature/<feature-name>`: Branches created for isolated tasks (e.g., `feature/student-registration`, `feature/db-schema-migrations`).
   - `fix/<bug-name>`: Branches designated for targeted defect resolution.
3. **Pull Requests & Code Reviews:** All code must be merged into `main` via Pull Requests (PRs). Every PR must be reviewed by at least one teammate before merging.
4. **Meaningful Commit Messages:** Follow conventional commits (e.g., `feat: add registration validation middleware`, `docs: update api contract for feedback`). Avoid vague commits like `changes` or `fix`.
5. **Shared Docs as the Source of Truth:** Code follows the documentation in `/docs`. Any changes to the database schema, API signatures, or business logic must first be reflected and approved in the respective documentation files.

---

## 📜 License

Academic and institutional project developed for college society event management. All rights reserved.
