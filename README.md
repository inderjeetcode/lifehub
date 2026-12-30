# Life Hub

A full-stack personal life management web application uniting Dashboard, Tasks, Calendar, Finance (INR ₹), Health & Fitness, Study, Analytics, Notifications, Profile, Settings, Goals, and Files under one authentication system, database, and customizable theme engine.

> Note: There is intentionally no separate Notes module. Text-based learning notes and PDF/document uploads live inside **Study → Materials**.

## Tech Stack & Environment Adaptations

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Recharts, dnd-kit, React Hook Form, Zod
- **Backend**: Node.js, Express, TypeScript (`tsx server.ts`), REST API under `/api/v1`
- **Database**: **PostgreSQL** with **Drizzle ORM** (37 normalized tables with UUID primary keys, foreign keys, indexes, and decimal-safe `numeric(14,2)` monetary columns). Configured to connect to **Neon PostgreSQL** whenever `DATABASE_URL` is set in the server environment (with TLS enabled automatically), and falls back safely to AI Studio's provisioned Cloud SQL PostgreSQL (`SQL_*` variables) when `DATABASE_URL` is not yet configured.
- **Theme Engine**: Light, Dark, System, and Full 9-Color Custom Themes plus a live **Glassmorphism Effects (ON / OFF)** toggle persisted to PostgreSQL (`user_settings.glassmorphism_enabled`) with `localStorage` fallback for signed-out screens.
- **Authentication**: Dual-mode server-verified authentication supporting PostgreSQL-backed email/password (`scrypt` hashing + opaque SHA-256 hashed sessions in `user_sessions` + HttpOnly cookies) and optional Firebase Auth (Google Sign-In verified server-side via Firebase Admin).

## Getting Started

1. **Install dependencies**
   ```bash
   npm install
   ```
2. **Configure environment variables**
   Copy `.env.example` to `.env` (or configure Secrets/Env Vars in Google AI Studio / your deployment host). Never commit `.env` or prefix server secrets with `VITE_` or `NEXT_PUBLIC_`.
   - **Primary Neon PostgreSQL**: `DATABASE_URL` (server-side only, e.g. `postgresql://USER:PASSWORD@ep-your-project.region.aws.neon.tech/neondb?sslmode=require`)
   - **Cloud SQL Fallback** (injected automatically in AI Studio when `DATABASE_URL` is unset): `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`
   - **App & Auth**: `APP_URL`, `AUTH_SECRET`
   - **Storage**: `STORAGE_DIR` (defaults to local `./uploads`), optional S3/R2 `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_BUCKET`
   - **Optional Email**: `RESEND_API_KEY` or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`
   - **Optional Web Push**: `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT`
3. **Run database migrations (Neon PostgreSQL)**
   Versioned SQL migration files covering all 37 tables are generated in `drizzle/0000_initial_life_hub.sql`.
   ```bash
   # Apply existing migrations to Neon PostgreSQL
   npm run db:migrate

   # Or generate a new migration after editing src/db/schema.ts
   npm run db:generate

   # Or push schema directly during development
   npm run db:push
   ```
4. **Verify database connectivity**
   Hit `GET /api/v1/health/db` to check live status (`provider`: `"neon"` | `"cloud_sql_fallback"` | `"unconfigured"`, latency, and table count — zero secrets exposed).
5. **Development & Production**
   - Development: `npm run dev` (starts Express + Vite middleware on port `3000`)
   - Production build: `npm run build`
   - Production start: `npm start` (runs `tsx server.ts` serving `dist/`)

## API Overview (`/api/v1`)

All endpoints return `{ success: true, data }` on success or `{ success: false, error: { code, message } }` on failure, and enforce strict per-user ownership derived solely from the verified session.

- **Database Health**: `GET /health/db` (public safe connectivity check; returns `200` when connected or `503` when unreachable)
- **Auth**: `POST /auth/register`, `POST /auth/login`, `POST /auth/demo`, `POST /auth/logout`, `POST /auth/verify-email`, `POST /auth/resend-verification`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/change-password`, `GET /auth/me`
- **Dashboard, Profile & Settings**: `GET /dashboard`, `GET|PUT /dashboard/widgets`, `GET|PATCH|DELETE /profile`, `POST /profile/avatar`, `GET|PATCH /settings`, `POST /settings/load-sample-data`, `GET /settings/export`, `GET /analytics`
- **Tasks & Calendar**: `GET|POST /tasks`, `GET|POST|DELETE /tasks/categories`, `GET|PATCH|DELETE /tasks/:id`, `POST /tasks/:id/complete`, `POST|PATCH|DELETE /tasks/:id/subtasks`, `GET|POST|PATCH|DELETE /calendar/events`, `GET|POST|DELETE /calendar/birthdays`, `GET|POST|PATCH|DELETE /calendar/reminders`
- **Notifications**: `GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`, `DELETE /notifications/:id`, `GET|PATCH /notifications/preferences`, `POST|DELETE /notifications/subscribe`
- **Finance (INR ₹)**: `GET /finance/overview`, `GET|POST|PATCH|DELETE /finance/accounts`, `GET|POST|DELETE /finance/categories`, `GET|POST|PATCH|DELETE /finance/transactions`, `GET /finance/transactions/export`, `POST /finance/transfers` (atomic, excluded from income/expense), `GET|POST|DELETE /finance/budgets`, `GET|POST|DELETE /finance/savings`, `POST /finance/savings/:id/contribute`
- **Health & Fitness**: `GET /health/overview`, `GET /health/steps/summary?range=week|month`, `PATCH /health/steps/goal`, `POST /health/steps/sync`, `POST /health/integrations/:provider/status`, `POST /health/integrations/:provider/disconnect`, `POST /health/activity`, `POST /health/weight`, `GET|POST|DELETE /health/nutrition`, `GET|POST|DELETE /health/workouts`, `GET|POST|DELETE /health/sleep`, `GET|POST|DELETE /health/goals`
- **Study**: `GET /study/overview`, `GET|POST|PATCH|DELETE /study/courses`, `GET|POST|PATCH|DELETE /study/sessions`, `GET|POST /study/pomodoro`, `GET|POST|PATCH|DELETE /study/materials`
- **Goals & Files**: `GET|POST|PATCH|DELETE /goals`, `GET|POST|DELETE /files`, `GET /files/:id/download`

