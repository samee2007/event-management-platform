# AI Working Rules & Engineering Guardrails

> **Mandatory Reference:** Any AI coding assistant (or human developer working with AI tools) operating in this repository must strictly adhere to the ten rules listed below.

---

## 📜 The Ten Golden Rules

### 1. Read the Relevant Docs Before Modifying Architecture
Before proposing or implementing changes to the database model, endpoints, roles, or frontend screens, review the authoritative documentation in the `docs/` folder (such as [schema.md](file:///d:/event-management-platform/docs/schema.md), [api-contract.md](file:///d:/event-management-platform/docs/api-contract.md), and [roles.md](file:///d:/event-management-platform/docs/roles.md)).

### 2. Work on One Small Task at a Time
Do not attempt to implement multiple subsystems or entire phases simultaneously. Keep tasks modular, tightly scoped, and easy to review in pull requests.

### 3. Do Not Rewrite Unrelated Code
Keep diffs minimal and focused. Do not refactor files, reformat styling systems, or rename existing utilities outside the designated scope of the current task.

### 4. Do Not Silently Change Database Schema
Never alter entity structures, column names, relational constraints, or indexes in code without first updating [schema.md](file:///d:/event-management-platform/docs/schema.md) and communicating the rationale to the team.

### 5. Do Not Silently Change API Contracts
Never modify HTTP endpoint paths, parameter keys, query formats, or response schemas without first updating [api-contract.md](file:///d:/event-management-platform/docs/api-contract.md) to prevent breaking client-side integrations.

### 6. Do Not Introduce New Technologies Without Documenting the Decision
Do not add unapproved dependencies, alternative databases (e.g., MongoDB), complex message brokers (Kafka/RabbitMQ), or microservice tooling. Any new technology choice must be recorded and justified in [decisions-log.md](file:///d:/event-management-platform/docs/decisions-log.md).

### 7. Do Not Expose Secrets
Never write actual credentials, API tokens, JWT secrets, or connection strings into source code, documentation, or commit messages. Always use environment variable placeholders and verify [.env](file:///d:/event-management-platform/.env) is ignored.

### 8. Follow Existing Naming Conventions
Maintain consistent code patterns across the codebase:
- Files & Folders: `kebab-case` or `camelCase` as established in the directory.
- Database Tables & Columns: `snake_case` (PostgreSQL standard).
- API Fields: `camelCase` for JSON response keys.
- React Components: `PascalCase`.

### 9. Run Relevant Checks After Changes
Validate code modifications by running linters, type checks, build commands, and tests before concluding a task. Never leave broken syntax or failing tests in the repository.

### 10. Explain Important Changes Before Making Large Modifications
When significant architectural decisions, refactors, or schema shifts are necessary, explain the context, trade-offs, and proposed approach clearly before editing code.
