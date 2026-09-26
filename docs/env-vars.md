# Environment Variables Reference

> **Notice:** This document catalogs all environment variables planned for the Centralized College Society Event Management Platform. **DO NOT** commit actual secrets or production keys into this file or any Git-tracked document. Use placeholders only.

---

## 🔒 Security Principles for Environment Variables

1. **NEVER Commit `.env`:** The `.env` file contains sensitive local or staging credentials (database passwords, API signing secrets). It is strictly ignored by [.gitignore](file:///d:/event-management-platform/.gitignore).
2. **NEVER Hard-code Secrets in Source Code:** Secrets, tokens, or credentials must never be written as string literals in JavaScript or configuration files. They must always be read dynamically at runtime via `process.env` (backend) or `import.meta.env` (frontend).
3. **`.env.example` as a Template:** The [.env.example](file:///d:/event-management-platform/.env.example) file in the repository root exists solely to document variable names and dummy values. Developers should copy it to `.env` when bootstrapping their local environment.
4. **Vite Frontend Exposure Rule:** Only environment variables prefixed with `VITE_` are bundled and exposed to client-side code by Vite. Never prefix backend database credentials or private API keys with `VITE_`.

---

## 🖥️ Backend Environment Variables

These variables are consumed by the Node.js / Express backend service:

| Variable Name | Required | Default / Example Value | Description |
| :--- | :---: | :--- | :--- |
| `PORT` | Optional | `5000` | Port number the Express API server listens on. |
| `NODE_ENV` | Required | `development` | Runtime environment (`development`, `test`, `production`). |
| `CLIENT_URL` | Required | `http://localhost:5173` | Allowed CORS origin for frontend requests. |
| `DB_HOST` | Required | `localhost` | PostgreSQL database host address. |
| `DB_PORT` | Required | `5432` | PostgreSQL database port. |
| `DB_NAME` | Required | `event_platform_db` | PostgreSQL database name. |
| `DB_USER` | Required | `postgres_user` | PostgreSQL database username. |
| `DB_PASSWORD` | Required | `your_local_db_password_here` | PostgreSQL database password. |
| `DATABASE_URL` | Required | `postgresql://...` | Connection URI combining all database credentials. |
| `JWT_SECRET` | Required | `your_jwt_secret_key_placeholder` | Secret signing key for JSON Web Tokens. |
| `JWT_EXPIRES_IN` | Optional | `7d` | Token validity duration. |
| `CLOUDINARY_CLOUD_NAME`| Optional | `your_cloudinary_cloud_name` | Cloudinary cloud identifier (if Cloudinary is selected). |
| `CLOUDINARY_API_KEY` | Optional | `your_cloudinary_api_key` | Cloudinary API key. |
| `CLOUDINARY_API_SECRET`| Optional | `your_cloudinary_api_secret` | Cloudinary API private secret. |
| `AWS_REGION` | Optional | `us-east-1` | AWS region (if S3 is selected). |
| `AWS_ACCESS_KEY_ID` | Optional | `your_aws_access_key` | AWS IAM access key ID. |
| `AWS_SECRET_ACCESS_KEY`| Optional | `your_aws_secret_key` | AWS IAM secret access key. |
| `AWS_S3_BUCKET_NAME` | Optional | `your_s3_bucket_name` | AWS S3 bucket name. |
| `SMTP_HOST` | Optional | `smtp.mailtrap.io` | SMTP host for email notifications. |
| `SMTP_PORT` | Optional | `2525` | SMTP port. |
| `SMTP_USER` | Optional | `your_smtp_user` | SMTP username. |
| `SMTP_PASS` | Optional | `your_smtp_password` | SMTP password. |
| `EMAIL_FROM` | Optional | `noreply@collegesocieties.edu` | Sender email address for automated notifications. |

---

## 🌐 Frontend Environment Variables

These variables are consumed by the React + Vite application:

| Variable Name | Required | Default / Example Value | Description |
| :--- | :---: | :--- | :--- |
| `VITE_API_BASE_URL` | Required | `http://localhost:5000/api/v1` | Root HTTP URL for backend REST API endpoints. |
| `VITE_APP_NAME` | Optional | `"College Society Event Management"` | Display title of the application in browser headers. |
| `VITE_APP_ENV` | Optional | `development` | Active client environment mode. |

---

## 📋 Local Setup Guide

1. In the repository root, create a copy of the template:
   ```bash
   cp .env.example .env
   ```
2. Open `.env` and fill in your local PostgreSQL credentials and development configurations.
3. Validate that `.env` is listed in [.gitignore](file:///d:/event-management-platform/.gitignore) and is not staged in Git before committing any code.