## Security Highlights

- Passwords hashed with `scrypt` and compared using `crypto.timingSafeEqual`.
- Opaque session tokens hashed with SHA-256 before storage; sent via `HttpOnly; SameSite=None; Secure` cookies (and optional in-memory Bearer tokens for iframe clients).
- Drizzle ORM parameterized queries throughout with explicit `user_id` ownership checks on every resource.
- Atomic database transactions (`db.transaction`) for financial entries, transfers, savings contributions, and deduplicated step syncs.
- Strict least-privilege health scope enforcement: `POST /api/v1/health/steps/sync` accepts **only** `android.permission.health.READ_STEPS` (or `HKQuantityTypeIdentifierStepCount` for future Apple Health) and rejects unrelated scopes with `422`.
- Origin/CSRF validation, security response headers, rate limiting on authentication routes, CSV formula neutralization, and path-traversal-confined file uploads.

## External Integrations & Current Limitations

To stay honest about infrastructure that requires third-party accounts or native device APIs:

- **Android Health Connect (Steps)**: Web browsers cannot read Health Connect directly. Life Hub ships a modular native bridge adapter (`src/lib/health-providers/android-health-connect.ts`), deduplicated PostgreSQL sync tables (`step_records`, `step_sync_logs`), and a ready-to-integrate Android Kotlin wrapper (`android-health-connect/`) requesting **only** `android.permission.health.READ_STEPS`. An `AppleHealthProvider` stub (`src/lib/health-providers/apple-health.ts`) uses the same contract for future iOS HealthKit support.
- **Transactional Email (`RESEND_API_KEY` / `SMTP_*`)**: Not configured by default. When unset, email verification and password reset display preview tokens directly inside the UI so workflows can be tested end-to-end.
- **Web Push Notifications (`WEB_PUSH_*`)**: Browser notification permissions and in-app notifications work now. Background push delivery while the browser is closed requires configuring VAPID keys and a service worker push worker.
- **Cloud Object Storage (`STORAGE_*`)**: Uploaded files are currently stored privately on disk inside `STORAGE_DIR` (default `./uploads`) with strict MIME/size validation and authenticated download endpoints. For multi-instance production hosting, connect an S3-compatible bucket or Cloud Storage.
- **Other Wearable Integrations (Fitbit / Garmin)**: Displayed as modular integration cards with an honest `"not connected"` state until partner API credentials are configured.
