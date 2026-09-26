# Documentation Directory (`docs/`)

Welcome to the central documentation repository for the **Centralized College Society Event Management Platform**.

---

## 🎯 Purpose of this Directory

The files located in this directory serve as the **authoritative single source of truth** for all team members, stakeholders, and AI development assistants.

Before writing code, creating database migrations, altering endpoint payloads, or adding new features, developers must consult the relevant document in this directory.

---

## 📑 Document Index & Overview

| Document | Primary Focus | Description |
| :--- | :--- | :--- |
| [schema.md](file:///d:/event-management-platform/docs/schema.md) | Relational Database Design | Outlines all prospective PostgreSQL entities, fields, relationships, constraints, and index considerations. |
| [api-contract.md](file:///d:/event-management-platform/docs/api-contract.md) | REST API Specifications | Specifies planned HTTP methods, endpoint routes, expected request/response structures, and status codes. |
| [roles.md](file:///d:/event-management-platform/docs/roles.md) | Access Control & Permissions | Defines User roles (`STUDENT`, `COMMUNITY_HEAD`, `ADMIN`) and server-side RBAC rules. |
| [business-rules.md](file:///d:/event-management-platform/docs/business-rules.md) | Core Operational Logic | Formulates essential business logic, concurrency constraints (seat limits), attendance verification, and certificate policies. |
| [ui-guidelines.md](file:///d:/event-management-platform/docs/ui-guidelines.md) | Frontend & UX Standards | Establishes design guidelines, accessibility principles, responsive PWA requirements, and standard UI state flows. |
| [decisions-log.md](file:///d:/event-management-platform/docs/decisions-log.md) | Architectural Decisions (ADR) | Records foundational technical decisions, technology justifications, and items pending team confirmation. |
| [env-vars.md](file:///d:/event-management-platform/docs/env-vars.md) | Environment Configuration | Documents all necessary frontend and backend environment variables, purpose, and security practices. |
| [AI_WORKING_RULES.md](file:///d:/event-management-platform/docs/AI_WORKING_RULES.md) | AI Assistant Guidelines | Establishes explicit boundaries and workflow guardrails for AI coding sessions to protect code integrity. |

---

## 🔒 Team Governance & Update Policy

1. **Shared Team References:** These documents are live team agreements, not static notes. They prevent misunderstandings between frontend and backend developers.
2. **Consult Before Modifying:** If a feature requires changing an API signature or database relation, team members must propose and review the changes in these docs before modifying the codebase.
3. **No Phantom Implementations:** Features, endpoints, and database models must match the current phase and not be falsely documented as completed until merged and tested.
