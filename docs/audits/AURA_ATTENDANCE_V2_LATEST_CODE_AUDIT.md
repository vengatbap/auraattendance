# Aura Attendance V2 — Comprehensive Repository-Level Production Readiness Audit

**Audit Date:** 2026-12-10  
**Repository:** `attendence-v2` (`d:\attendence-v2`)  
**Git Branch:** `master`  
**Git Commit:** `2bfd268d3168b9d9a6ca0f5a791f9e77c4706511`  
**Working Tree:** Clean (no uncommitted modifications prior to audit report creation)  
**Audit Mode:** Read-only code-level verification (zero application code modified; zero production database mutations executed)

---

## 1. Executive Summary

Aura Attendance V2 is an early-stage multi-tenant SaaS attendance, leave, and payroll prototype built on **Next.js 16.2.9 (App Router / Turbopack)**, **React 19.2.4**, **TypeScript 5.9.3**, **Drizzle ORM 0.45.2**, and **Neon Serverless PostgreSQL (`neon-http`)**. Although the project passes `npm run type-check`, `npm run lint` (0 errors, 79 warnings), and `npm run build` (83 routes), **passing compilation masks severe production-blocking defects across security, multi-tenancy, biometric authentication, financial accuracy, data integrity, and frontend wiring.**

### Headline Verdict: **NOT PRODUCTION READY — UNSAFE FOR REAL CUSTOMER PILOT**

Deep source-level end-to-end tracing (`UI → API → Validation → Service → Repository → Database → Response → Audit Log`) across **90 audited features** uncovered **15 P0 (Critical) systemic blockers** and **7 P1 (High) consolidated defect clusters** (mapping to **18 P0** and **47 P1** feature-level findings in the Feature Matrix):

1. **Live Cross-Tenant Data Breach (P0):** `LeaveRequestRepository.list()` (`src/modules/leave/repository/leave-request.repository.ts:46-73`) chains Drizzle `.where()` calls sequentially, which **overwrites** the initial `eq(leaveRequests.organizationId, organizationId)` predicate whenever `status`, `employeeId`, `startDate`, or `endDate` is passed. Because `/dashboard/leave` immediately calls `list(orgId, { status: "PENDING" })`, every tenant can view other organizations' pending leave requests and full employee PII (`governmentId`, `email`, `phone`, `enrollmentPhoto`).
2. **Complete Face Authentication Bypass — 100% Effective FAR (P0):** `AuthenticationStage` (`src/modules/attendance-engine/stages/authentication-stage.ts:68-71`) fails to set `context.outcome = "REJECTED"` when face verification fails; it only appends `AttendanceFlag.LOW_CONFIDENCE`. `DecisionStage` (`src/modules/attendance-engine/stages/decision-stage.ts:20-26`) converts `LOW_CONFIDENCE` into `ACCEPTED_WITH_WARNING` (`success: true`). Submitting `authMethod: "FACE"` + `employeeCode` with **no descriptor or an arbitrary wrong descriptor** records a valid attendance punch.
3. **Zero ACID Database Transactions (P0):** `src/db/index.ts:2,16-17` uses the stateless `drizzle-orm/neon-http` driver, and there are **zero** `db.transaction()` calls across the entire repository. Multi-step leave balance mutations, payroll calculations, run locking + payslip generation, punch persistence, and tenant signup execute non-atomically, risking permanent financial and balance corruption.
4. **Payroll Financial & Accounting Corruption (P0):**
   - `PayrollEngine` (`src/modules/payroll/engine/payroll-engine.ts:196`) **never deducts `unpaidLeaveDays`**, paying employees in full for approved unpaid leave and unlogged absences.
   - `grossPay` subtracts `unpaidAbsenceAmount`, then `payroll_runs.deductionTotal` adds `unpaidAbsenceAmount` a second time, violating `grossTotal - deductionTotal = netTotal`, while `payslips.totalDeductions` omits `unpaidAbsenceAmount` even though the payslip UI prints both lines.
   - `MoneyService` (`src/modules/payroll/services/money.service.ts:7,22`) and `src/db/schema.ts` hardcode **2 decimal places** (`SCALE = 100`, `numeric(14,2)`), throwing errors on **3-decimal GCC currencies (`BHD`, `KWD`, `OMR`)**.
   - `PayrollService.lockRun` (`src/modules/payroll/services/payroll.service.ts:147-151`) omits run ID from `payslipNumber`, causing a `23505` unique crash on any second payroll run in the same month **after** the run and period have already been locked.
5. **Cross-Tenant Injection, RBAC Escalation & Biometric Exposure (P0):**
   - `POST /api/payroll/salary` and `POST /api/leave/requests` never verify that `employeeId` belongs to the caller's `organizationId`.
   - `GET /api/reports/export` only checks `report.export` (allowing `manager` role to download all payroll & payslip data); `GET /api/payroll/salary/[employeeId]` and `/payslips` check `payroll.read` instead of `payroll.salary.read` / `payroll.payslip.read`; `lockRunAction` invokes `payRun` without checking `payroll.pay`.
   - `public/sw.js:14-25` caches **every authenticated `GET` response** (including `/api/attendance/kiosk-sync` biometric templates, `/api/employees`, `/api/payroll/*`) in unencrypted Cache Storage with no logout eviction.
   - Single global `KIOSK_PROVISIONING_KEY` allows extracting plaintext 128-d face embeddings for **any** tenant; any logged-in `viewer` can call `GET /api/attendance/kiosk-sync` to dump all org embeddings.
6. **Zero Localization & Missing Core HRMS Modules (P1):** 0% support for Arabic RTL, Tamil, Malayalam, Kannada, or Telugu; 0% GCC/South India statutory payroll (WPS, GOSI, EOSB, EPF, ESI, PT, TDS); zero shift/roster/holiday/overtime-policy tables; zero real email/SMS/WhatsApp/push notification delivery; zero employee self-service portal.
7. **Broken Production UI Flows (P1):** `/dashboard/audit-logs` crashes immediately (`logs.filter is not a function`), `/dashboard/attendance` table and filters always render empty (`rows`/`sites` mismatch + snake_case query params), `/dashboard/reports` Payroll Detail export always returns HTTP 400 (`domain="payroll"` vs `"payroll_detail"`), `/dashboard/payroll/salary` and `/dashboard/payroll/periods/new` are 404 dead links, `FormMessage` never renders validation errors across forms, Platform Support Mode redirects back to `/login` on `/dashboard`, and kiosk offline sync is completely unwired on the client.

---

## 2. Repository Baseline

| Attribute | Verified Value |
|---|---|
| **Repository Name & Root** | `attendence-v2` (`d:\attendence-v2`) |
| **Git Branch & Commit** | `master` @ `2bfd268d3168b9d9a6ca0f5a791f9e77c4706511` |
| **Working Tree Status** | Clean (0 modified, 0 staged, 0 untracked before report generation) |
| **Framework & Runtime** | Next.js `16.2.9` (App Router, Turbopack), React `19.2.4`, TypeScript `5.9.3` |
| **Node.js & Package Manager** | Node `v24.14.1`, npm `11.11.0` (note: untracked/ignored `pnpm-lock.yaml` & `pnpm-workspace.yaml` also present on disk alongside tracked `package-lock.json`) |
| **Frontend Architecture** | Next.js App Router (mix of RSC & `"use client"`), Tailwind CSS v4 (`@tailwindcss/postcss`), shadcn/ui (`@base-ui/react`), TanStack Query `5.101.0` & Table `8.21.3` (installed), React Hook Form `7.79.0`, Zod `4.4.3`, Lucide icons, Sonner toasts |
| **Backend Architecture** | Next.js Route Handlers (`src/app/api/**`) + 3 Server Actions (`src/app/dashboard/payroll/runs/[id]/actions.ts`) + modular services/repositories under `src/modules/**` |
| **Database & ORM** | Neon Serverless PostgreSQL (`@neondatabase/serverless` `^1.1.0`, `drizzle-orm/neon-http`) + Drizzle ORM `0.45.2` + Drizzle Kit `0.31.10` |
| **Authentication** | Custom stateless HS256 JWT (`jose` `^6.2.3`) stored in HttpOnly cookie (`session`), passwords hashed with `bcryptjs` (`^3.0.3`, cost 12 for users, cost 10 for PINs) |
| **Authorization / RBAC** | Static role-to-permission matrix in `src/lib/rbac.ts` (`PermissionService.can/cannot`) with 4 roles (`super_admin`, `admin`, `manager`, `viewer`) + `isPlatformUser` flag |
| **File & Document Storage** | **None (Missing)** — images/logos stored as inline base64 Data URLs in PostgreSQL `text` columns |
| **Background Jobs & Notifications** | **None (Missing)** — no cron scheduler, no queue/worker, no email/SMS/WhatsApp/push provider |
| **External Integrations** | External GitHub Pages CDN for face-api.js models (`https://justadudewhohacks.github.io/face-api.js/models`); Neon PostgreSQL; zero payment/email/SMS/biometric hardware integrations |
| **Deployment & Hosting Config** | **None in repo** — no `vercel.json`, `Dockerfile`, `netlify.toml`, or `.github/workflows/` CI/CD files |
| **Environment Variable Names** | From `.env`, `.env.local`, `.env.example` (values redacted): `DATABASE_URL`, `JWT_SECRET`, `KIOSK_PROVISIONING_KEY`, `TZ`, `NEXT_PUBLIC_APP_URL` |

### Repository Code Inventory

| Metric | Count | Notes |
|---|---|---|
| **Total Git-Tracked Files** | 355 | Includes `docs/`, `drizzle/`, `src/`, `public/`, `scratch/`, `scripts/` |
| **Source Files (`src/**`)** | 253 | `.ts`, `.tsx`, `.css` |
| **API Routes (`src/app/api/**/route.ts`)** | 60 | **24 of 60 (40%) import `@/db` directly** |
| **Pages (`src/app/**/page.tsx`)** | 48 | 10 admin, 26 dashboard, 1 kiosk (`/attendance`), 11 public/auth |
| **Layouts (`src/app/**/layout.tsx`)** | 4 | Root, `/admin`, `/dashboard`, `/dashboard/leave` (**2 import `@/db` directly**) |
| **Components (`src/components/**`)** | 32 | 21 UI primitives, 4 dashboard forms, 4 layout, 1 branding (dead), 1 PWA, 1 permission gate (unused) |
| **Services (`src/modules/**/*service*.ts`)** | 22 | Includes dead `attendance.service.ts` & `auth.service.ts` (partially bypassed) |
| **Repositories (`src/modules/**/*repository*.ts`)** | 17 | Across auth, attendance, attendance-engine, departments, employees, invitations, leave, payroll, platform, sites |
| **Database Tables (`src/db/schema.ts`)** | 26 | `sessions`, `face_profile_images`, `login_history`, `projects`, `subscriptions`, `system_settings` are unused/dead |
| **SQL Migrations (`drizzle/*.sql`)** | 15 | `0000_cloudy_marrow.sql` through `0014_careless_madame_web.sql` |
| **Automated Test Files (`*.test.ts`)** | 8 | 3 pure/mocked (safe), **5 connect to real `DATABASE_URL` and mutate DB** (2 with zero cleanup) |
| **Stray / Dead Tracked Files** | 4+ | `src/app/dashboard/child.zip` (24 KB backup archive!), `scratch/test-apis.ts`, `src/components/BrandingProvider.tsx`, `src/hooks/useFaceRecognition.ts`, `src/modules/attendance/service/attendance.service.ts` |

### Architectural Inconsistencies & Obsolete Implementations

1. **Dual Attendance Architectures:** Legacy `src/modules/attendance/service/attendance.service.ts` (313 lines, cosine similarity, auto-checkout, cross-tenant bug) sits dead alongside the active pipeline `src/modules/attendance-engine/**` (Euclidean distance, no auto-checkout).
2. **Repository Pattern Erosion:** `AGENTS.md` mandates zero SQL in API routes and components, yet **24 API routes** and **6 pages/layouts** import `@/db` directly. `auth.service.ts` is bypassed by `/api/auth/login`, `/api/auth/signup`, and `/api/auth/accept-invite`, leaving `login_history` and `sessions` completely dead.
3. **Inconsistent API Envelopes & Error Handling:** Newer routes use `createApiResponse` + `handleApiError` + `isValidUuid`, while older routes (`/api/auth/me`, `/api/auth/signup`, `/api/payroll/periods`, `/api/payroll/salary`, `/api/employees`, `/api/departments`, `/api/leave/requests`) return inconsistent `{ error }` or raw `error.message` strings leaking Drizzle/Postgres internals.
4. **Dead UI & Database Artifacts:** `src/app/dashboard/child.zip` is committed inside the App Router directory; `BrandingProvider.tsx` and `PermissionGate` are unused; `face_profile_images`, `sessions`, `projects`, `subscriptions`, and `system_settings` tables have no active production writers/readers.
5. **Conflicting Lockfiles & Configs:** `package-lock.json` is tracked while `pnpm-lock.yaml` and `pnpm-workspace.yaml` sit untracked/ignored in root; `CLAUDE.md` (11 bytes) coexists with `AGENTS.md`; `next.config.ts` vs `package.json` version (`0.1.0`) vs `/api/version` (`1.0.0`).

---

## 3. Architecture Overview

```text
Browser / Kiosk Client (React 19, @vladmandic/face-api via external GitHub Pages CDN, public/sw.js)
        │
        ▼
Next.js 16 Edge Proxy (src/proxy.ts)  ──► Stateless HS256 JWT Cookie Verification (src/lib/auth.ts)
        │
        ├──► App Router Pages & Layouts (48 pages, 4 layouts; 6 query DB directly)
        │         └──► 3 Server Actions (src/app/dashboard/payroll/runs/[id]/actions.ts)
        │
        └──► 60 API Route Handlers (src/app/api/**)
                  ├──► 36 routes delegate to src/modules/*/service (or repository)
                  └──► 24 routes execute direct Drizzle SQL against @/db
                            │
                            ▼
                  Module Layer (src/modules/*)
                  ├── attendance-engine (11-stage punch pipeline + offline sync + summary)
                  ├── operations (anomaly detection + supervisor resolution)
                  ├── employees / departments / sites / invitations / auth / platform
                  ├── leave (types, balances, requests, payroll summary)
                  ├── payroll (MoneyService, SalaryService, PayrollEngine, PayrollService)
                  ├── permissions (static 4-role matrix) & audit (fail-silent AuditService)
                  └── reports (README.md ONLY — all SQL lives in API routes)
                            │
                            ▼
                  Drizzle ORM (neon-http — NO interactive SQL transactions)
                            │
                            ▼
                  Neon Serverless PostgreSQL (26 tables, 15 migrations)
```

### Core Architectural Strengths Worth Preserving
- **11-Stage Attendance Pipeline (`src/modules/attendance-engine/**`):** Clean separation of concerns across `IdempotencyStage → TenantStage → AuthenticationStage → EmployeeValidationStage → GeofenceStage → AttendanceStateStage → DuplicateStage → ShiftStage → DecisionStage → PersistStage → AuditStage`. Fixing its defects (auth rejection, transaction safety, multi-punch query, timezone handling) is far better than rewriting it.
- **Immutable Raw Event Ledger (`attendance_events`):** Capturing raw punch payloads, GPS, face distance, flags, and `resultSnapshot` keyed by unique `(organizationId, clientEventId)` is the right foundational design.
- **BigInt Monetary Arithmetic Pattern (`MoneyService`):** Using `BigInt` integer minor units instead of JS `number` floats is the right architectural pattern—it simply needs currency-aware decimal scale (`0`/`2`/`3` minor digits) rather than hardcoded `SCALE = 100`.
- **Centralized RBAC & Error Helpers (`PermissionService`, `handleApiError`, `createApiResponse`):** Sound primitives that need universal enforcement across all routes, server actions, and UI components.

---

## 4. Actual Implemented Features (End-to-End Verified)

Only **5** audited capabilities passed end-to-end verification without breaking defects:

1. **Edge Route & Session Gatekeeper (`src/proxy.ts`):** Verified with 9/9 passing scenarios (`scripts/test-routing.ts`) — blocks unauthenticated access to `/dashboard/*`, `/onboarding`, `/admin/*`, and listed protected APIs; enforces platform vs. tenant route separation.
2. **Punch Request Idempotency (`src/modules/attendance-engine/stages/idempotency-stage.ts`, `persist-stage.ts:123-131`, `src/db/schema.ts:295`):** Deduplicates retried punches via unique `(organizationId, clientEventId)` and replays the original `resultSnapshot`.
3. **Structured Application Logger (`src/lib/logger.ts`):** Emits JSON logs in production, colorized logs in development, and execution timing via `logger.track()`.
4. **Platform Tenant Plan & Status Administration (`PUT /api/admin/tenants/[id]`, `src/app/admin/tenants/page.tsx`):** Verified end-to-end with `platform.organizations.update` RBAC check, Zod validation, optimistic locking (`version`), and `AuditService.log()`.
5. **PWA Web App Manifest (`src/app/manifest.ts`):** Serves valid standalone PWA manifest and icon (`/icon.svg`).

---

## 5. Partially Implemented Features

- **Organization Signup** (`POST /api/auth/signup`): Creates org + admin and logs in, but lacks rate limiting, transactions, email verification, and uses direct SQL.
- **Authentication & Session Management** (`POST /api/auth/login`, `src/lib/auth.ts`): Bcrypt login and suspension/trial checks work, but `sessions` table is unused (no revocation), `login_history` is dead, and soft-deleted users/orgs are not blocked.
- **RBAC (`src/lib/rbac.ts`):** `PermissionService` exists, but only 4 static roles exist (no `employee`/`hr`), and multiple APIs/Server Actions check the wrong permission or omit checks.
- **Employee PIN Attendance** (`POST /api/employees/[id]/pin`, `AuthenticationService.authenticatePin`): Backend hashing/lockout works, but zero admin UI to set PINs, numeric kiosk keypad rejects alphanumeric `employeeCode`, and lockout counter has a concurrency race.
- **Geofenced & Browser GPS Attendance:** Haversine calculation works, but only soft-flags (never blocks), ignores `employee.siteId` and `sites.allowedDevices`, and lacks GPS spoofing/accuracy checks.
- **Manual Attendance Adjustments (`POST /api/attendance/adjust`):** Modifies existing logs with `before`/`after` snapshots, but `missed_punch` requires an existing log, lacks period locking, and the adjustments page displays no history.
- **Multi-Angle Face Enrollment (`src/components/dashboard/face-registration.tsx`, `POST /api/faces/register`):** Captures and averages 5 descriptors, but lacks pose/multi-face/size/blur checks, discards captured photos, and isn't linked from the Employees table.
- **Duplicate Face Detection (`POST /api/faces/register:107-123`):** Compares Euclidean distance `< 0.45`, but lacks `.length(128)` validation and includes soft-deleted/inactive employees.
- **Employee, Department & Site Master CRUD:** Core create/list/edit flows exist, but have cross-tenant FK injection, broken `Disable` toggle, `"none"` department bug, orphaned `/dashboard/departments`, and negative coordinate input bug.
- **Leave Types & Single-Level Approval:** Backend CRUD & flat `leave.approve` work, but leave types UI is read-only, `updateType` lacks audit log, no self-approval guard, and `/dashboard/leave/requests` hardcodes `"Rejected by admin"`.
- **Payroll Periods, Runs & Individual Payslip View:** State machine (`DRAFT → CALCULATING → REVIEW → APPROVED → PAID → LOCKED`) and HTML print payslip exist, but lack dry-run, PDF/bulk export, overlap checks, and have critical accounting/UI defects.
- **Platform Admin Pages (`/admin/dashboard`, `/admin/features`, `/admin/users`, `/admin/audit`, `/admin/system`):** Core views work, but lack pagination, use direct SQL, `activeSessions` is always 0, and `/admin/features` omits Zod validation.
- **Automated Testing & Rate Limiting:** 3/8 unit test suites run cleanly; in-memory sliding-window rate limiter works only on single-node deployments and is missing on signup/reset-password/sync.
- **Health & Version Endpoints:** `/api/health` runs `SELECT 1` but leaks raw error messages on 503; `/api/version` returns hardcoded `1.0.0`.

---

## 6. Missing Features

- **Attendance Methods:** Fingerprint biometrics (stub throws error), RFID cards, NFC cards, third-party biometric terminals (ZKTeco/Hikvision/Suprema/ADMS), CSV/API bulk attendance imports.
- **Biometric Security:** Liveness detection / Presentation Attack Detection (PAD), multi-face detection (`detectAllFaces`), encrypted biometric templates, model version tracking, FAR/FRR calibration telemetry.
- **Attendance & Scheduling:** Shift templates, overnight/rotating/split/flexible shifts, shift groups, workforce rosters, shift swaps, staffing requirements, minimum rest validation, breaks, early departure rules, weekly offs, public holidays, overtime/double-OT/holiday-OT policies, attendance period locking, site transfer history.
- **Employee Lifecycle / HRMS:** Auto employee ID generation, reporting managers/org hierarchy, personal info (DOB, nationality, address, emergency contacts), employment contracts, bank details (IBAN/SWIFT/IFSC), employee documents & expiry reminders (Passport, Visa, Iqama, CPR, Emirates ID, Aadhaar, PAN), joining/probation/confirmation/promotion/transfer/resignation/termination/rejoining workflows, final settlement (EOSB/gratuity), employee self-service (ESS) portal, bulk import/export, effective-dated employee history.
- **Leave Management:** Auditable leave transaction ledger, opening balance & accrual engine, carry-forward processing & expiry, leave encashment, half-day & hourly leave, weekend/holiday day exclusion, leave calendar & team availability, attachment upload storage.
- **Approval Workflows:** Configurable multi-level approval chains (manager → department → HR), delegation, SLA escalations, maker-checker separation, approval workflows for attendance regularization, overtime, shift swaps, and profile changes.
- **Payroll:** Variable pay, bonuses, loans/EMI, advances, arrears, late deductions, pro-rata mid-period hire/exit, statutory tax/social-security rules, bank payment files (GCC WPS SIF / Indian NEFT / ACH), per-employee payment tracking, payroll reversals, dry-run previews, GL/accounting exports, cost-center reporting.
- **Localization (GCC & South India):** i18n framework, Arabic/Tamil/Malayalam/Kannada/Telugu translations, RTL layout (`dir="rtl"`), regional fonts, Hijri/Indian holiday calendars, country-specific workweeks, GCC/India statutory compliance engines.
- **Reporting & Integrations:** XLSX/PDF generation (despite `exceljs` dependency), late/absence/overtime/employee/shift/biometric/audit reports, cloud object storage (S3/R2/Blob), background job queue/cron runner, real email/SMS/WhatsApp/push/in-app notifications, webhooks, CI/CD pipelines, APM/error monitoring, automated backup/restore verification.

---

## 7. Broken Features (Implemented but Defective)

| # | Broken Feature | Exact File & Line | Failure Mode |
|---|---|---|---|
| 1 | **Leave Request List & Dashboard** | `src/modules/leave/repository/leave-request.repository.ts:56-70`, `src/app/dashboard/leave/page.tsx:17` | Sequential `.where()` drops `organizationId` predicate → **live cross-tenant PII leak**. |
| 2 | **Face Recognition Auth Gate** | `src/modules/attendance-engine/stages/authentication-stage.ts:68-71`, `decision-stage.ts:20-26` | Failed face match pushes `LOW_CONFIDENCE` → `ACCEPTED_WITH_WARNING` (`success: true`) → **100% auth bypass**. |
| 3 | **Face Confidence Score & Ops Hub** | `persist-stage.ts:77`, `operations.service.ts:89`, `dashboard/attendance/page.tsx:295` | Stores Euclidean *distance* in `confidenceScore`; Ops Hub flags `< 0.6` so **every valid match triggers an anomaly**; UI prints `"22% Face"`. |
| 4 | **Payroll Unpaid Leave & Accounting** | `src/modules/payroll/engine/payroll-engine.ts:158-163, 196, 226-236` | Ignores `unpaidLeaveDays`; double-counts `unpaidAbsenceAmount` in `run.deductionTotal`; `payslips.totalDeductions` disagrees with UI lines. |
| 5 | **GCC 3-Decimal Currency Support** | `src/modules/payroll/services/money.service.ts:7, 22`, `src/db/schema.ts:566-673` | Throws `Invalid money format` on `BHD`/`KWD`/`OMR` 3-decimal amounts; DB truncates to `numeric(14,2)`. |
| 6 | **Multi-Run Payslip Numbering** | `src/modules/payroll/services/payroll.service.ts:147-151` | Omits run ID (`PS-YYYYMM-0001`), crashing with `23505` on 2nd run in same month after locking run & period. |
| 7 | **Leave Balance Availability Formula** | `leave.service.ts:63`, `leave-balance.service.ts:10`, `dashboard/leave/page.tsx:28,99` | Unconditionally adds `maxCarryForward` even when disabled/0; `leave/page.tsx` omits `- pendingDays` on cards. |
| 8 | **Platform Support Mode on Dashboard** | `src/app/dashboard/page.tsx:75`, `dashboard/leave/page.tsx:12`, `dashboard/payroll/page.tsx:12` | Checks `session.organizationId` instead of `getTenantId(session)` → redirects/blocks Support Mode operators. |
| 9 | **Admin Audit Logs Page** | `src/app/dashboard/audit-logs/page.tsx:28-29, 44` | Does not unwrap `{ data }` from `/api/audit-logs` → runtime crash `TypeError: logs.filter is not a function`. |
| 10 | **Dashboard Attendance Table & Filters** | `src/app/dashboard/attendance/page.tsx:68-92` | Reads `attendanceData.rows`/`sitesData.sites` (API returns `{ data }`) and sends snake_case query params → always empty. |
| 11 | **Kiosk Offline Sync & Provisioning** | `src/app/attendance/page.tsx:128-172, 206-218` | Client never calls `/api/attendance/kiosk-sync` or `/api/attendance/sync`; queues punches without `descriptor`/`clientEventId`. |
| 12 | **Multiple Punches & Rapid IN→OUT** | `attendance-engine.repository.ts:82-95`, `duplicate-stage.ts:26` | `findOpenAttendanceLog` lacks `isNull(checkOutTime)` & `orderBy`; `DuplicateStage` only blocks same `eventType`. |
| 13 | **Employee Disable Toggle** | `src/app/dashboard/employees/page.tsx:103-111`, `employee-validation-stage.ts:34` | Toggle updates `isActive: false` while engine checks `status !== "active"` → disabled employees still punch in! |
| 14 | **Payroll Detail CSV Export & Dead Links** | `src/app/dashboard/reports/page.tsx:189`, `dashboard/payroll/page.tsx:28,124`, `RunDetailsClient.tsx:99` | Passes `domain="payroll"` (API requires `payroll_detail` → 400); `/salary` & `/periods/new` are 404; Recalculate in `REVIEW` fails 400. |
| 15 | **Forms Validation & Submit Bugs** | `src/components/ui/form.tsx:8-21,71-79`, `employee-form.tsx:106`, `admin-form.tsx:24,55`, `onboarding/page.tsx:64,132` | `FormMessage` never shows errors; `<Form {...form}>` breaks provider; Dept `"None"` fails UUID; blank admin password fails `min(8)`; onboarding produces `"undefined's Org"` & drops `isOnboarded`. |
| 16 | **Password Reset & Admin Invite Flows** | `api/auth/forgot-password/route.ts:36`, `api/auth/invite/route.ts:49` | No email dispatch; `/reset-password` and `/accept-invitation` UI pages do not exist. |
| 17 | **Operations Hub Resolution Actions** | `src/modules/operations/service/operations.service.ts:187-219` | `mark_leave`, `reject`, and `dismiss` buttons perform zero mutations on `attendance_logs` or leave tables; `FNR_` reappears immediately. |

---

## 8. Attendance Audit

### 8.1 Comprehensive Attendance Methods Matrix

| # | Method | Frontend | Backend API | DB Support | Identity Verification | Device Validation | Duplicate Prevention | Audit Log | Failure Handling | Config Options | Actual Integration Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | **Face Recognition** | `face-registration.tsx`, `attendance/page.tsx` | `POST /api/attendance/punch`, `POST /api/faces/register` | `face_profiles` (plaintext JSONB); `face_profile_images` (unused) | **BROKEN** — failed match accepted with `LOW_CONFIDENCE` warning | Untrusted strings only | Idempotency + buggy same-type gap | `AuditStage` (fail-silent, `userId: null`) | Kiosk ignores `flags`/`warnings` (`res.code` mismatch) | `faceMatchThreshold` (inverted offline); lighting/size/delay/retry ignored | **BROKEN (P0)** |
| 2 | **Fingerprint** | None | Blocked at `/api/attendance/punch` (`ALLOWED_KIOSK_AUTH_METHODS`) | None | `AuthenticationService` throws `"not yet implemented"` | None | N/A | N/A | Throws unhandled Error if invoked directly | None | **MISSING (P2)** |
| 3 | **RFID Cards** | None | None | None | None | None | None | None | None | None | **MISSING (P2)** |
| 4 | **NFC Cards** | None | None | None | None | None | None | None | None | None | **MISSING (P2)** |
| 5 | **Employee PIN** | Kiosk `PinScreen` (numeric-only keypad breaks `EMP-001`!); **zero admin enrollment UI** | `POST /api/employees/[id]/pin`, `POST /api/attendance/punch` (`authMethod: "PIN"`) | `attendance_credentials` (`pinHash`, `failedAttempts`, `lockedUntil`) | `bcrypt.compare` (cost 10), 5 attempts → 15m lock (non-atomic race); blocked offline | None | Same as Face | `EMPLOYEE_PIN_UPDATED` + `AuditStage` | Rejects properly online | `attendancePinFallbackEnabled` (not editable in Settings UI) | **PARTIALLY IMPLEMENTED (P1)** |
| 6 | **Mobile GPS** | Browser `navigator.geolocation` (forced even if GPS disabled) | Raw `latitude`/`longitude` in `/api/attendance/punch` | `gpsLatitude`, `gpsLongitude`, `gpsDistanceMeters` | Via Face or PIN | No native app, no accuracy or mock-GPS check | Same as Face | `AuditStage` | Shows GPS error banner | `FeatureRegistry.GPS` (ignored by client) | **PARTIALLY IMPLEMENTED (P2)** |
| 7 | **Geofenced** | Site form (`site-form.tsx`) + Kiosk GPS | `GeofenceStage` Haversine against all active org sites | `sites` (`latitude`, `longitude`, `radius`) | Via Face or PIN | `sites.allowedDevices` never enforced | Same as Face | `AuditStage` | Soft-flags `OUTSIDE_GEOFENCE` (`ACCEPTED_WITH_WARNING`), never rejects; ignores `employee.siteId` | Per-site `radius` (ignored by Ops Hub `>50m`) | **PARTIALLY IMPLEMENTED (P1)** |
| 8 | **Web-Based** | `/attendance` works with session; `/dashboard/attendance` table **broken** | `GET /api/attendance`, `POST /api/attendance/punch` | `attendance_logs`, `attendance_events` | Session cookie resolves tenant only; no employee login role | None | Same as Face | `AuditStage` | Dashboard table shows empty on error | Org settings | **BROKEN (P1)** |
| 9 | **Shared Kiosk** | `/attendance` reads `aura_kiosk_*` localStorage, **never calls `kiosk-sync`** | `GET /api/attendance/kiosk-sync` mints 12h JWT (without `allowedSiteId`) | `attendance_events` | 12h HS256 JWT (no `type === "kiosk"` check in `/punch`) | No device registry or revocation; `sw.js` caches secrets | Same as Face; 10 req/min IP limit blocks rush hour | `AuditStage` | Client error codes mismatched | Global `KIOSK_PROVISIONING_KEY` | **BROKEN (P0)** |
| 10 | **3rd-Party Biometric Terminals** | None | None | None | None | None | None | None | None | None | **MISSING (P2)** |
| 11 | **Authorized Manual Attendance** | `AttendanceCorrectionModal`, `/dashboard/attendance/adjustments`, `/dashboard/operations` | `POST /api/attendance/adjust`, `POST /api/operations/[id]/resolve` | `attendance_adjustments` (`before`/`after` JSONB) | RBAC `attendance.adjust` | N/A | None | Direct `db.insert(auditLogs)` + `attendance_adjustments` | `missed_punch` needs existing log; `mark_leave`/`reject`/`dismiss` are no-ops | `FeatureRegistry.ADJUSTMENTS` | **PARTIALLY IMPLEMENTED (P1)** |
| 12 | **API-Based Attendance Imports** | Fake `generateApiKey()` in `/dashboard/settings` | None (`POST /api/attendance/sync` is offline kiosk replay only, max 50) | None | N/A | N/A | N/A | N/A | N/A | None | **MISSING (P2)** |

### 8.2 Attendance Rules Audit

- **Check-In / Check-Out (`attendance-state-stage.ts:17-24`, `persist-stage.ts:92-113`):** Single calendar-day toggle. On `CHECK_OUT`, `PersistStage` updates `checkOutTime` without updating `punchType` (stays `"in"`), checkout GPS, checkout site, checkout photo, or checkout `authenticationMethod`.
- **Multiple Punches (`attendance-engine.repository.ts:82-95`):** `organizations.allowMultiplePunches` is ignored by `AttendanceEngine`. `findOpenAttendanceLog` queries by `(organizationId, employeeId, date)` with `.limit(1)` and **no `isNull(checkOutTime)` and no `orderBy`**. After 1st IN + OUT, a 2nd IN creates a second row; the 2nd OUT may fetch the closed 1st row and erroneously insert a 3rd `CHECK_IN`.
- **Overnight, Rotating, Split & Flexible Shifts:** **Missing.** `AttendanceStateStage:14` & `PersistStage:21` bucket strictly by calendar date. A night shift (`22:00 → 06:00`) creates two separate `CHECK_IN` records across two dates. Furthermore, `ShiftStage:60-67` uses `Intl.DateTimeFormat("en-US", { hour12: false })` which outputs `"24:xx"` at midnight in V8, erroneously marking midnight punches as `LATE`.
- **Grace Periods & Late Arrivals (`shift-stage.ts:27-51`):** Org-wide `lateAfterTime` (`09:15`) + `gracePeriodMinutes` (`15`). Evaluates client-supplied `capturedAt` instead of server `receivedAt` (a client backdating `capturedAt` by >5 min receives only a `CLOCK_DRIFT` warning while still being marked `PRESENT`). `AttendanceSummaryService:71,128` looks for `flags.includes("LATE_CHECKIN")` which is never emitted anywhere.
- **Early Departures, Breaks, Weekly Offs, Public Holidays:** **Missing.** `ShiftStage:52-55` hardcodes `CHECK_OUT` status to `"PRESENT"`.
- **Missing Checkouts & Auto-Checkout:** `organizations.autoCheckout` & `autoCheckoutTime` are dead in `AttendanceEngine` (only implemented in dead legacy `attendance.service.ts:110-131`; `findPendingPreviousDays` is unused). Operations Hub surfaces missing checkouts using UTC `todayStr` and offers hardcoded `"17:00"` UTC signout.
- **Overtime, Double OT & Holiday OT (`attendance-summary.service.ts:84-89,142-146`):** Explicitly commented as a `"V1 placeholder"`: computes `max(0, totalWorkedHours - presentDays * 8)` across the entire period (ignoring `salary.workingHoursPerDay`, netting a 10h day + 6h day to 0 OT, with zero multipliers or approval workflow).
- **Duplicate Punches (`duplicate-stage.ts:6-64`):** `minimumPunchGapMinutes` check filters `event.eventType === context.resolvedPunchType`, failing to stop rapid `CHECK_IN` → `CHECK_OUT` double taps 2 seconds apart. Also compares `CAST(received_at AS DATE)` (UTC) against org-timezone `dateString` (`attendance-engine.repository.ts:119`).
- **Offline Attendance & Device Sync (`offline-sync.service.ts`, `sync/route.ts`, `attendance/page.tsx`):** Backend accepts up to 50 punches sorted by `capturedAt` without Zod validation, rate limiting, or `FeatureRegistry.OFFLINE` check. `PersistStage:21` & `AttendanceStateStage:14` derive `dateString` from `receivedAt` (sync time) instead of `capturedAt`, booking yesterday's offline punches onto today! Client never calls `/api/attendance/sync`.
- **Attendance Locking & Historical Corrections:** **Missing.** Neither `POST /api/attendance/adjust` nor `OperationsService.resolve` checks whether a payroll run/period is `APPROVED`, `PAID`, or `LOCKED`, allowing silent post-payroll tampering.
- **Site Transfers & Reconciliation:** No site transfer history. Raw `attendance_events` are preserved (immutable), and `attendance_adjustments` capture `before`/`after` JSONB snapshots, **except**: (1) `persistPunchTransaction` is not a real SQL transaction, (2) `OperationsService.resolve` overwrites `attendance_logs.authenticationMethod` to `"SUPERVISOR"`, and (3) `adjust/route.ts` `missed_punch` writes no `attendance_events` row and links the adjustment to an unrelated `attendanceLogId`.

### 8.3 Attendance Reporting & Payroll Consistency
Daily/weekly/monthly calculations are **inconsistent with payroll**:
- `GET /api/reports/generate?type=site` (`src/app/api/reports/generate/route.ts:168-185`) counts `status === "absent"` rows as present (`todaysAttendance++`).
- `GET /api/reports/generate?type=monthly` (`generate/route.ts:85-87`) drops the last day of every month in UTC+ timezones due to local-vs-UTC `Date` conversion.
- `AttendanceSummaryService` (`attendance-summary.service.ts:28-34`) omits `isNull(attendanceLogs.deletedAt)` and only counts explicit `status === "absent"` rows (unlogged workdays are never counted as absent in payroll).

---

## 9. Face Recognition and Biometric Audit

| Requirement | Status | Code Evidence & Technical Assessment |
|---|---|---|
| **Face Enrollment** | `PARTIALLY IMPLEMENTED` | `src/components/dashboard/face-registration.tsx` + `POST /api/faces/register`. Uses `@vladmandic/face-api` `^1.7.15` (`ssdMobilenetv1`, `faceLandmark68Net`, `faceRecognitionNet`). No link from `/dashboard/employees` to `/dashboard/employees/[id]/face`. |
| **Multiple Enrollment Samples** | `PARTIALLY IMPLEMENTED` | Captures 5 steps (`CAPTURE_STEPS`, lines 24-30) and computes arithmetic mean into one 128-d vector (`lines 178-182`). **No pose angle validation** (5 identical frames accepted), **no intra-sample consistency check** (two people can be averaged), and **no L2 re-normalization**. Captured images (`images[]`) are discarded on the server (`face_profile_images` table unused). |
| **Face Quality Checks** | `BROKEN` | Enrollment only checks full-frame `avgLuma < 45` (`face-registration.tsx:146`), ignoring org's `faceLightingThreshold` and `faceMinSize`. Zero blur/sharpness, bounding-box size, occlusion, or eyes-open checks. Kiosk punch has **zero** low-light check and runs `generateDescriptor` with default `minConfidence: 0.5`. |
| **Embedding Generation** | `IMPLEMENTED` (Client-side) | 128-d float vector generated in browser via `faceRecognitionNet` and sent over HTTPS JSON. |
| **Embedding Storage & Encryption** | `BROKEN (P0)` | Stored in **unencrypted plaintext `jsonb`** in `face_profiles.embedding` (`src/db/schema.ts:191`) and plaintext `localStorage` (`aura_kiosk_profiles`). Returned raw in `GET/POST /api/faces/register` and `GET /api/attendance/kiosk-sync`. Kiosk footer (`attendance/page.tsx:612`) falsely claims `"Biometric descriptor encrypted on-device"`. |
| **Face Matching Algorithm** | `BROKEN` | **3 conflicting implementations:** Online server (`authentication-stage.ts:35-44`) uses O(N) linear Euclidean scan over all org profiles; offline client (`attendance/page.tsx:113-126`) uses Euclidean with **inverted threshold**; dead legacy `attendance.service.ts` uses cosine similarity (and Settings UI still labels it `"Cosine"`). |
| **Confidence Thresholds** | `BROKEN (P0)` | Default `faceMatchThreshold = 0.6`. Server checks `distance <= (1 - 0.6) = 0.40` (`authentication-stage.ts:51`); offline client checks `distance <= 0.60` (`attendance/page.tsx:122`). `PersistStage:77` saves Euclidean distance as `confidenceScore`, causing `OperationsService:89` (`< 0.6`) to flag every valid match as `FACE_LOW_CONFIDENCE`. |
| **Multiple Face Detection** | `MISSING` | Uses `detectSingleFace()` everywhere (`face-registration.tsx:124`, `attendance/page.tsx:108,409`), never `detectAllFaces()`. Silently picks one face if multiple people are in frame. |
| **Duplicate Identity Detection** | `PARTIALLY IMPLEMENTED` | `register/route.ts:107-123` rejects `409` if Euclidean distance `< 0.45` against another employee in the same org. Bypassable by sending empty `descriptor: []` (missing `.length(128)` Zod check); doesn't filter out deleted/inactive employees. |
| **Liveness Detection & PAD** | `MISSING (P0)` | **Zero** blink detection, head-turn challenge-response, texture/depth/reflection analysis, or inter-frame motion check. Holding a printed photo or phone screen in front of the camera for 1.2s passes enrollment and punch. |
| **Photo/Video Replay Protection** | `MISSING (P0)` | Zero server-side descriptor replay cache, zero nonce/challenge-response, zero frame timestamp verification. A captured 128-d JSON array can be replayed indefinitely with fresh `clientEventId`s. |
| **Low-Light Handling** | `PARTIALLY IMPLEMENTED` | Basic `avgLuma < 45` only during enrollment; absent on kiosk punch. |
| **Camera Permission Failures** | `PARTIALLY IMPLEMENTED` | Kiosk handles `DENIED` and `UNAVAILABLE` with retry/PIN fallback (`attendance/page.tsx:274-281,704-731`). Enrollment merges camera and CDN model errors into one generic alert. |
| **Enrollment Renewal & Template Versioning** | `BROKEN` | Re-enrollment hard-deletes the previous profile (`register/route.ts:126-133`) and inserts hardcoded `version: 1` (`line 143`). No renewal policy or historical version tracking. |
| **Template Deletion & Offboarding** | `BROKEN (P1)` | `DELETE /api/faces/register` exists but has **no UI**. Soft-deleting an employee (`employee.repository.ts:132-144`) never deletes/deactivates `face_profiles`, and `findEmployeeProfiles` (`attendance-engine.repository.ts:29-37`) never filters `isActive`/`deletedAt`, leaving offboarded staff in the live matching pool! |
| **Model Version Tracking & Hosting** | `BROKEN (P1)` | Zero `modelVersion`/`algorithm` column. Models are loaded at runtime from an unpinned third-party GitHub Pages URL (`https://justadudewhohacks.github.io/face-api.js/models`, `next.config.ts:32`) with no SRI hash and no local `public/models/` copy (breaks airgapped/offline kiosks). |
| **Manual Fallback** | `PARTIALLY IMPLEMENTED` | Kiosk offers `"Use PIN"` online only, but PIN enrollment has no UI and numeric keypad rejects alphanumeric `employeeCode`. |
| **FAR / FRR** | `BROKEN / UNVERIFIED` | Zero empirical calibration or telemetry. Due to the `LOW_CONFIDENCE` → `ACCEPTED_WITH_WARNING` auth bypass, effective **FAR is 100%** whenever `employeeCode` is supplied; for pure 1:N identification without `employeeCode`, `distance <= 0.40` (vs standard `0.60` for ResNet-34) risks severe **FRR** in real lighting (physically `UNVERIFIED`). |

---

## 10. Employee Management Audit

### 10.1 Employee Lifecycle Coverage

| Capability | Status | Evidence & Gap |
|---|---|---|
| **Employee Registration (Basic CRUD)** | `PARTIALLY IMPLEMENTED` | `src/modules/employees/**`, `src/app/api/employees/**`, `src/app/dashboard/employees/**`. Broken `"none"` department bug (`employee-form.tsx:106,247`); no cross-tenant validation of `siteId`/`departmentId`; `leftJoin(faceProfiles)` duplicates rows when >1 profile exists (`employee.repository.ts:55-74`). |
| **Employee ID Auto-Generation** | `MISSING` | Manual `employeeCode` text entry only (`employee-form.tsx:171-179`). Global `.unique()` (`schema.ts:165`) breaks multi-tenancy! |
| **Personal Information** | `MISSING` | Only `name`, `governmentId`, `phone`, `email`, `enrollmentPhoto` (not in form). Missing DOB, gender, nationality, marital status, address, emergency contacts, dependents. |
| **Employment Information** | `PARTIALLY IMPLEMENTED` | Only `employeeCode`, `siteId`, `departmentId`, `designation` (free-text), `status`, `isActive`. Missing `userId` FK, hire/joining date, employment type, grade, work schedule, notice period. |
| **Departments** | `PARTIALLY IMPLEMENTED` | Flat table (`schema.ts:149-160`). Orphaned from sidebar (`dashboard/layout.tsx:11-21`); no unique `(orgId, name)`; soft-delete leaves dangling `employees.departmentId` contradicting UI warning (`departments/page.tsx:108`). |
| **Designations** | `PARTIALLY IMPLEMENTED` | Free-text `varchar(255)` only; no master table or grade mapping. |
| **Branches / Work Locations** | `PARTIALLY IMPLEMENTED` | Single `siteId` geofence record (`sites`). Missing branch address, timezone, holiday calendar, multi-site assignment. |
| **Reporting Managers** | `MISSING` | Zero `managerId` on `employees` or `departments`; no org chart. |
| **Employment Contracts** | `MISSING` | No contracts table, contract types (limited/unlimited/probation), or renewal tracking. |
| **Salary Profiles** | `BROKEN` | `salary_settings` exists, but overwrites in-place (`salary.repository.ts:55-70`), ignores effective dates, allows cross-tenant `employeeId` injection, and `/dashboard/payroll/salary` is a 404 dead link. |
| **Bank Details** | `MISSING` | No bank name, IBAN, account number, SWIFT/BIC, IFSC, or payment mode fields. |
| **Employee Documents & Expiry Reminders** | `MISSING` | No documents table, object storage, or passport/visa/Iqama/CPR/Emirates ID expiry alerts. |
| **Joining, Probation, Confirmation, Promotions, Transfers, Resignation, Termination, Final Settlement, Rejoining** | `MISSING` | Completely absent. Soft-deleted employees cannot rejoin with same `employeeCode`/`governmentId` due to global `.unique()`. |
| **Employee Status Management** | `BROKEN (P1)` | Dual unsynchronized columns (`status` vs `isActive`). Clicking "Disable" sets `isActive: false` (`employees/page.tsx:110`), while `EmployeeValidationStage:34` checks `status !== "active"` (disabled employee still punches!) and `PayrollEngine:45-50` checks only `isNull(deletedAt)` (resigned/inactive employee still gets paid!). |
| **Employee Self-Service (ESS)** | `MISSING` | No `employee` role in `rbac.ts`, no `users ↔ employees` link, no ESS portal. |
| **Bulk Import / Export** | `MISSING` | Listed as "Future Scope (V2)" in `src/modules/employees/README.md:28`. |
| **Employee History & Effective Dating** | `MISSING` | In-place updates overwrite fields without history tables or `before` audit snapshots (`employee.service.ts:113-120`). Historical employee state cannot be reconstructed. |

---

## 11. Leave Management Audit

### 11.1 Leave Capabilities Assessment

| Capability | Status | Code Evidence & Critical Defects |
|---|---|---|
| **Custom & Standard Leave Types** | `PARTIALLY IMPLEMENTED` | `leave_types` (`src/db/schema.ts:431-453`, `POST/GET /api/leave/types`, `GET/PATCH /api/leave/types/[id]`). No built-in GCC/India statutory templates (annual, sick, emergency, maternity, paternity, hajj, comp-off). No delete/archive API. `LeaveTypeRepository` never filters `isNull(deletedAt)` or `status === "ACTIVE"`. `LeavePolicyService.updateType` omits `AuditService.log()`. UI (`/dashboard/leave/types`) is **read-only**. |
| **Leave Balances & Ledger Model** | `BROKEN (P0)` | `leave_balances` (`schema.ts:455-475`) uses **mutable IEEE-754 `doublePrecision` counters** (`allocatedDays`, `usedDays`, `pendingDays`) with **zero transaction/ledger table**. `Math.max(0, ...)` clamps (`leave.service.ts:124,170,214,216`) silently mask accounting drift. Auto-created balances default to `allocatedDays: 0` instead of `leaveType.annualAllowance`. `/dashboard/leave/balances` is a 13-line stub. |
| **Available Balance & Carry-Forward Math** | `BROKEN (P1)` | `allocatedDays + maxCarryForward - usedDays - pendingDays` (`leave.service.ts:63`, `leave-balance.service.ts:10`, `dashboard/leave/page.tsx:99`) unconditionally grants every employee `maxCarryForward` even when `carryForwardAllowed === false` or carried days = 0. `dashboard/leave/page.tsx:28` forgets `- pendingDays`. |
| **Opening Balances, Accrual, Carry-Forward Job, Expiry, Encashment** | `MISSING` | Zero APIs, jobs, or UI. Permission `leave.manage_balances` (`src/lib/rbac.ts:41`) is unused anywhere. |
| **Request Submission & Day Calculation** | `BROKEN (P0)` | `POST /api/leave/requests` & `LeaveService.submitRequest` (`leave.service.ts:15-105`): (1) **Never verifies `employeeId` belongs to `organizationId`** (P0 cross-tenant injection). (2) Blindly trusts client-supplied `requestedDays` (caller can submit 365 calendar days with `requestedDays: 0.01`, bypassing balance limits while payroll counts 365 days!). (3) `requiresAttachment` is ignored. (4) `requiresApproval: false` still creates `"PENDING"` and skips balance check. (5) Cross-year requests charge all days to `startDate` year. (6) No Create Request UI exists anywhere. |
| **Half-Day / Hourly Leave, Weekends & Holidays** | `MISSING` | No half-day AM/PM or hourly fields; no weekend/holiday exclusion calendar. `getBatchPayrollSummaries` (`leave.service.ts:309-310`) counts raw calendar days, converting a 0.5-day leave into 1 full day and counting weekends as leave. |
| **Overlapping Requests** | `PARTIALLY IMPLEMENTED` | `LeaveRequestRepository.findOverlappingApproved` (`leave-request.repository.ts:75-89`) checks `PENDING`/`APPROVED` overlaps, but executes outside any DB transaction/lock, allowing concurrent submissions to bypass the check. |
| **Cancellation** | `BROKEN (P1)` | `LeaveService.cancelRequest` (`leave.service.ts:199-242`) never populates `cancelledAt` or `cancelledBy` despite schema columns existing (`schema.ts:494-495`), and permits cancelling past `APPROVED` leave even after payroll is `PAID`/`LOCKED`. |
| **Attachments, Calendar, Team Availability** | `MISSING` | `attachmentUrl` is an unvalidated raw string with no upload endpoint or URL-scheme validation; zero calendar or team availability UI/API. |
| **Transaction Safety** | `BROKEN (P0)` | Zero `db.transaction()` blocks (`leave.service.ts:69-92,123-141,169-182,219-230`). Every transition mutates `leave_balances` **before** updating `leave_requests`; a `409 CONCURRENCY_CONFLICT` on step 2 leaves balances permanently out of sync. |
| **Payroll Integration** | `BROKEN (P0)` | `PayrollEngine.executeCalculationPipeline` (`payroll-engine.ts:196`) ignores `leave.unpaidLeaveDays`, paying full salary for approved unpaid leave. `GET /api/leave/payroll-summary` (`payroll-summary/route.ts:19,32-33`) checks `leave.read` (accessible to `viewer`) and lacks date/UUID validation. |

---

## 12. Approval Workflow Audit

| Workflow Area | Status | Code Evidence & Findings |
|---|---|---|
| **Leave Requests Approval** | `PARTIALLY IMPLEMENTED` | Hardcoded single-step permission (`leave.approve` / `leave.reject` granted to `super_admin`, `admin`, `manager` in `src/lib/rbac.ts:97-98,143-144,175-176`). `dashboard/leave/requests/page.tsx:30` hardcodes rejection reason `"Rejected by admin"` without a modal. |
| **Attendance Corrections** | `PARTIALLY IMPLEMENTED` | Direct immediate mutation by `attendance.adjust` (`admin`/`super_admin`) via `POST /api/attendance/adjust` & `POST /api/operations/[id]/resolve`. No employee submission or approval workflow. |
| **Payroll Approval** | `PARTIALLY IMPLEMENTED` | Single-step `REVIEW → APPROVED` via `POST /api/payroll/runs/[id]/approve` (`payroll.approve`). No reject/send-back to `DRAFT` flow. |
| **Overtime / Shift Swaps / Employee Requests / Profile Changes** | `MISSING` | No approval workflows, tables, or UIs exist. Overtime is auto-computed without approval. |
| **Configurable Multi-Level Approvers (Manager → Dept → HR)** | `MISSING` | Zero approval rule tables, zero reporting-manager or department-head routing. Completely hardcoded to flat RBAC roles. |
| **Delegation, Escalations, Approval History & Notifications** | `MISSING` | Zero delegation/proxy approver support, zero SLA escalations, zero approval-step history table (only single `approvedBy`/`rejectedBy` columns on `leave_requests`), zero notifications. |
| **Self-Approval Prevention & Maker-Checker Separation** | `MISSING (P0)` | Neither `LeaveService.approveRequest` (`leave.service.ts:110-154`, where `submitRequest` doesn't even save `createdBy`) nor `PayrollService.approveRun` (`payroll.service.ts:74-96`) checks `approverId !== createdBy`. A single admin can configure salaries, create/calculate a payroll run, approve their own run, mark it paid, and lock it. |

---

## 13. Shift and Workforce Scheduling Audit

**Verdict: COMPLETELY MISSING (`0%` implemented as a scheduling module).**

Inspected `src/db/schema.ts` and all 22 services:
- **Zero tables** exist for `shifts`, `shift_templates`, `shift_groups`, `rotation_patterns`, `shift_assignments`, `schedules`, `rosters`, `shift_swaps`, `breaks`, `weekly_offs`, or `public_holidays`.
- The **only** schedule-like fields in the entire database are:
  1. `organizations.lateAfterTime` (default `"09:15"`) and `organizations.gracePeriodMinutes` (default `15`) (`src/db/schema.ts:54-55`), checked globally by `ShiftStage` (`src/modules/attendance-engine/stages/shift-stage.ts:27-51`).
  2. `salary_settings.workingDaysPerPeriod` (default `22`) and `workingHoursPerDay` (default `8`) (`schema.ts:568-569`), which `AttendanceEngine` and `AttendanceSummaryService` completely ignore (`attendance-summary.service.ts:86` hardcodes `8` hours/day).
  3. Hardcoded `"17:00"` UTC sign-out suggestion in `src/app/dashboard/operations/operations-client.tsx:322,495`.
- Consequently, overnight shifts, rotating rosters, split shifts, flexible schedules, multi-station/multi-branch assignments, shift swaps, replacement assignments, leave-aware scheduling, staffing requirements, conflict detection, minimum rest validation, schedule publishing, and attendance-vs-schedule reconciliation are all **MISSING**.

---

## 14. Payroll Management Audit

### 14.1 Salary Components Matrix

| Component | Status | Evidence & Finding |
|---|---|---|
| **Basic Salary** | `IMPLEMENTED` (within engine) | `salary_settings.basicSalary` (`schema.ts:566`), added in `payroll-engine.ts:226`. |
| **Fixed Allowances** | `PARTIALLY IMPLEMENTED` | `salary_settings.fixedAllowances` JSONB (`payroll-engine.ts:211-216`). Stored `taxable` boolean is never evaluated. |
| **Fixed Deductions** | `PARTIALLY IMPLEMENTED` | `salary_settings.fixedDeductions` JSONB (`payroll-engine.ts:218-223`). Stored `taxable` boolean is never evaluated. |
| **Overtime** | `BROKEN (P1)` | `overtimeRate * overtimeHours` (`payroll-engine.ts:204-209`), but `AttendanceSummaryService:84-89` hardcodes `presentDays * 8` (ignoring `workingHoursPerDay`), nets across the whole period (10h + 6h = 0 OT), and has no 1.25x/1.5x/2x/holiday multipliers. |
| **Absence Deductions** | `BROKEN (P0)` | `unpaidDays = Math.max(0, absentDays - paidLeaveDays)` (`payroll-engine.ts:196`) **ignores `unpaidLeaveDays` and unlogged workdays**. Intermediate rounding of `dailyRate` to 2 decimals causes drift (`1000/30 = 33.33 → 33.33*30 = 999.90`). |
| **Variable Components, Bonuses, Loans, Advances, Late Deductions, Arrears, Final Settlement (EOSB), Pro-Rata, Statutory Tax/Social Security** | `MISSING` | Not implemented anywhere in schema, engine, APIs, or UI. `attendanceWarningDays` and `missingCheckoutDays` computed by `AttendanceSummaryService` are ignored by `PayrollEngine`. |

### 14.2 Payroll Operations & State Machine Defects

1. **Gross / Deduction / Net Accounting Mismatch (P0):**
   - `payroll-engine.ts:226-236`: `grossPay = basic + allowances + overtime - unpaidAbsenceAmount`, then `netPay = grossPay - deductionAmount`.
   - `payroll-engine.ts:158-163`: `run.deductionTotal += deductionAmount + unpaidAbsenceAmount`. Because `grossPay` already subtracted `unpaidAbsenceAmount`, **`run.grossTotal - run.deductionTotal ≠ run.netTotal`** whenever `unpaidAbsenceAmount > 0`.
   - `payroll.service.ts:166`: `payslips.totalDeductions = item.deductionAmount` (omits `unpaidAbsenceAmount`), yet `src/app/dashboard/payroll/payslips/[employeeId]/page.tsx:155-170` renders both `Standard Deductions` and `Unpaid Absences` above `Total Deductions` — the rendered payslip math visibly fails to sum!
2. **Inactive / Resigned Employees Paid (P0):** `payroll-engine.ts:45-50` queries `employees` filtering only `isNull(e.deletedAt)` (omitting `eq(e.status, "active")` and `eq(e.isActive, true)`). Resigned or inactive employees with active `salary_settings` are included in payroll runs.
3. **BHD / KWD / OMR 3-Decimal Currency Failure (P0):**
   - `MoneyService` (`src/modules/payroll/services/money.service.ts:7,22`) hardcodes `SCALE = BigInt(100)` and regex `/^\d+(\.\d{1,2})?$/`, throwing `Invalid money format` on any 3-decimal amount (e.g., `"125.500"` BHD).
   - `validators.ts:5,11,19-22` reject >2 decimal places.
   - `src/db/schema.ts:566-673` defines all monetary columns as `numeric(14, 2)`.
   - `INR` (2-decimal) math works at DB/BigInt level, **but UI hardcodes `$` across `dashboard/payroll/page.tsx:94-102`, `runs/[id]/page.tsx:90-224`, and `payslips/page.tsx:70-73`**, and `payroll.service.ts:155` defaults missing currency to `"USD"`.
   - `payroll-engine.ts:154-163` blindly sums mixed-currency employees into single run totals.
4. **Payslip Number Collision After Permanent Lock (P0):**
   - `PayrollService.lockRun` (`src/modules/payroll/services/payroll.service.ts:139-173`) updates `payroll_runs` and `payroll_periods` to `LOCKED` **first** (no DB transaction!), then generates `payslipNumber = PS-${yearMonth}-${seq}` (`line 149`, omitting `runId` despite the comment on line 148). Any 2nd payroll run in the same `YYYYMM` (bi-weekly, weekly, off-cycle) crashes on `unique(organizationId, payslipNumber)` (`schema.ts:686`), leaving the run permanently `LOCKED` with **zero payslips**!
5. **Salary Revisions Destroy History & Effective Dates Ignored (P1):**
   - `SalaryRepository.upsertSalary` (`salary.repository.ts:55-70`) updates the single `ACTIVE` row in-place. `PayrollEngine:33-38` ignores `effectiveFrom`/`effectiveTo`. Historical payroll is **not reproducible**.
6. **Zero Transactions & Unchecked Optimistic Locking (P0):**
   - Zero `db.transaction()` calls across `PayrollEngine` and `PayrollService`.
   - `PayrollRunRepository.updateStatus` and `PayrollPeriodRepository.updateStatus` return `undefined` on version conflict, and **zero callers check the return value** (`payroll-engine.ts:28,177,185`, `payroll.service.ts:79,84,106,110,139,142`), allowing silent concurrent overwrites.
7. **Broken Duplicate Prevention & Cascade Destruction (P1):**
   - `payroll_runs` has no unique constraint on `payrollPeriodId`; `payroll_items` has no unique `(payrollRunId, employeeId)`; `payslips` has no unique `(payrollRunId, employeeId)`; `salary_settings` has no unique active row per employee.
   - `PayrollService.createRun` (`payroll.service.ts:41-44`) erroneously returns an existing `CANCELLED` run instead of creating a fresh run.
   - `schema.ts:635-636,666` sets `onDelete: "cascade"` on `payroll_items.employeeId`, `payroll_items.salarySettingId`, and `payslips.employeeId` — deleting an employee or salary profile destroys locked historical payslips!
   - `payslips/[employeeId]/page.tsx:81-94` reads live mutable employee metadata instead of snapshot fields.
8. **Broken UI Links, Permission Bypass & Missing Audit Logs (P1):**
   - Dead 404 links: `/dashboard/payroll/salary` (`dashboard/payroll/page.tsx:124`) and `/dashboard/payroll/periods/new` (`page.tsx:28`).
   - `RunDetailsClient.tsx:99-107` shows `"Recalculate"` in `REVIEW` state, but `payroll-engine.ts:20-22` rejects `REVIEW` with HTTP 400!
   - `lockRunAction` (`src/app/dashboard/payroll/runs/[id]/actions.ts:30-42`) checks only `payroll.lock` yet silently calls `payRun` without checking `payroll.pay`, and validates no UUIDs.
   - `runs/[id]/page.tsx:135` compares string `item.overtimeHours > "20"` lexicographically (`"3.00" > "20"` is `true`!).
   - `PayrollEngine.calculateRun` writes **zero `AuditService.log()` entries**; `approveRun` and `payRun` log empty `details: {}`.
   - Missing: Dry-run previews, reversals, PDF/bulk payslips, bank payment files (WPS/SIF/NEFT/ACH), per-employee payment tracking, GL exports, cost-center reporting.

---

## 15. Multi-Tenant Architecture and Security Audit (P0 Audit Area)

### 15.1 Cross-Tenant Access Verification Matrix (Org A → Org B)

| Target Resource (Org B) | Can Org A Access or Modify? | Severity | Code-Level Evidence |
|---|---|---|---|
| **Leave Requests & Joined Employee PII** | **YES — FULL CROSS-TENANT READ BREACH** | **P0** | `LeaveRequestRepository.list()` (`src/modules/leave/repository/leave-request.repository.ts:56-70`) calls `.where()` sequentially in Drizzle, **overwriting** `eq(leaveRequests.organizationId, organizationId)` whenever `status`, `employeeId`, `startDate`, or `endDate` is provided. Triggered automatically on `/dashboard/leave` (`page.tsx:17`) and `GET /api/leave/requests?status=...`. Leaks full `employees` row (`governmentId`, `phone`, `email`, `enrollmentPhoto`). |
| **Leave Submission & Balances** | **YES — CROSS-TENANT EMPLOYEE INJECTION** | **P0** | `LeaveService.submitRequest()` (`src/modules/leave/service/leave.service.ts:15-105`) validates `leaveTypeId` ownership but **never checks `employeeId` belongs to `organizationId`**, creating leave requests & balances in Org A pointing to Org B's employee. |
| **Payroll Salary Settings** | **YES — CROSS-TENANT EMPLOYEE INJECTION & ENUMERATION** | **P0** | `POST /api/payroll/salary` → `SalaryService.configureSalary` (`salary.service.ts:10-47`) → `SalaryRepository.upsertSalary` never verifies `employeeId` belongs to `organizationId`. |
| **Employees (FKs & Global Uniques)** | **PARTIAL — CROSS-TENANT FK INJECTION + GLOBAL UNIQUE PROBE/DoS** | **P1** | `EmployeeService.create/update` never checks `siteId`/`departmentId` belong to `organizationId`. `employees.employeeCode` & `employees.governmentId` (`schema.ts:165-166`) are globally `.unique()`, letting Org A probe/block Org B's codes & government IDs. |
| **Biometric Templates & Kiosk Sync** | **YES (via Global Key) / EXCESSIVE EXPOSURE (via Viewer)** | **P0** | Single global `KIOSK_PROVISIONING_KEY` (`api/attendance/kiosk-sync/route.ts:10-19,43-90`) allows downloading plaintext 128-d face embeddings & minting 12h tokens for **any** org via `?organizationId=`/`?org=`. Any authenticated `viewer` can dump all org embeddings. |
| **Sites** | **YES (Platform User Outside Support Mode)** | **P1** | `GET /api/sites` (`api/sites/route.ts:21-34`) lets a platform user with `tenantId === null` query `?organizationId=` or `?org=` for any tenant without entering Support Mode or generating audit logs. |
| **Attendance Logs / Payroll Runs / Payslips / Reports / Settings** | **Blocked at primary query level** (with join defense-in-depth gaps & RBAC escalation inside same tenant) | P2 | Primary `WHERE` predicates filter by session `organizationId`/`tenantId`. However, `system_settings.key` (`schema.ts:330`) is globally unique, `persist-stage.ts:110`, `adjust/route.ts:172`, `operations.service.ts:218`, `pin/route.ts:83`, and `leave-balance.repository.ts:79` omit `organizationId` from `UPDATE ... WHERE` clauses, and `public/sw.js` leaks cached Org A responses to Org B on shared browsers/kiosks. |

### 15.2 Authentication, Session, RBAC & Application Security Findings

1. **Stateless JWT Without Revocation (`src/lib/auth.ts:24-99`):**
   - `logoutSession()` only clears the browser cookie; `sessions` table (`schema.ts:338-349`) is never written or queried. Stolen JWTs remain valid for 24h after logout, password reset, role demotion, or user deletion.
   - `POST /api/auth/login` (`api/auth/login/route.ts:39-90`) and `GET /api/auth/me` (`api/auth/me/route.ts:15-24`) **never check `users.deletedAt`** or `organizations.deletedAt`. Soft-deleted admins can still log in and operate!
   - `enterSupportSession()` (`src/lib/auth.ts:184-202`) sets a 2-hour cookie `expires`, **but calls `encrypt(payload)` which hardcodes JWT `exp` to `"24h"` (`line 28`)** — replaying the JWT extends Support Mode to 24 hours.
   - `POST /api/attendance/punch` (`punch/route.ts:53-57`) verifies `kioskToken` using `decrypt()` (same `JWT_SECRET` as user sessions) without asserting `payload.type === "kiosk"`.
   - `MFA`: **Missing** completely.
2. **RBAC Privilege Escalations (`src/lib/rbac.ts` & API routes):**
   - `GET /api/reports/export` (`export/route.ts:43-45`) checks only `report.export` → `manager` (who lacks `payroll.export`, `payroll.salary.read`, `payroll.payslip.read`) can export all employee salaries and payslips.
   - `GET /api/payroll/salary/[employeeId]` (`salary/[employeeId]/route.ts:14`) & `GET /api/payroll/runs/[id]/payslips` (`payslips/route.ts:14`) check `payroll.read` instead of `payroll.salary.read` / `payroll.payslip.read` → `manager` can read all salaries & payslips.
   - `lockRunAction` (`actions.ts:30-42`) invokes `payRun` without checking `payroll.pay`.
   - `GET /api/attendance/kiosk-sync` has **no** `PermissionService` check → `viewer` downloads all biometric embeddings.
   - `GET /api/leave/payroll-summary` (`payroll-summary/route.ts:19`) checks `leave.read` → `viewer` accesses payroll summaries.
   - `GET /api/admins` (`api/admins/route.ts:51-55`) returns all users across all tenants if called by a platform user outside Support Mode.
3. **Service Worker Cache Poisoning / PII Leak (`public/sw.js:14-25`, P0):** Caches **all** `GET` requests including authenticated `/api/*` endpoints (payroll, employees, biometric sync) into unencrypted Cache Storage with no logout clearing.
4. **Secret Management & Sensitive Data Exposure:**
   - `organizations.smtpSettings.pass` (`api/settings/route.ts:146-152`) stored in **plaintext JSONB** in DB.
   - `users.resetPasswordToken` (`auth.service.ts:105`) and `userInvitations.token` (`invitation.service.ts:26`) stored in **plaintext** in DB (should be SHA-256 hashed).
   - `face_profiles.embedding` stored in **plaintext JSONB** and returned raw in API responses; `kioskToken` passed in URL query string `?kioskToken=` (`attendance/page.tsx:297`).
   - `GET /api/health` (`health/route.ts:22`) exposes raw `error.message` publicly on 503; 7+ API routes return raw Drizzle/Postgres `error.message` strings on bad input.
   - `src/db/seed.ts:165,183` contains hardcoded weak demo credentials (do not run in production; protect against accidental invocation).
5. **Rate Limiting, CSRF, XSS, Injection & File Upload:**
   - **Rate Limiting:** `src/lib/rate-limit.ts` uses an **in-memory `Map`** (ineffective on multi-instance serverless, resets on cold start), trusts spoofable `x-forwarded-for`, is **missing** on `/api/auth/signup`, `/api/auth/reset-password`, `/api/auth/accept-invite`, `/api/attendance/sync`, and `/api/reports/export`, and throttles `/api/attendance/punch` at only **10 req/min/IP** (breaks shared office kiosks during shift start).
   - **CSRF:** Relies only on `SameSite=Lax` cookies; no Origin/Referer validation or CSRF token on state-changing routes.
   - **XSS / CSP:** `next.config.ts:28` allows `script-src 'self' 'unsafe-inline' 'unsafe-eval'` (weakens CSP); no `dangerouslySetInnerHTML` found in application code, which is good.
   - **SQL Injection:** Drizzle parameterized queries are used consistently (no string-interpolated raw SQL found).
   - **CSV Formula Injection & HTTP Header Injection:** `api/reports/export/route.ts:10-21,295` bypassable via leading space/newline before `=+-@`, and interpolates unsanitized `startDate`/`endDate` into `Content-Disposition`.
   - **File Upload Security:** `onboarding/page.tsx:114-122` accepts arbitrary files via `FileReader.readAsDataURL()` with no size/MIME validation; `attachmentUrl` in leave requests has no URL scheme check (allows `javascript:` or arbitrary external links).

---

## 16. GCC and South India Localization Readiness

**Overall Readiness: ~5% (Architecturally unprepared — requires dedicated localization and statutory compliance layers).**

### 16.1 Localization & Regional UX Readiness

| Dimension | Target Requirement | Current State in Repo | Gap & Evidence |
|---|---|---|---|
| **Languages** | English, Arabic (`ar`), Tamil (`ta`), Malayalam (`ml`), Kannada (`kn`), Telugu (`te`) | **English only (100% hardcoded)** | Zero i18n library in `package.json`. `organizations.language` (`schema.ts:34`) is never exposed in UI or read anywhere. |
| **Arabic RTL Support** | `dir="rtl"`, logical CSS (`ms-*`, `me-*`, `start-*`, `end-*`), mirrored layouts | **MISSING** | `src/app/layout.tsx:18` hardcodes `<html lang="en">`. Physical directional utilities (`left-0`, `border-r`, `-translate-x-full`, `right-6`, `right-0`, `pl-9`, `text-left`) hardcoded across `app-shell.tsx`, `user-menu.tsx`, and dashboard pages. |
| **Typography** | Arabic + Indic script web fonts | **MISSING** | `globals.css:8-9` lists only `"Inter"` with no web font loader and no Arabic/Tamil/Malayalam/Kannada/Telugu font stacks. |
| **Time Zones** | `Asia/Bahrain`, `Asia/Riyadh`, `Asia/Dubai`, `Asia/Qatar`, `Asia/Kuwait`, `Asia/Muscat`, `Asia/Kolkata` | **BROKEN** | `src/utils/index.ts:74-76` (`toDateString`) uses UTC; `dashboard/page.tsx:81,363` and `reports/export/route.ts:101,281` use server TZ/locale; `onboarding/page.tsx:315-321` omits `Asia/Kolkata`, `Asia/Qatar`, `Asia/Kuwait`, `Asia/Muscat`; Settings timezone is an unvalidated text box. |
| **Date & Number Formats** | Org-configurable date format, Indian lakh/crore (`en-IN`), Arabic-Indic numerals option | **BROKEN** | `organizations.dateFormat` is silently stripped by `PUT /api/settings` (`api/settings/route.ts:13-40`) and never read. Zero `Intl.NumberFormat` currency/locale formatting. |
| **Currency Precision** | **BHD / KWD / OMR (3 decimals)**, **SAR / AED / QAR / INR (2 decimals)** | **BROKEN (P0)** | `MoneyService` (`SCALE = 100`, regex `\d{1,2}`) and `schema.ts` (`numeric(14,2)`) crash/truncate 3-decimal GCC currencies! UI hardcodes `$` everywhere. |
| **Regional Calendars** | Hijri (Umm al-Qura) option, Ramadan reduced hours, country/state public holidays | **MISSING** | Zero calendar, holiday, or Ramadan schedule support. |

### 16.2 Country-Specific Policy & Statutory Compliance Assessment

**Critical Architectural Principle:** GCC countries and Indian states have **distinct, non-interchangeable** labor and payroll laws. The current codebase hardcodes a single simplistic model (no country profile table, no statutory rule engine). The following require **independent country/state policy plugins + external local legal validation** before selling in each market:

- **GCC Markets (Bahrain, Saudi Arabia, UAE, Qatar, Kuwait, Oman):**
  - *Distinct Workweeks:* Fri–Sat (Saudi Arabia, Bahrain, Kuwait, Oman, Qatar) vs. Sat–Sun (UAE public/many private sectors) vs. 6-day schedules.
  - *Working Hours & Ramadan:* Distinct statutory max hours/week (e.g., 48h standard, 36h/6h-day during Ramadan for Muslim workers in multiple GCC jurisdictions—exact applicability varies by country).
  - *Overtime Multipliers:* Country-specific day vs. night vs. rest-day vs. public-holiday multipliers.
  - *Social Insurance & Contributions:* Distinct national vs. expatriate rules — e.g., **Bahrain SIO**, **Saudi GOSI**, **UAE GPSSA / DEWS / ILOE**, **Qatar GRSIA**, **Kuwait PIFSS**, **Oman SPF**.
  - *End-of-Service Benefit (EOSB / Gratuity):* Distinct tenure tiers, resignation vs. termination formulas, and salary bases per GCC country.
  - *Wage Protection System (WPS):* Country-specific bank SIF file schemas (e.g., UAE Central Bank SIF, Saudi Mudad/WPS, Qatar WPS, Bahrain/Oman/Kuwait bank formats).
  - *Employee Identity & Compliance Documents:* CPR (Bahrain), Iqama/Muqeem (KSA), Emirates ID/Labor Card (UAE), QID (Qatar), Civil ID (Kuwait/Oman), passport/visa/health-card expiry tracking.
- **South India Markets (Tamil Nadu, Kerala, Karnataka, Andhra Pradesh, Telangana):**
  - *Central Statutory Deductions:* **EPF** (Employee & Employer Provident Fund + EPS/EDLI), **ESIC** (wage-ceiling based health insurance), **TDS** (Income Tax old vs. new regime slabs, declarations, Form 16), **Payment of Gratuity Act**, **Payment of Bonus Act**.
  - *State-Specific Variations (Cannot Be Hardcoded as "India"):*
    - **Professional Tax (PT):** Different slabs, filing frequencies, and gender/salary exemptions across **Tamil Nadu** (half-yearly municipal slabs), **Kerala** (half-yearly local body slabs), **Karnataka** (monthly), **Andhra Pradesh** (monthly), and **Telangana** (monthly).
    - **Labour Welfare Fund (LWF):** Different applicability, rates, and collection cycles per state (TN, KL, KA, AP, TS).
    - **Shops & Establishments Acts & Public Holidays:** State-specific leave carry-forward caps, mandatory state holidays (Pongal, Onam, Kannada Rajyotsava, Ugadi, etc.), and spread-over/overtime limits.
  - *Identity Documents:* Aadhaar, PAN, UAN, ESIC IP Number, IFSC bank details.

**Verdict on Core Architecture Extensibility:** The existing modular `src/modules/` folder layout can accommodate a pluggable `CountryPolicyEngine` + `organization_locale_settings` + `work_calendars` + `statutory_rules` design **without rewriting the entire application**, provided database precision (`numeric(18,4)` or integer minor units + currency scale), transaction support (`neon-serverless` Pool/WebSocket), and multi-tenant unique constraints are fixed first.

---

## 17. Database and Data Integrity Audit

### 17.1 Schema Overview (26 Tables, 15 Migrations)

Migrations `0000_cloudy_marrow.sql` through `0014_careless_madame_web.sql` match `drizzle/meta/_journal.json` (version 7, PostgreSQL dialect) and reflect the current `src/db/schema.ts` definition (note: live Neon DB parity is `UNVERIFIED` because live DB was not modified/probed per audit rules).

### 17.2 Critical Schema & Integrity Findings

1. **No ACID Transactions (`src/db/index.ts:1-17`, P0):** Uses `drizzle-orm/neon-http` (HTTP stateless queries). Zero `.transaction()` calls exist across `src/`. Multi-table mutations (`LeaveService`, `PayrollEngine`, `PayrollService`, `persistPunchTransaction`, `signup`, `accept-invite`) are non-atomic.
2. **Global Unique Constraints Breaking Multi-Tenancy (`src/db/schema.ts:165-166,330`, P0):**
   - `employees.employee_code` (`UNIQUE(employee_code)`) — must be partial composite unique `(organization_id, employee_code) WHERE deleted_at IS NULL`.
   - `employees.government_id` (`UNIQUE(government_id)`) — must be partial composite unique `(organization_id, government_id) WHERE deleted_at IS NULL`.
   - `system_settings.key` (`UNIQUE(key)`) — must be composite unique `(organization_id, key)`.
3. **Monetary Scale Truncates GCC Currencies (`schema.ts:566-673`, P0):** All 17 monetary columns across `salary_settings`, `payroll_runs`, `payroll_items`, and `payslips` use `numeric(14, 2)`. Must support 3-decimal currencies (`BHD`, `KWD`, `OMR`) via `numeric(18, 4)` or minor-unit `bigint` + currency metadata.
4. **Nullable `organization_id` on 10 Tenant Tables (`schema.ts:118,132,164,189,203,231,300,315,329,353`, P1):** `projects`, `sites`, `employees`, `face_profiles`, `face_profile_images`, `attendance_logs`, `attendance_adjustments`, `audit_logs`, `system_settings`, and `subscriptions` permit `NULL` `organization_id`.
5. **Destructive `ON DELETE CASCADE` on Historical Financial/Attendance Records (`schema.ts:232,635-636,666-667`, P1):** Deleting an employee or `salary_settings` row cascades and permanently deletes `attendance_logs`, `payroll_items`, and locked `payslips`! Financial and attendance tables must use `ON DELETE RESTRICT`.
6. **Missing Unique Constraints Causing Duplicates (`schema.ts:149,560,608,631,662`, P1):**
   - Missing `UNIQUE(organization_id, name)` on `departments` (where `deleted_at IS NULL`).
   - Missing `UNIQUE(payroll_period_id)` (active) on `payroll_runs`.
   - Missing `UNIQUE(payroll_run_id, employee_id)` on `payroll_items` and `payslips`.
   - Missing unique active `salary_settings` per `(organization_id, employee_id)`.
7. **Zero SQL `CHECK` Constraints (P2):** No DB-level guards for `period_end >= period_start`, `end_date >= start_date`, `radius > 0`, `basic_salary >= 0`, `used_days >= 0`, `pending_days >= 0`.
8. **Missing Composite Indexes & Query Amplification (P2):**
   - `attendance_logs` lacks `(organization_id, date)` and `(organization_id, created_at)` indexes (hurts `/api/attendance`, `/api/admin/tenants` correlated subquery, and payroll batch scans).
   - `employees` lacks `(organization_id, status, is_active)` index.
   - `face_profiles` lacks `(organization_id, is_active)` index.
   - `PayrollEngine` runs `AttendanceSummaryService` and `LeaveService` batch queries inside a 50-employee chunk loop, scanning **all org logs/leaves per chunk** (O(N/50) full-org table scans).
   - `GET /api/admin/tenants` executes a correlated `MAX(created_at)` subquery against `attendance_logs` per organization.
9. **Dead/Redundant Schema & Type Drift (P2):**
   - 6 unused/dead tables: `sessions`, `login_history`, `face_profile_images`, `projects`, `subscriptions`, `system_settings`.
   - Redundant columns: `employees.department` (varchar) vs `employees.departmentId` (uuid); `employees.status` vs `employees.isActive`; unused exported `auditColumns` helper (`schema.ts:6-15`).
   - Type drift: `src/types/index.ts:2` & `src/constants/index.ts:9` omit `"suspended"` from `EmployeeStatus`; `src/constants/index.ts:8` omits `"manager"` & `"viewer"` from `USER_ROLES`; `leave_balances` uses `doublePrecision` floats instead of `numeric`.
10. **Repository Pattern Bypass Inventory:** **24 of 60 API routes** and **6 UI pages/layouts** import `@/db` directly (see Section 18 & 19).

---

## 18. API and Backend Architecture Audit

### 18.1 API Surface Overview
- **Total API Routes:** 60 route files under `src/app/api/**` (no versioning prefix such as `/api/v1/`).
- **Direct DB Access in Route Handlers (24/60 = 40% violation of `AGENTS.md`):**
  - `api/admin/{audit,features,tenants,tenants/[id],tenants/[id]/enter,users}/route.ts` (6)
  - `api/admins/{route,[id]/route}.ts` (2)
  - `api/attendance/{route,adjust/route,kiosk-sync/route}.ts` (3)
  - `api/audit-logs/route.ts` (1)
  - `api/auth/{accept-invite,login,me,signup}/route.ts` (4)
  - `api/employees/[id]/pin/route.ts` (1)
  - `api/faces/register/route.ts` (1)
  - `api/health/route.ts` (1)
  - `api/payroll/periods/route.ts` (1)
  - `api/reports/{export,generate}/route.ts` (2)
  - `api/settings/route.ts` (1)
  - `api/sites/route.ts` (1)
- **Additional Repository Bypasses in Services/Engine:** `PayrollEngine` (`payroll-engine.ts:33-50`), `LeaveService` (`leave.service.ts:92,267,399`), `OperationsService` (`operations.service.ts:37-238`), `PersistStage` (`persist-stage.ts:65-112`), `AuthenticationService` (`authentication.service.ts:61-92`), `AttendanceSummaryService` (`attendance-summary.service.ts:28-34,102-109`).

### 18.2 Cross-Cutting Backend Defects
- **Response Format Inconsistency:** Mix of `createApiResponse` (`{ success, requestId, message, data, meta, errors }`), custom `{ success, message, data, meta: null, errors }` (`signup`, `accept-invite`, `reset-password`), `{ error }` (`auth/me`, `payroll/periods`, `payroll/salary`, `enter/exit`), and raw arrays/objects (`reports/generate`, `health`, `version`). This directly caused multiple frontend parsing crashes (`audit-logs/page.tsx`, `dashboard/attendance/page.tsx`, `onboarding/page.tsx`, `face-registration.tsx`).
- **Missing Input Validation & Raw Error Leakage:** `employees/**`, `departments/**`, `sites/[id]`, `leave/requests`, `leave/types`, `leave/payroll-summary`, `reports/export`, `attendance/sync`, and `admin/features` omit `isValidUuid`, `parseJsonBody`, Zod schemas, or `handleApiError`, leaking raw Drizzle/Postgres errors and returning incorrect HTTP status codes.
- **Pagination, Filtering & Sorting:** Absent on `/api/employees`, `/api/departments`, `/api/sites`, `/api/admins`, `/api/admin/tenants`, `/api/admin/users`, `/api/admin/audit`, `/api/leave/requests`, `/api/leave/types`, `/api/payroll/periods`, `/api/reports/export`, `/api/reports/generate`. Where `limit` exists (`/api/attendance`, `/api/audit-logs`), there is **no upper-bound clamp or `NaN` guard** (`?limit=9999999` DoS).
- **Idempotency:** Implemented only on `POST /api/attendance/punch` & `sync` (`clientEventId`). Missing on `POST /api/payroll/runs/[id]/calculate`, `/approve`, `/pay`, `/lock`, `POST /api/leave/requests`, and `POST /api/auth/signup`.
- **Unawaited Audit Logs:** `department.service.ts:36,64,82`, `api/auth/signup/route.ts:94`, `api/auth/accept-invite/route.ts:84` use `void AuditService.log(...)`, which can be terminated prematurely in serverless functions before completing the HTTP DB insert.

---

## 19. Frontend and UI/UX Audit

### 19.1 Page-by-Page Verification Summary

| Area / Route | Status | Concrete Evidence & Issues |
|---|---|---|
| **Employee Dashboard / ESS** | `MISSING` | No employee portal or role exists. |
| **Tenant Dashboard (`/dashboard`)** | `BROKEN` | `dashboard/page.tsx:75` checks `session.organizationId` instead of `getTenantId(session)` → breaks Support Mode; hardcodes `"Good morning 👋"`, UTC `toDateString()`, and server-TZ `toLocaleTimeString()`; renders action buttons without RBAC checks; 8 unused imports. |
| **Platform Admin (`/admin/*`)** | `PARTIALLY IMPLEMENTED` | `admin/products/page.tsx:62-68` is a **100% fake client-state mock**; `admin/system/page.tsx:121` hardcodes healthy text even when unhealthy; `activeSessions` always 0; `admin/layout.tsx:22` runs direct SQL; `admin/loading.tsx` is a verbatim duplicate of `dashboard/loading.tsx`; sidebar footer shows `"Launch Kiosk Screen"` inside Platform Admin. |
| **Attendance Kiosk (`/attendance`)** | `BROKEN` | Never calls `/api/attendance/kiosk-sync` or `/api/attendance/sync`; error code/faceScore mismatch (`page.tsx:312-324`); numeric keypad blocks `EMP-001`; false `"Biometric descriptor encrypted on-device"` footer; `sw.js` caches authenticated APIs. |
| **Attendance Dashboard (`/dashboard/attendance`, `/adjustments`)** | `BROKEN` | `attendance/page.tsx:68-92` reads `rows`/`sites` instead of `data` & sends snake_case params → table & site filter always empty; inverted confidence % (`22% Face`). `/adjustments` shows no history and only today's logs. |
| **Operations Hub (`/dashboard/operations`)** | `BROKEN` | Flags every valid face match as `FACE_LOW_CONFIDENCE`; `mark_leave`/`reject`/`dismiss` are silent no-ops; `attendance.read` page vs `attendance.adjust` API shows false `"Queue Clear!"` on 403/500. |
| **Employees (`/dashboard/employees/*`)** | `PARTIALLY IMPLEMENTED` | Disable button doesn't stop punching (`isActive` vs `status`); Dept `"None"` fails 400; no link to face enrollment, PIN enrollment, or salary; no employee detail view, archive, reactivate, or pagination; uses native `confirm()`. |
| **Departments (`/dashboard/departments`)** | `PARTIALLY IMPLEMENTED` | **Orphaned** (no link in sidebar `dashboard/layout.tsx:11-21`); delete confirmation falsely claims employees are unassigned. |
| **Leave (`/dashboard/leave/*`)** | `BROKEN` | `/dashboard/leave` triggers **P0 cross-tenant leak**; `/leave/requests` has no Create UI, hardcodes `"Rejected by admin"`, uses `window.location.reload()`; `/leave/balances` is a 13-line stub; `/leave/types` is read-only. |
| **Approval Inbox** | `MISSING` | No unified approval inbox (only partial pending leave cards on `/dashboard/leave`). |
| **Shift Scheduling** | `MISSING` | Zero pages or components. |
| **Payroll (`/dashboard/payroll/*`)** | `BROKEN` | 4 pages execute direct SQL; `/salary` & `/periods/new` are 404; Recalculate button in `REVIEW` always errors 400; hardcodes `$` currency; payslip totals don't add up; `overtimeHours > "20"` string bug; action buttons ignore RBAC. |
| **Reports (`/dashboard/reports`)** | `BROKEN` | Payroll Detail card sends `domain="payroll"` → HTTP 400; site filter ignored on 4/5 domains; no loading/error/empty states; no permission gate; `payroll_summary` missing from UI. |
| **Audit Logs (`/dashboard/audit-logs`)** | `BROKEN` | **Immediate runtime crash** (`TypeError: logs.filter is not a function`) due to missing `.data` unwrap; orphaned from sidebar. |
| **Settings (`/dashboard/settings`)** | `PARTIALLY IMPLEMENTED` | Fake client-side `Math.random()` API key generator; dead WhatsApp/SMS toggles; unvalidated timezone input; no error state (renders defaults risking accidental overwrite); missing currency/language/branding/PIN fallback controls. |
| **Profile (`/dashboard/profile`)** | `PLACEHOLDER / MOCK` | `handleSave()` makes **zero API calls**; renders `"Invalid Date"` for `createdAt`; hardcodes role label; no change-password UI. |
| **Admins (`/dashboard/admins/*`)** | `BROKEN` | Editing admin with blank password fails 400 (`password: ""`); orphaned from sidebar; role badge labels non-admin/manager as `"Viewer"`. |
| **Sites (`/dashboard/sites/*`)** | `PARTIALLY IMPLEMENTED` | Negative coordinates broken in `site-form.tsx:144,165`; no error state banner; native `confirm()`. |
| **Auth & Onboarding (`/login`, `/signup`, `/onboarding`)** | `BROKEN` | `FormMessage` (`src/components/ui/form.tsx:71-79`) never displays RHF errors and `<Form {...form}>` skips `<FormProvider>`; missing `/forgot-password`, `/reset-password`, `/accept-invitation` pages; `/onboarding` creates `"undefined's Org"` & drops `isOnboarded`. |
| **Marketing Pages (`/`, `/contact`, `/pricing`, `/features`, `/blog`, `/faq`, `/privacy`, `/terms`)** | `PLACEHOLDER / MOCK` | Contact forms use `setTimeout` mocks with zero backend; conflicting pricing claims (`"Excel & PDF reports"`, `"SMTP custom logs"`); 5 pages needlessly marked `"use client"`; landing header has no mobile menu; legal pages lack GCC PDPL / India DPDP / GDPR coverage. |

### 19.2 UI/UX Cross-Cutting Gaps
- **Dead / Stub Chrome:** Topbar `<Bell>` (`app-topbar.tsx:74-80`) has a permanent unread dot with no handler; `CommandBar` (`command-bar.tsx:36-59`) is a 5-keyword stub; `BrandingProvider.tsx` is unmounted dead code; `PermissionGate` is unused across pages.
- **Accessibility:** Multiple icon-only buttons lack `aria-label`; custom feature toggles lack `role="switch"` / `aria-checked`; FAQ accordions lack `aria-expanded`; native `confirm()` dialogs used instead of accessible modals.
- **Performance / Bundle:** Unnecessary `"use client"` on 5 static marketing pages; `@vladmandic/face-api` bundled client-side; `dashboard/payroll/runs/[id]/page.tsx:124` has an O(N²) `.some()` inside `.map()`; zero virtual scrolling or server pagination on tables.

---

## 20. Notifications and Integrations Audit

| Integration | Status | Evidence | Retry / Delivery Tracking / Dedup |
|---|---|---|---|
| **Email / SMTP** | `PLACEHOLDER / MOCK` | `organizations.smtpSettings` stored in plaintext JSONB; Settings UI form exists; **no mailer library in `package.json`**; `forgot-password` only logs link in `development`; `invite` returns link in JSON. | None |
| **SMS** | `PLACEHOLDER / MOCK` | `organizations.smsEnabled` boolean + Settings toggle labeled `"Future roadmap configurations"`. Zero SDK/code. | None |
| **WhatsApp** | `PLACEHOLDER / MOCK` | `organizations.whatsappEnabled` boolean + Settings toggle labeled `"Future roadmap configurations"`. Zero SDK/code. | None |
| **Push Notifications** | `MISSING` | Zero `web-push`, FCM, or Push API implementation. | None |
| **In-App Notifications** | `PLACEHOLDER / MOCK` | Decorative `<Bell>` with hardcoded blue dot (`app-topbar.tsx:74-80`); no DB table or API. | None |
| **Biometric Device APIs** | `MISSING` | Zero ZKTeco/Hikvision/Suprema/ADMS integrations. | None |
| **External Payroll / Bank / WPS** | `MISSING` | Zero WPS SIF, bank, Tally, Zoho Books, or ERP connectors. | None |
| **Document / Object Storage** | `MISSING` | No S3/R2/Vercel Blob/GCS; base64 data URLs stored directly in Postgres `text` columns. | None |
| **Background Processing / Cron** | `MISSING` | Zero queue/worker/cron config; `autoCheckout` is dead. | None |
| **Webhooks / Public API** | `PLACEHOLDER / MOCK` | Fake `Math.random()` API key generator in `settings/page.tsx:148-156`; zero webhook tables or emitters. | None |

---

## 21. Reports and Analytics Audit

- **Architecture:** `src/modules/reports/` contains **only `README.md`** (falsely advertising XLSX generation and UI components). All report SQL resides directly inside `src/app/api/reports/export/route.ts` and `src/app/api/reports/generate/route.ts`.
- **Available vs. Missing Reports:**
  - Implemented (with bugs): `attendance`, `leave`, `payroll_detail`, `payroll_summary`, `payslip` (CSV via `/api/reports/export`); `daily`, `monthly`, `site` (JSON via `/api/reports/generate` — unused by UI).
  - Missing: Dedicated Late Arrivals, Absences, Overtime, Employee Master, Shift/Schedule, Department (non-payroll), Biometric/Kiosk Verification, and Audit Log export reports; zero **XLSX** (despite `exceljs: ^4.4.0` installed) and zero **PDF** reports.
- **Correctness & Security Defects:**
  1. `dashboard/reports/page.tsx:189` sends `domain="payroll"` instead of `domain="payroll_detail"` → **HTTP 400 error**.
  2. `GET /api/reports/export` checks only `report.export` → `manager` downloads restricted payroll & payslip PII (**RBAC escalation**), with **zero audit logging**.
  3. `payroll_detail` & `payroll_summary` include `DRAFT`, `CALCULATING`, and `CANCELLED` payroll runs, aggregate with JS `parseFloat()` (float drift), omit `unpaidAbsenceAmount` from deductions, and mix currencies.
  4. `generate?type=site` counts `absent` logs as present; `generate?type=monthly` drops the last day of each month in UTC+ timezones.
  5. `export` date filtering (`gte(startDate) AND lte(endDate)`) drops boundary-straddling leaves/payroll periods; ignores `siteId` on 4 of 5 domains; exports timestamps in server timezone (`toLocaleString()`).
  6. **CSV Formula Injection Bypass** (leading spaces/`\n` bypass `^[=+\-@\t\r]`) and **`Content-Disposition` Header Injection** (`filename` interpolates raw query params).
  7. **Memory / DoS Risk:** Zero pagination, zero max date-range limit, non-streaming full-table buffering into 3 copies in Node.js heap.

---

## 22. Testing and Quality Gates

### 22.1 Safe Checks Executed During This Audit

| Check | Exact Command | Exit Code | Result & Exact Output Summary |
|---|---|---|---|
| **TypeScript Type Check** | `npm run type-check` (`tsc --noEmit`) | `0` | **PASS** — 0 TypeScript errors. |
| **ESLint** | `npm run lint` (`eslint`) | `0` | **PASS WITH WARNINGS** — **0 errors, 79 warnings** (unused imports/vars, `react-hooks/exhaustive-deps` in `dashboard/attendance/page.tsx:114`, React Compiler `incompatible-library` in `site-form.tsx:54`, etc.). Note: `eslint.config.mjs` ignores `calibreeze/**`, `scratch/**`, `scripts/**`. |
| **Production Build** | `npm run build` (`next build`) | `0` | **PASS** — Next.js 16.2.9 Turbopack compiled in 18.0s, TypeScript 16.4s, 83 routes built in 9.5s. |
| **Safe Non-DB Unit Tests** | `npx vitest run src/lib/__tests__/rbac-uat.test.ts src/modules/payroll/__tests__/payroll.test.ts src/modules/payroll/__tests__/payroll-financial-reconciliation.test.ts` | `0` | **PASS (3/3 files, 57/57 tests, 1.63s)** — `rbac-uat.test.ts` (16), `payroll-financial-reconciliation.test.ts` (14), `payroll.test.ts` (27). Vite emits CJS config loader deprecation warning on `vitest.config.ts:1:1`. |
| **In-Memory Proxy Routing Script** | `npx tsx scripts/test-routing.ts` | `0` | **PASS (9/9 assertions)** — Tests `src/proxy.ts` redirects/headers in memory. |
| **DB-Mutating Vitest Suites (5/8 files)** | *Intentionally NOT executed* | `N/A` | **UNVERIFIED (UNSAFE TO RUN AGAINST CONFIGURED DB)** — Static inspection proved all 5 files import `@/db` and execute live `INSERT`/`UPDATE`/`DELETE` against `DATABASE_URL` in `.env.local`; **2 of them (`src/e2e/full-workflow.test.ts` and `src/modules/attendance-engine/__tests__/kiosk-device-uat.test.ts`) have ZERO cleanup** and permanently pollute the database on every run! |

### 22.2 Test Suite Quality & Coverage Analysis

- **Dangerous Test Harness Design (P1):** No isolated test database guard, no `NODE_ENV === "test"` safety check, and `npm test` (`vitest run`) executes destructive/polluting DB writes directly against `.env.local`'s `DATABASE_URL`.
- **Tautological / Meaningless Tests (P1):**
  - `src/modules/payroll/__tests__/payroll-financial-reconciliation.test.ts:3,201-203`: Imports `PayrollEngine` and **never calls it**; asserts `expect(t.from === "LOCKED" && t.to !== "LOCKED").toBe(true ? t.from === "LOCKED" : true)` — a tautology that always passes while testing zero production code.
  - `src/e2e/full-workflow.test.ts:485`: Only asserts `expect(itemA?.netPay).toBeDefined()` without checking the actual net pay calculation (missed the unpaid leave and accounting mismatch bugs!).
  - `src/modules/attendance-engine/__tests__/kiosk-device-uat.test.ts:298-299`: Asserts `second.success === first.success` without verifying DB row count = 1.
  - `src/modules/attendance-engine/__tests__/attendance-engine.test.ts:273`: Asserts `res7.flags.includes(AttendanceFlag.FACE_NOT_REGISTERED)`, which `AuthenticationStage` never pushes (would fail if run!).
- **Missing Test Coverage:** Zero HTTP API route integration tests (none of the 60 API routes are tested via HTTP!), zero browser E2E tests (Playwright/Cypress), zero tenant isolation tests on `LeaveRequestRepository.list()` / `POST /api/payroll/salary` / `POST /api/leave/requests`, zero multi-currency (`BHD`/`INR`) tests, zero concurrency/race tests, zero migration dry-run tests, and no code coverage tooling configured (`@vitest/coverage-v8` not installed).

---

## 23. Infrastructure and Production Readiness Audit

| Infrastructure Dimension | Status | Evidence & Operational Risk |
|---|---|---|
| **Production Deployment Config** | `MISSING` | No `vercel.json`, `Dockerfile`, `docker-compose.yml`, `netlify.toml`, or IaC files in repository. |
| **Environment Separation** | `PARTIALLY IMPLEMENTED` | `.env`, `.env.local`, and `.env.example` exist locally (`.env`/`.env.local` gitignored); no staging vs. production environment promotion rules or test-DB isolation guard. |
| **Database Connection Pooling & Transactions** | `BROKEN (P0)` | `src/db/index.ts:1-17` uses `@neondatabase/serverless` `neon-http` (stateless HTTP). Zero interactive transaction support (`db.transaction()`), no connection pool tuning (`Pool`/WebSocket driver required for ACID transactions). |
| **Database Migrations** | `PARTIALLY IMPLEMENTED` | 15 Drizzle SQL migrations exist (`drizzle/0000`–`0014`), but no automated pre-deploy migration runner, rollback scripts, or CI migration verification. Live Neon parity is `UNVERIFIED`. |
| **Backups, PITR & Restore Procedures** | `UNVERIFIED / MISSING` | Zero backup scripts, restore runbooks, or disaster recovery tests in repository; Neon cloud PITR configuration cannot be verified from repo. |
| **File & Biometric Storage** | `MISSING (P1)` | Base64 images stored directly in Postgres `text` columns (`organizations.logo`, `employees.enrollmentPhoto`, `attendance_logs.photoUrl`), bloating DB storage and backups. |
| **Background Jobs, Retries & DLQ** | `MISSING (P1)` | Zero queue/worker infrastructure (Vercel Queues, BullMQ, Inngest, Trigger.dev) and zero cron schedules. No retry/dead-letter handling; `autoCheckout` and email/notification dispatch cannot run. |
| **Logging & Error/Perf Monitoring** | `PARTIALLY IMPLEMENTED` | `src/lib/logger.ts` emits structured JSON to stdout, but zero Sentry, Datadog, OpenTelemetry (`@vercel/otel`), or alerting integration exists; `AuditService.log()` silently swallows errors to `console.error`. |
| **Health Checks** | `PARTIALLY IMPLEMENTED` | `GET /api/health` checks `SELECT 1`, but leaks raw DB `error.message` publicly on 503 (`health/route.ts:22`). No readiness vs. liveness distinction. |
| **CI/CD & Rollback** | `MISSING (P1)` | Zero `.github/workflows` or CI pipeline scripts; no automated lint/type-check/test/build gate on PRs; no documented rollback procedure. |
| **Secret Management** | `BROKEN (P1)` | `JWT_SECRET` has a hardcoded dev fallback (`src/lib/auth.ts:8`); `KIOSK_PROVISIONING_KEY` is a single global key across all tenants; `smtpSettings.pass`, `resetPasswordToken`, and `userInvitations.token` stored in plaintext DB columns. |
| **Single Points of Failure (SPOFs)** | **Multiple** | (1) External GitHub Pages CDN (`justadudewhohacks.github.io`) for face recognition models — outage breaks ALL attendance kiosks globally! (2) In-memory rate limiter fails horizontally. (3) Single Neon DB without read-replica separation for unbounded CSV exports. (4) No graceful degradation when external CDN or DB latency spikes. |

---

## 24. Performance and Scalability Audit

### 24.1 Measurable Bottlenecks (Verified in Source Code)

1. **O(N) Linear Face Matching Per Punch (`src/modules/attendance-engine/stages/authentication-stage.ts:29-44`):**
   - Loads **every** `face_profiles` row in the organization over HTTP from Neon on **every single punch** and performs a JavaScript Euclidean loop over 128-d float arrays.
   - At 1,000 employees ≈ ~1.5 MB JSON transferred + parsed per punch; at 10,000 employees ≈ ~15 MB per punch (guaranteed serverless timeout & memory thrashing); at 100,000 employees = completely impossible without `pgvector` / HNSW ANN indexing or site-partitioned 1:N search.
2. **Kiosk IP Rate-Limit Self-DoS (`src/app/api/attendance/punch/route.ts:21`):**
   - Hardcoded `10 requests / minute / IP`. A single shared kiosk (or corporate NAT gateway) checking in 30 employees at 08:59 AM immediately triggers HTTP `429` for 20 employees!
3. **O(N/50) Full-Org Scans in Payroll Calculation (`src/modules/payroll/engine/payroll-engine.ts:67-84`):**
   - Chunks employees by 50, then calls `AttendanceSummaryService.getBatchAttendancePayrollSummaries` (`attendance-summary.service.ts:28-38`) and `LeaveService.getBatchPayrollSummaries` (`leave.service.ts:267-284`) **which each query the ENTIRE organization's logs/leaves on every chunk** and filter in JS! For 5,000 employees, payroll runs **100 full-org attendance scans + 100 full-org leave scans** inside a single synchronous HTTP request!
4. **Synchronous Payroll & Unbounded Report Exports (`api/reports/export/route.ts`, `api/payroll/runs/[id]/calculate`):**
   - Zero background workers; zero streaming CSV (`convertToCSV` triples memory footprint in heap); zero pagination or row caps on `/api/employees`, `/api/attendance` (unclamped `limit`), `/api/audit-logs` (unclamped `limit`), `/api/admin/tenants`, `/api/admin/users`, and `/api/reports/export`.
5. **Missing Composite Indexes (`src/db/schema.ts`):**
   - `attendance_logs` lacks `(organization_id, date)` and `(organization_id, created_at)` indexes; `GET /api/admin/tenants` runs a correlated `SELECT MAX(created_at) FROM attendance_logs WHERE organization_id = ...` per tenant.
6. **Frontend Bottlenecks:**
   - `dashboard/payroll/runs/[id]/page.tsx:124` runs O(N²) `runPayslips.some(...)` inside `items.map(...)`.
   - `@vladmandic/face-api` + TensorFlow.js weights (~6–12 MB) downloaded from external GitHub Pages CDN on kiosk load.
   - `public/sw.js` caches every GET response unboundedly without cache eviction or size limits.

### 24.2 Scale Readiness Assessment & Recommended Load Test Plan

**None of the target scales below are currently supported or verified.** Recommended k6 / Artillery load test matrix *after* Phase 0–4 remediation:

| Target Scale | Realistic Workload Profile | Primary Breaking Bottleneck Today | Required Load Test Scenarios |
|---|---|---|---|
| **100 Employees** | 2 kiosks, 20 punches/min peak, 1 monthly payroll run | `punch` 10 req/min/IP limit blocks kiosk; face bypass & payroll bugs fail functional correctness | 30 concurrent punches in 60s from 1 IP; monthly payroll calc + lock + CSV export under 5s |
| **1,000 Employees** | 10 branches/kiosks, 150 punches/min shift rush, 30k logs/mo | Linear face profile fetch (~1.5 MB/punch × 150/min = 225 MB/min DB egress); 20× full-org payroll scans; unbounded `/api/employees` | 150 punches/min sustained 5m (p95 < 800ms); 1,000-emp payroll calc (< 30s async); 30k-row streamed export |
| **10,000 Employees** | 50 branches, 1,000 punches/min burst, 300k logs/mo | Linear face scan OOM/timeouts; synchronous HTTP payroll timeout; unindexed `attendance_logs(org, date)`; in-memory rate limiter fails across serverless nodes | 1,000 punches/min burst across 50 kiosks (`pgvector` HNSW p95 < 500ms); 10k-emp background payroll job (< 3m); 300k-row report stream |
| **100,000 Employees** | Multi-tenant SaaS (100+ orgs), 5,000+ punches/min, 3M+ logs/mo | Single Postgres instance saturation, base64 image bloat, non-partitioned `attendance_logs`/`attendance_events`, lack of read replicas & Redis | Multi-tenant isolation under load; partitioned table queries; read-replica reporting; 5,000 punches/min horizontal autoscale test |

---

## 25. Competitor Capability Benchmark

Product capability comparison (functional gap analysis only; no proprietary workflows copied):

| Capability Area | Established Market Baseline (Jibble / Connecteam / Zoho People / greytHR / Workday) | Aura Attendance V2 Today | Key Product Gap |
|---|---|---|---|
| **Attendance Flexibility** | Face + liveness, GPS + geofence enforcement, PIN, NFC/RFID, offline kiosk, web/mobile ESS, breaks | Broken face auth, partial PIN (no enrollment UI), soft-flag browser GPS, broken offline kiosk | Fix face auth & liveness, build mobile/ESS punch, enforce geofence policy, add breaks & NFC/RFID |
| **Biometric Device Integrations** | ZKTeco/Hikvision/Suprema ADMS cloud push, device health monitoring, template sync | **None** | Device registry, push/pull webhook gateway, vendor connector architecture |
| **Employee Lifecycle (HRMS)** | Full profile, org chart, contracts, docs + expiry alerts, probation/transfers/exit/EOSB, bulk import | Minimal employee CRUD (12 fields), flat departments, broken disable toggle | Employee lifecycle state machine, document vault + expiry alerts, reporting hierarchy, ESS |
| **Leave & Approvals** | Ledger balances, accrual/carry-forward, half-day/hourly, holiday calendars, multi-level workflows | Broken mutable balances, cross-tenant leak, hardcoded 1-level approval | Auditable leave ledger, holiday/workweek calendars, configurable multi-level approval engine |
| **Shift & Workforce Scheduling** | Shift templates, overnight/rotating rosters, conflict & min-rest checks, swaps, publishing | **None** (only 1 org-wide `lateAfterTime`) | Complete shift & roster scheduling module |
| **Payroll** | Multi-currency (3-dec BHD/2-dec INR), statutory GCC/India compliance, WPS/bank files, loans, PDF payslips | Broken calc (ignores unpaid leave, accounting mismatch, 2-dec only, no statutory/WPS/PDF) | Fix financial engine & BHD precision, add statutory plugin engine (GCC + South India), WPS/NEFT, PDF payslips |
| **Reporting & Analytics** | Paginated dashboards, scheduled reports, XLSX/PDF/CSV, custom report builder | Broken CSV exports (400 bug, float drift, RBAC leak), zero XLSX/PDF | Dedicated reports module, `exceljs` XLSX + PDF, streaming exports, operational analytics |
| **Mobile Experience** | Native iOS/Android ESS & manager approval apps, offline sync, push notifications | Responsive web only (no mobile menu on landing, broken offline sync, no ESS) | Dedicated mobile ESS / PWA with secure offline sync & push notifications |
| **Multi-Country Localization** | Arabic RTL, Indian regional scripts, Hijri/state calendars, country compliance packs | **0%** (hardcoded English, `$`, UTC bugs) | Full i18n/RTL architecture + independent GCC/South India policy packs |
| **Enterprise Admin & Security** | SSO/SAML/MFA, custom RBAC, immutable audit logs, SOC2/PDPL/DPDP compliance, API/webhooks | Stateless JWT (no revocation/MFA), 4 static roles, cross-tenant leaks, fake API keys | Session revocation + MFA, custom RBAC, encrypted biometrics, real developer webhooks/API |

---

## Feature Matrix (Complete Audited Inventory)

**Total Features Audited: 90** — Every row uses the exact required status and severity classifications.

| # | Module | Feature | Status | Severity | Evidence / File Path | Gap | Recommendation |
|---|---|---|---|---|---|---|---|
| 1 | Platform | Edge Route & Session Gatekeeper | IMPLEMENTED | P3 | `src/proxy.ts:1-99`, `scripts/test-routing.ts` (9/9 pass) | `/api/attendance/*` public bypasses rely on route-level checks | Keep proxy; ensure all public APIs enforce strict auth & rate limits |
| 2 | Platform | Organization Self-Signup | PARTIALLY IMPLEMENTED | P1 | `src/app/api/auth/signup/route.ts:22-170` | No rate limit, direct SQL, non-transactional, no email verification, creates `admin` vs `super_admin` | Add distributed rate limit, wrap in DB transaction, use service/repo, add email verification |
| 3 | Platform | Tenant Onboarding Wizard | BROKEN | P1 | `src/app/onboarding/page.tsx:64,107,132-138,189` | Unwraps `/api/auth/me` wrong (`"undefined's Org"`), `isOnboarded`/`dateFormat` stripped by `/api/settings`, Step 4 validation skipped | Unwrap `res.user`, add fields to `settingsSchema`, fix Step 4 validation & logo upload check |
| 4 | Platform | Tenant Plan & Status Administration | IMPLEMENTED | P3 | `src/app/api/admin/tenants/[id]/route.ts`, `src/app/admin/tenants/page.tsx` | Uses direct SQL in route handler instead of repository | Move SQL into `organizationRepository` |
| 5 | Platform | Platform Support Mode | BROKEN | P0 | `src/lib/auth.ts:184-202`, `src/app/dashboard/page.tsx:75`, `dashboard/leave/page.tsx:12`, `dashboard/payroll/page.tsx:12` | Dashboard/Leave/Payroll pages fail when `organizationId` is null (`supportTenantId` ignored); JWT `exp` is 24h instead of 2h | Use `getTenantId(session)` everywhere; pass explicit `"2h"` expiry to `encrypt()` |
| 6 | Platform | Platform Control Plane (`/admin/*`) | PARTIALLY IMPLEMENTED | P2 | `src/app/admin/**`, `src/app/api/admin/**` | Direct SQL in 6 routes + layout; no pagination; `activeSessions` always 0; `admin/system` hardcodes healthy text | Refactor to repositories, add pagination, fix session tracking & degraded UI state |
| 7 | Platform | Platform Pricing Editor (`/admin/products`) | PLACEHOLDER / MOCK | P2 | `src/app/admin/products/page.tsx:20-68` | Pure React `useState` mock; edits vanish on reload | Back with `subscription_plans` table + API or remove until billing is built |
| 8 | Platform | PWA Web App Manifest | IMPLEMENTED | P3 | `src/app/manifest.ts`, `public/icon.svg` | Minimal icons (SVG only) | Add PNG maskable icons for iOS/Android kiosks |
| 9 | Security | Multi-Tenant Isolation & Data Scoping | BROKEN | P0 | `leave-request.repository.ts:56-70`, `leave.service.ts:15-105`, `salary.service.ts:10-47`, `schema.ts:165-166,330` | Live cross-tenant leave/PII leak; cross-tenant `employeeId` injection; global unique constraints on `employeeCode`/`governmentId`/`systemSettings.key` | Combine Drizzle predicates with `and(...)`; verify tenant ownership of all FKs; migrate to composite uniques |
| 10 | Security | Authentication & Session Revocation | PARTIALLY IMPLEMENTED | P0 | `src/lib/auth.ts`, `api/auth/login/route.ts`, `api/auth/me/route.ts` | Stateless JWT cannot be revoked (`sessions` & `login_history` dead); soft-deleted users & deleted orgs can still log in; no MFA | Implement server-side session/JTI revocation, check `deletedAt` on login & session validation, wire `login_history` |
| 11 | Security | Password Reset & Admin Invitations | BROKEN | P1 | `api/auth/{forgot-password,reset-password,invite,accept-invite}/route.ts` | No email dispatch; `/reset-password` & `/accept-invitation` UI pages missing; plaintext tokens in DB; no rate limit on reset/accept | Hash tokens with SHA-256, integrate transactional email provider, build missing UI pages, add rate limits |
| 12 | Security | RBAC & Permission Enforcement | PARTIALLY IMPLEMENTED | P0 | `src/lib/rbac.ts`, `api/reports/export/route.ts:43`, `api/payroll/salary/[employeeId]/route.ts:14`, `actions.ts:30-42`, `kiosk-sync/route.ts` | `manager` downloads payroll/payslips & reads salaries; `lockRunAction` skips `payroll.pay`; `viewer` dumps face embeddings; no `employee`/`hr` roles | Enforce exact granular permissions per domain/action; add `employee` & `hr` roles; add RBAC HTTP tests |
| 13 | Security | Service Worker Caching Security | BROKEN | P0 | `public/sw.js:14-25` | Caches **all** authenticated `GET` API responses (biometrics, payroll, employees) in unencrypted Cache Storage with no logout clearing | Restrict SW cache strictly to static assets/app shell & local face models; never cache `/api/*`; purge on logout |
| 14 | Security | Distributed Rate Limiting & Abuse Protection | PARTIALLY IMPLEMENTED | P1 | `src/lib/rate-limit.ts`, `api/attendance/punch/route.ts:21`, `api/auth/signup/route.ts` | In-memory `Map` fails across serverless instances; spoofable `x-forwarded-for`; missing on signup/reset/sync; 10 req/min/IP blocks shared kiosks | Replace with Redis/Upstash rate limiter; add limits on all auth/sync/export routes; key kiosk limits by `kioskId` |
| 15 | Security | HTTP Security Headers & CSP | PARTIALLY IMPLEMENTED | P2 | `next.config.ts:3-40` | CSP permits `'unsafe-inline' 'unsafe-eval'` and trusts external `justadudewhohacks.github.io` | Self-host models, migrate to nonce-based strict CSP, remove `'unsafe-eval'` |
| 16 | Security | Audit Logging Infrastructure | PARTIALLY IMPLEMENTED | P1 | `src/modules/audit/service/audit.service.ts`, `payroll-engine.ts`, `leave-policy.service.ts:21`, `department.service.ts:36` | Fail-silent outside transactions; missing on payroll calculate & leave type update; unawaited `void` calls; lacks IP/userAgent/immutability | Await inside DB transactions, cover 100% of mutations & sensitive exports, capture IP/UA & before/after diffs |
| 17 | Attendance | Punch Request Idempotency | IMPLEMENTED | P3 | `idempotency-stage.ts`, `persist-stage.ts:123-131`, `schema.ts:295` | `persistPunchTransaction` itself is non-transactional | Wrap `attendance_events` + `attendance_logs` writes in real DB transaction |
| 18 | Attendance | Face Recognition Attendance | BROKEN | P0 | `authentication-stage.ts:68-71`, `decision-stage.ts:20-26`, `persist-stage.ts:77` | Failed face match accepted as `ACCEPTED_WITH_WARNING` (100% FAR bypass); inverted `confidenceScore`; no liveness; plaintext embeddings | Reject failed face auth (`outcome = "REJECTED"`); store similarity properly; enforce liveness & encryption |
| 19 | Attendance | Fingerprint Biometrics | MISSING | P2 | `authentication.service.ts:36-37` | Stub throws `"not yet implemented"`; blocked at `/punch` | Implement WebAuthn / hardware SDK adapter when required |
| 20 | Attendance | RFID Card Attendance | MISSING | P2 | Not found in `src/` or `src/db/schema.ts` | No card registry, reader integration, or punch handler | Add credential type `RFID` + device ingestion pipeline |
| 21 | Attendance | NFC Card Attendance | MISSING | P2 | Not found in `src/` or `src/db/schema.ts` | No Web NFC / mobile NFC reader or credential table | Add credential type `NFC` + mobile/kiosk reader support |
| 22 | Attendance | Employee PIN Attendance | PARTIALLY IMPLEMENTED | P1 | `api/employees/[id]/pin/route.ts`, `authentication.service.ts:55-96`, `attendance/page.tsx:770-879` | Zero admin PIN enrollment UI; kiosk numeric keypad cannot enter alphanumeric `EMP-001`; atomic lockout race; setting not editable in UI | Build admin PIN UI, allow alphanumeric employee code entry, use atomic SQL increment for failed attempts |
| 23 | Attendance | Mobile GPS Attendance | PARTIALLY IMPLEMENTED | P2 | `src/app/attendance/page.tsx:95-101,340-345` | Browser-only geolocation; forced even when GPS disabled; ignores `coords.accuracy`; no mock-GPS or impossible-travel check | Respect org GPS flag, enforce max accuracy threshold, add server-side velocity anomaly checks |
| 24 | Attendance | Geofenced Attendance | PARTIALLY IMPLEMENTED | P1 | `stages/geofence-stage.ts:8-71`, `decision-stage.ts:20-26` | Soft-flag only (never rejects); ignores `employee.siteId` and `sites.allowedDevices`; Ops Hub hardcodes `>50m` | Add configurable strict/warn geofence policy, enforce assigned site & `allowedDevices`, use `site.radius` |
| 25 | Attendance | Web-Based Attendance & Admin Table | BROKEN | P1 | `src/app/dashboard/attendance/page.tsx:68-92`, `api/attendance/route.ts` | Dashboard reads `rows`/`sites` instead of `data` & sends snake_case params → table & filters always empty; no employee portal | Fix response unwrap & camelCase params; add pagination & ESS punch portal |
| 26 | Attendance | Shared Kiosk Provisioning & Runtime | BROKEN | P0 | `api/attendance/kiosk-sync/route.ts`, `src/app/attendance/page.tsx:206-218,297-330` | Client never calls `kiosk-sync`; global `KIOSK_PROVISIONING_KEY` breaks tenant isolation; `allowedSiteId` never signed; `kioskToken` in URL; error codes mismatched | Implement per-device/per-tenant provisioning tokens, bind `allowedSiteId`, wire client sync, stop passing token in URL |
| 27 | Attendance | Third-Party Biometric Terminals | MISSING | P2 | `src/modules/attendance/README.md:28` | Zero ZKTeco/Hikvision/Suprema/ADMS device registry or sync protocol | Build device registry & vendor-agnostic attendance ingestion API |
| 28 | Attendance | Authorized Manual Attendance & Adjustments | PARTIALLY IMPLEMENTED | P1 | `api/attendance/adjust/route.ts`, `dashboard/attendance/adjustments/page.tsx` | `missed_punch` requires existing log; no attendance/payroll period lock; adjustments page shows no history & only today's logs | Allow standalone manual entry, block edits on locked payroll periods, build true adjustment history view |
| 29 | Attendance | API-Based Attendance Imports | MISSING | P2 | `src/app/dashboard/settings/page.tsx:148-156` | No CSV/Excel/API bulk attendance import; fake API key UI | Build authenticated tenant API keys & idempotent bulk import endpoint |
| 30 | Attendance | Multiple Punches & Duplicate Gap Control | BROKEN | P1 | `attendance-engine.repository.ts:82-95`, `stages/duplicate-stage.ts:26` | `findOpenAttendanceLog` omits `isNull(checkOutTime)` & `orderBy`; `allowMultiplePunches` ignored; `DuplicateStage` misses rapid IN→OUT | Filter `isNull(checkOutTime)` ordered desc; enforce `allowMultiplePunches`; block any punch within gap window |
| 31 | Attendance | Offline Attendance & Sync | BROKEN | P1 | `api/attendance/sync/route.ts`, `offline-sync.service.ts`, `src/app/attendance/page.tsx:128-172` | Client never posts queued punches & drops `descriptor`/`clientEventId`; server books offline punches to sync date (`receivedAt`), lacks Zod & rate limit | Wire IndexedDB offline queue to `/api/attendance/sync`, derive `dateString` from `capturedAt`, add Zod + rate limit |
| 32 | Attendance | Attendance Rules (Late, Grace, Early, Breaks, Auto-Checkout) | PARTIALLY IMPLEMENTED | P1 | `stages/shift-stage.ts:26-67`, `attendance-summary.service.ts:71,86` | Spoofable `capturedAt` late check; V8 midnight `"24:xx"` bug; early departure/breaks/auto-checkout missing or dead | Use server-bounded timestamp, fix midnight hour parsing (`hourCycle: "h23"`), implement breaks/early-out/auto-checkout job |
| 33 | Attendance | Operations Exception Hub | BROKEN | P1 | `src/modules/operations/service/operations.service.ts:35-241`, `operations-client.tsx` | Flags every valid face match (`confidenceScore < 0.6`); hardcodes `>50m`; `mark_leave`/`reject`/`dismiss` are no-ops; RBAC 403 shows `"Queue Clear!"` | Fix inverted score check, use `site.radius`, implement real resolution mutations, align page/API RBAC & error UI |
| 34 | Biometrics | Multi-Angle Face Enrollment | PARTIALLY IMPLEMENTED | P1 | `src/components/dashboard/face-registration.tsx`, `api/faces/register/route.ts` | No pose validation, no blur/size check, no multi-face check, images discarded (`face_profile_images` dead), not linked from Employees table | Add landmark pose/size/multi-face checks, L2-normalize embeddings, link from Employees UI, remove dead table or persist to object storage |
| 35 | Biometrics | Biometric Template Encryption & Offboarding Lifecycle | BROKEN | P0 | `schema.ts:191`, `api/faces/register/route.ts:160,230`, `employee.repository.ts:132-144`, `attendance-engine.repository.ts:29-37` | Plaintext JSONB in DB & `localStorage`; raw embeddings returned in APIs; soft-deleted employees stay in matching pool; `DELETE` unwired in UI | Encrypt embeddings at rest (AES-256-GCM + KMS), never return raw embeddings in APIs, revoke/deactivate on offboarding |
| 36 | Biometrics | Duplicate Employee Identity Detection | PARTIALLY IMPLEMENTED | P1 | `api/faces/register/route.ts:17,107-123` | Missing `.length(128)` Zod check (bypassable with `[]`); scans deleted/inactive employees; UI swallows 409 (`data.error`) | Enforce finite 128-d Zod array, filter active non-deleted employees, display `data.message` |
| 37 | Biometrics | Liveness Detection & Anti-Spoofing (PAD) | MISSING | P0 | `src/app/attendance/page.tsx:409-425`, `face-registration.tsx` | Zero blink/head-turn/depth/texture/motion PAD or descriptor replay protection; photo/phone spoof passes | Implement active/passive liveness (PAD) + server-side challenge nonce & descriptor replay protection |
| 38 | Biometrics | Face Model Hosting & Versioning | BROKEN | P1 | `attendance/page.tsx:69`, `face-registration.tsx:23`, `next.config.ts:32` | Loads weights from external GitHub Pages CDN (`justadudewhohacks.github.io`) without SRI; zero `modelVersion` tracking | Self-host pinned models under `public/models/` (pre-cached in SW) and store `modelVersion` on `face_profiles` |
| 39 | Biometrics | Threshold Calibration & FAR/FRR Telemetry | BROKEN | P0 | `authentication-stage.ts:51`, `attendance/page.tsx:122`, `settings/page.tsx:272` | Server (`<= 1-t = 0.40`) vs. offline (`<= t = 0.60`) inverted semantics; Settings says `"Cosine"`; 100% FAR due to auth bypass | Unify distance threshold definition across server/client/UI, fix bypass, add FAR/FRR telemetry |
| 40 | Biometrics | Physical Camera / Lighting / Tablet Kiosk Accuracy | UNVERIFIED | P2 | Requires physical kiosk hardware & live lighting tests | Cannot verify physical camera WebGL FPS, low-light FRR, or tablet GPS drift from static code | Execute physical device UAT across target GCC/India environments after Phase 2 fixes |
| 41 | HRMS | Employee Master CRUD | PARTIALLY IMPLEMENTED | P1 | `src/modules/employees/**`, `src/components/dashboard/employee-form.tsx` | Dept `"None"` sends `"none"` (400); `leftJoin(faceProfiles)` duplicates rows; no tenant validation on `siteId`/`departmentId`; no pagination/detail page | Fix `"none"` sentinel, use `EXISTS` for face status, validate FK tenant ownership, add pagination & detail view |
| 42 | HRMS | Employee Status & Deactivation Enforcement | BROKEN | P1 | `dashboard/employees/page.tsx:103-111`, `employee-validation-stage.ts:34`, `payroll-engine.ts:45-50` | Disable sets `isActive: false` while Attendance checks `status !== "active"` and Payroll checks only `deletedAt` → disabled/resigned staff punch & get paid | Consolidate to single authoritative `status` enum (or sync transactionally) and enforce consistently across Attendance & Payroll |
| 43 | HRMS | Departments Management | PARTIALLY IMPLEMENTED | P2 | `src/modules/departments/**`, `dashboard/departments/page.tsx`, `dashboard/layout.tsx:11-21` | Orphaned from sidebar; no unique `(orgId, name)`; soft-delete leaves dangling `employees.departmentId` contradicting UI dialog | Add sidebar link, add unique index, clear `employees.departmentId` in transaction on archive |
| 44 | HRMS | Sites / Work Locations Management | PARTIALLY IMPLEMENTED | P1 | `src/modules/sites/**`, `api/sites/**`, `components/dashboard/site-form.tsx` | `GET /api/sites` platform-user bypass & missing UUID check; negative coords broken in form; `allowedDevices` unused | Fix `GET /api/sites` auth & UUID check, fix numeric coordinate inputs, enforce `allowedDevices` |
| 45 | HRMS | Auto Employee ID, Personal Info, Contracts & Bank Details | MISSING | P1 | `src/db/schema.ts:162-185` | Only basic 12 columns exist; no auto-numbering, DOB/nationality/address, contracts, or IBAN/IFSC bank accounts | Extend schema with normalized `employee_profiles`, `employee_contracts`, `employee_bank_accounts` |
| 46 | HRMS | Reporting Hierarchy & Org Chart | MISSING | P2 | `src/db/schema.ts:149-185` | No `managerId` or department parent hierarchy | Add `managerId` on `employees` and `headUserId`/`parentId` on `departments` |
| 47 | HRMS | Employee Documents & Expiry Reminders | MISSING | P1 | Not found in `src/` or `src/db/schema.ts` | Zero document vault or Passport/Visa/Iqama/CPR/Emirates ID/Aadhaar expiry alerts | Build `employee_documents` + cloud object storage + scheduled expiry reminder job |
| 48 | HRMS | Employee Lifecycle Events (Probation/Promo/Transfer/Exit/EOSB/Rejoin) | MISSING | P1 | `src/db/schema.ts:162-185` | No lifecycle workflows or effective-dated job history; global unique blocks rejoining | Build `employee_job_history` + lifecycle workflows + partial composite uniques |
| 49 | HRMS | Employee Self-Service (ESS Portal & User Link) | MISSING | P1 | `src/lib/rbac.ts`, `src/db/schema.ts:72,162` | No `employee` role, no `users ↔ employees` link, no ESS views for punch/leave/payslips | Add `employee` role, `employees.userId` FK, and dedicated `/ess` or role-scoped portal |
| 50 | HRMS | Bulk Employee Import / Export | MISSING | P2 | `src/modules/employees/README.md:28` | Not implemented | Add validated CSV/XLSX bulk import with preview & error report |
| 51 | Leave | Leave Types & Policy Configuration | PARTIALLY IMPLEMENTED | P1 | `src/modules/leave/**`, `api/leave/types/**`, `dashboard/leave/types/page.tsx` | UI is read-only; no delete API; `deletedAt`/`status` not filtered; `updateType` un-audited; `requiresAttachment` ignored; `requiresApproval: false` broken | Build Create/Edit/Archive UI, filter active non-deleted types, audit updates, enforce attachment & auto-approval |
| 52 | Leave | Leave Request Submission & Lifecycle | BROKEN | P0 | `leave-request.repository.ts:56-70`, `leave.service.ts:15-242`, `dashboard/leave/requests/page.tsx` | P0 cross-tenant leak in `list()`; P0 cross-tenant `employeeId` injection; non-transactional; client-controlled `requestedDays`; no Create UI; `cancelledAt`/`By` unset | Fix `.where()` with `and(...)`, verify employee org, compute days server-side, wrap in DB tx, build Create UI |
| 53 | Leave | Leave Balance Tracking & Auditable Ledger | BROKEN | P0 | `schema.ts:455-475`, `leave.service.ts:63`, `dashboard/leave/balances/page.tsx` | Mutable `doublePrecision` counters (no ledger); unconditionally adds `maxCarryForward`; non-transactional; UI is 13-line stub | Replace with `leave_ledger` transaction table + `numeric(6,2)`, fix carry-forward math, build management UI |
| 54 | Leave | Leave Accrual, Carry-Forward Job, Expiry & Encashment | MISSING | P1 | `src/lib/rbac.ts:41` (`leave.manage_balances` unused) | Zero opening balance, accrual, year-end carry-forward, expiry, or encashment engine | Build scheduled accrual & carry-forward jobs + encashment payroll integration |
| 55 | Leave | Half-Day / Hourly Leave & Weekend/Holiday Exclusion | MISSING | P1 | `leave.service.ts:309-310` | Counts raw inclusive calendar days; ignores weekends, holidays, half-days | Integrate `work_calendars` & `holidays`; add `durationType` (`FULL`, `HALF_AM`, `HALF_PM`, `HOURLY`) |
| 56 | Leave | Leave Calendar & Team Availability | MISSING | P2 | Not found in `src/` | No calendar view or team overlap visibility | Build department/team leave calendar component & API |
| 57 | Leave | Leave-to-Payroll Integration | BROKEN | P0 | `leave.service.ts:258-322`, `payroll-engine.ts:196`, `api/leave/payroll-summary/route.ts` | `PayrollEngine` ignores `unpaidLeaveDays`; summary counts calendar days (not working days); accessible to `viewer`; no date/UUID validation | Deduct `unpaidLeaveDays` properly, compute working days, restrict permission & validate inputs |
| 58 | Approvals | Single-Level Leave Approval / Rejection | PARTIALLY IMPLEMENTED | P1 | `api/leave/requests/[id]/{approve,reject}`, `dashboard/leave/requests/page.tsx:30` | Flat RBAC role only; no self-approval check; `/leave/requests` hardcodes `"Rejected by admin"` without modal | Add self-approval guard, populate `createdBy`, replace hardcoded reject with modal |
| 59 | Approvals | Configurable Multi-Level Approval Engine | MISSING | P1 | Not found in `src/` | Zero configurable levels, manager/dept/HR routing, delegation, escalation, or history table | Design `approval_workflows`, `approval_steps`, `approval_instances`, `approval_actions` |
| 60 | Approvals | Attendance Regularization, Overtime, Shift Swap & Profile Approvals | MISSING | P1 | Not found in `src/` | Corrections are admin-direct only; no OT/swap/profile request flows | Route all employee/supervisor requests through unified Approval Engine |
| 61 | Approvals | Maker-Checker Separation (SoD) | MISSING | P0 | `payroll.service.ts:74-96`, `leave.service.ts:110-154` | Creator/calculator can approve their own payroll runs and leave requests | Enforce `approverId !== createdBy` (and `!== calculatedBy`) at service layer + DB audit |
| 62 | Scheduling | Shift Templates, Overnight/Rotating/Split/Flexible Shifts | MISSING | P1 | `src/db/schema.ts`, `stages/shift-stage.ts` | Zero shift tables; only org-wide `lateAfterTime` & `gracePeriodMinutes` | Implement `shifts`, `shift_assignments`, overnight shift date-anchoring, grace/early-out/OT rules |
| 63 | Scheduling | Workforce Rosters, Swaps, Staffing & Conflict Checks | MISSING | P1 | Not found in `src/` | Zero scheduling builder, conflict detection, min-rest checks, or schedule publishing | Build roster engine with conflict, leave-awareness, and minimum-rest validation |
| 64 | Scheduling | Public Holidays & Workweek Calendars | MISSING | P1 | Not found in `src/` | Zero country/branch holiday or weekly-off calendars | Add `work_calendars` and `public_holidays` scoped by org/country/branch |
| 65 | Payroll | Salary Profile Management | BROKEN | P0 | `api/payroll/salary/**`, `salary.repository.ts:55-70`, `dashboard/payroll/page.tsx:124` | Cross-tenant `employeeId` injection; in-place overwrite destroys history; effective dates ignored; `/dashboard/payroll/salary` is 404; wrong RBAC permissions | Validate employee org, version effective-dated rows, build `/dashboard/payroll/salary` UI, enforce `payroll.salary.*` |
| 66 | Payroll | Payroll Periods & Runs Lifecycle | PARTIALLY IMPLEMENTED | P1 | `api/payroll/periods/**`, `payroll.service.ts:41-44`, `RunDetailsClient.tsx:99`, `dashboard/payroll/page.tsx:28` | No `start <= end` or overlap check; `/periods/new` is 404; `createRun` returns `CANCELLED` run; Recalculate in `REVIEW` fails 400 | Validate period bounds & non-overlap, build create period UI, fix `CANCELLED` & `REVIEW` recalculation |
| 67 | Payroll | Payroll Calculation Engine | BROKEN | P0 | `src/modules/payroll/engine/payroll-engine.ts:17-259` | Ignores `unpaidLeaveDays`; gross/deduction/net mismatch; pays inactive/resigned staff; ignores `workingHoursPerDay`; intermediate rounding drift; mixes currencies; zero DB tx; unchecked optimistic lock; no audit log | Fix accounting identity (`Gross = Basic+Allow+OT`, `Deductions = Fixed+Unpaid+Statutory`, `Net = Gross-Deductions`), deduct unpaid leave, filter active staff, run in DB tx with checked optimistic lock & audit log |
| 68 | Payroll | Multi-Currency & BHD/INR Precision | BROKEN | P0 | `money.service.ts:7,22`, `schema.ts:566-673`, `dashboard/payroll/**` | Hardcoded 2-decimal `SCALE=100` & `numeric(14,2)` breaks 3-decimal BHD/KWD/OMR; UI hardcodes `$`; mixed-currency runs corrupted | Refactor `MoneyService` to currency-aware scale (`0/2/3`), migrate DB to `numeric(18,4)`, format via `Intl.NumberFormat`, restrict runs per currency |
| 69 | Payroll | Payroll Approval, Payment & Locking State Machine | BROKEN | P0 | `payroll.service.ts:139-173`, `dashboard/payroll/runs/[id]/actions.ts:30-42` | `lockRunAction` bypasses `payroll.pay`; no maker-checker; non-transactional lock-before-payslip-insert; `payslipNumber` omits `runId` (23505 crash on 2nd run in month) | Enforce `payroll.pay` separately, wrap lock + payslip generation in single DB transaction, include run sequence in `payslipNumber` |
| 70 | Payroll | Payslip Generation, Viewing & Bulk Export | PARTIALLY IMPLEMENTED | P1 | `dashboard/payroll/payslips/**`, `api/payroll/runs/[id]/payslips/route.ts` | HTML print only (no PDF/ZIP); UI table math disagrees with `totalDeductions`; reads live mutable employee metadata; `manager` RBAC escalation | Freeze employee snapshot on payslip, fix deduction display, add server-side PDF & bulk ZIP, enforce `payroll.payslip.read` |
| 71 | Payroll | Variable Pay, Bonuses, Loans, Advances, Arrears, Late Deductions, EOSB | MISSING | P1 | `src/db/schema.ts` | Zero schema or engine support | Add `payroll_adjustments`, `employee_loans`, `eosb_calculations`, pro-rata & late deduction rules |
| 72 | Payroll | Bank Payment Files (WPS SIF / NEFT) & Payment Tracking | MISSING | P1 | Not found in `src/` | No WPS SIF or bank file export; no per-employee payout reference tracking | Add country-specific WPS/NEFT exporters & `payroll_payouts` tracking table |
| 73 | Payroll | Dry-Run Previews, Reversals, GL Exports & Cost Centers | MISSING | P2 | Not found in `src/` | Mutates DB directly on calculate; no void/reversal; no GL or cost-center reporting | Add read-only preview mode, reversal workflow, cost-center FK, and GL export |
| 74 | Reports | CSV Report Exports & Reports UI | BROKEN | P1 | `api/reports/export/route.ts`, `dashboard/reports/page.tsx:189` | UI passes `domain="payroll"` (400 error); `manager` RBAC escalation; exports `DRAFT`/`CANCELLED` runs; float drift; CSV formula & header injection; OOM risk | Fix domain key, enforce domain RBAC + audit log, filter approved/locked runs, fix CSV/header sanitization, stream responses |
| 75 | Reports | Attendance JSON Reports (`/api/reports/generate`) | BACKEND ONLY | P2 | `api/reports/generate/route.ts:85-87,168-185` | Unused by UI; `site` counts `absent` as present; `monthly` drops last day in UTC+ timezones | Move to `ReportsService`, fix absent count & UTC date math, wire into Reports UI |
| 76 | Reports | XLSX & PDF Report Generation | MISSING | P2 | `package.json:31` (`exceljs`), `src/modules/reports/README.md` | Zero XLSX/PDF generation despite `exceljs` installed & marketed on pricing page | Implement `ReportsService` XLSX/PDF generators or remove false marketing claims |
| 77 | Reports | Operational & HR Analytics Reports | MISSING | P2 | Not found in `src/` | Missing Late, Absence, Overtime, Employee, Shift, Biometric, Audit export reports | Build domain report services & dashboard charts |
| 78 | Reports | Tenant Audit Logs Viewer | BROKEN | P1 | `src/app/dashboard/audit-logs/page.tsx:28-29,44`, `api/audit-logs/route.ts:30` | Crashes immediately (`logs.filter is not a function`); unbounded `limit`; orphaned from sidebar; raw `userId` UUIDs | Unwrap `res.data`, clamp `limit <= 200`, add sidebar link, join actor names & display `details` |
| 79 | Localization | Multi-Language i18n (Arabic + South Indian Scripts) | MISSING | P1 | `package.json`, `src/db/schema.ts:34` | 0% translated; no i18n library; `organizations.language` unused | Adopt `next-intl` with message catalogs for `en`, `ar`, `ta`, `ml`, `kn`, `te` |
| 80 | Localization | Arabic RTL Layout & Regional Fonts | MISSING | P1 | `src/app/layout.tsx:18`, `app-shell.tsx:85-86`, `globals.css:8-9` | Hardcoded `<html lang="en">` and physical CSS (`left-0`, `border-r`); no Arabic/Indic fonts | Set dynamic `dir="rtl"`, migrate to Tailwind logical properties (`start-*`, `ms-*`), load Google/local Arabic & Indic fonts |
| 81 | Localization | Timezone, Date Formats & Regional Calendars | BROKEN | P1 | `src/utils/index.ts:74`, `dashboard/page.tsx:81,363`, `onboarding/page.tsx:315-321` | UTC `toDateString()` & server-TZ RSC/exports; `dateFormat` stripped; missing `Asia/Kolkata`, `Qatar`, `Kuwait`, `Muscat`; no Hijri calendar | Centralize org-timezone date utilities, validate IANA TZ, persist `dateFormat`, add GCC/IST TZ presets & Hijri option |
| 82 | Localization | GCC & South India Statutory Compliance Engine | MISSING | P1 | Not found in `src/` | Zero GOSI/SIO/GPSSA/EOSB/WPS/Ramadan or EPF/ESIC/PT/LWF/TDS rule engines | Build pluggable country/state compliance modules validated by local labor counsel |
| 83 | Integrations | Email / SMS / WhatsApp / In-App / Push / Webhooks | PLACEHOLDER / MOCK | P1 | `settings/page.tsx:148-156,319-447`, `app-topbar.tsx:74-80`, `api/auth/forgot-password/route.ts` | Config/UI toggles & `<Bell>` & `Math.random()` API keys only; zero delivery providers, queues, retries, or tracking | Integrate real transactional email (Resend/SES/SMTP with encrypted creds), notification queue, and real in-app inbox |
| 84 | Frontend | Tenant Admin User Management | BROKEN | P1 | `components/dashboard/admin-form.tsx:24,55`, `dashboard/admins/page.tsx:101-114`, `api/admins/[id]/route.ts:242` | Blank password on edit sends `""` → fails 400; orphaned from sidebar; soft-delete allows self/last-admin deletion & user can still login | Omit empty password on submit, add sidebar link, prevent self/last-admin delete, block `deletedAt` login |
| 85 | Frontend | Form Validation Error Rendering | BROKEN | P1 | `src/components/ui/form.tsx:8-21,71-79`, `signup/page.tsx:116`, `admin-form.tsx:80`, `site-form.tsx:111` | `FormMessage` ignores RHF `fieldState.error`; `<Form {...form}>` skips `<FormProvider>` → field errors never render | Fix `Form` to accept RHF `FormProvider` props and make `FormMessage` render `fieldState.error?.message` |
| 86 | Frontend | Profile Page & Marketing Contact Forms | PLACEHOLDER / MOCK | P2 | `dashboard/profile/page.tsx:45-51,98,122`, `src/app/page.tsx:28-40`, `contact/page.tsx:14-26` | Profile save makes zero API calls & shows `"Invalid Date"`; contact forms use `setTimeout` mocks | Implement `PATCH /api/auth/me` + `createdAt` + change password; wire contact API |
| 87 | Frontend | White-Label Branding (`BrandingProvider`) | FRONTEND ONLY | P3 | `src/components/BrandingProvider.tsx` | Written but never imported/mounted anywhere; no branding UI in Settings | Mount in `dashboard/layout.tsx` and expose logo/colors in Settings, or remove dead file |
| 88 | Infra & QA | Structured Application Logger | IMPLEMENTED | P3 | `src/lib/logger.ts:1-70` | Stdout only; no external log sink/APM correlation | Forward structured JSON logs to log aggregator & add trace IDs |
| 89 | Infra & QA | Automated Test Suite & CI/CD Quality Gates | PARTIALLY IMPLEMENTED | P1 | `vitest.config.ts`, `src/**/*.test.ts`, repo root (no `.github/workflows`) | 3/8 pure unit suites pass (1 tautological); 5/8 hit real `DATABASE_URL` (2 no cleanup); zero HTTP/browser E2E; zero CI/CD | Isolate test DB, fix tautological/polluting tests, add HTTP & Playwright E2E + GitHub Actions CI |
| 90 | Infra & QA | Live DB Migration Parity, Cloud Backups & Hosting Runtime | UNVERIFIED | P1 | `.env.local` (live Neon DB untouched), no `vercel.json` / IaC | Live Neon schema parity, 5 DB-mutating Vitest suites, PITR backups, and hosting config cannot be safely verified without isolated staging | Provision isolated staging DB, verify `drizzle-kit migrate`, document & test backup restore drill |

### Feature Matrix Status Tally (Verified Exact Counts)
| Classification | Count | % of 90 Audited Features |
|---|---|---|
| **IMPLEMENTED** | 5 | 5.6% |
| **PARTIALLY IMPLEMENTED** | 22 | 24.4% |
| **FRONTEND ONLY** | 1 | 1.1% |
| **BACKEND ONLY** | 1 | 1.1% |
| **PLACEHOLDER / MOCK** | 3 | 3.3% |
| **BROKEN** | 27 | 30.0% |
| **MISSING** | 29 | 32.2% |
| **UNVERIFIED** | 2 | 2.2% |
| **TOTAL** | **90** | **100.0%** |

**Severity Breakdown across 90 Features:** `P0 = 18` | `P1 = 47` | `P2 = 19` | `P3 = 6`

---

## 26. Critical Issues Register (Prioritized P0 & P1 Blockers)

| ID | Issue | Severity | Evidence | Impact | Recommended Fix | Dependencies |
|---|---|---|---|---|---|---|
| **CRIT-01** | **Cross-Tenant Leave Request & Employee PII Data Breach** | **P0** | `src/modules/leave/repository/leave-request.repository.ts:56-70`, `src/app/dashboard/leave/page.tsx:17` | Any tenant loading `/dashboard/leave` or filtering `GET /api/leave/requests` retrieves **all organizations'** leave requests and full `employees` rows (`governmentId`, `email`, `phone`, `enrollmentPhoto`). | Accumulate Drizzle conditions into an array and pass a single `.where(and(...conditions))`; add automated cross-tenant isolation tests. | Leave Module |
| **CRIT-02** | **Complete Face Authentication Bypass (100% Effective FAR)** | **P0** | `src/modules/attendance-engine/stages/authentication-stage.ts:68-71`, `decision-stage.ts:20-26`, `api/attendance/punch/route.ts:91` | Supplying `authMethod: "FACE"` + `employeeCode` with no/wrong descriptor records a valid punch (`ACCEPTED_WITH_WARNING`, `success: true`). Anyone can punch in for any employee. | Set `context.outcome = "REJECTED"` in `AuthenticationStage` whenever face auth fails; never resolve employee from untrusted `employeeCode` during `FACE` auth. | Attendance Engine |
| **CRIT-03** | **Zero ACID Database Transactions (`neon-http` Driver)** | **P0** | `src/db/index.ts:2,16-17`, `leave.service.ts`, `payroll-engine.ts`, `payroll.service.ts`, `attendance-engine.repository.ts:131` | Multi-step leave balance updates, payroll calculations, run locking + payslip inserts, and punch writes execute non-atomically, causing permanent financial & balance corruption on failure/concurrency. | Switch to `@neondatabase/serverless` `Pool` (`drizzle-orm/neon-serverless`) or transactional driver; wrap all multi-write workflows in `db.transaction()` and check optimistic lock returns. | DB Layer, Leave, Payroll, Attendance |
| **CRIT-04** | **Cross-Tenant `employeeId` Injection in Leave & Payroll Salary** | **P0** | `src/modules/leave/service/leave.service.ts:15-105`, `src/modules/payroll/services/salary.service.ts:10-47`, `salary.repository.ts:38-82` | Org A can submit leave requests, create balances, and configure/probe salary profiles referencing Org B's `employeeId`. | Verify `EmployeeRepository.findById(employeeId, organizationId)` in `LeaveService`, `SalaryService`, and `EmployeeService` (for `siteId`/`departmentId`), plus composite tenant FKs. | Employees, Leave, Payroll |
| **CRIT-05** | **Payroll Financial & Accounting Corruption (Unpaid Leave Paid + Double-Counted Deductions + Payslip Mismatch)** | **P0** | `src/modules/payroll/engine/payroll-engine.ts:158-163,196,226-236`, `payroll.service.ts:166`, `payslips/[employeeId]/page.tsx:155-170` | Approved unpaid leave and unlogged absences are paid 100%; `run.grossTotal - run.deductionTotal !== run.netTotal`; rendered payslip deductions don't sum to `Total Deductions`; inactive/resigned staff paid. | Include `unpaidLeaveDays` in deduction calculation; fix accounting identity across engine, runs, and payslips; filter `status === "active" && isActive === true`. | Payroll, Attendance Summary, Leave |
| **CRIT-06** | **GCC 3-Decimal Currency Failure (`BHD`/`KWD`/`OMR`)** | **P0** | `src/modules/payroll/services/money.service.ts:7,22`, `src/db/schema.ts:566-673`, `src/modules/payroll/validators.ts:5,11,19-22` | Throws `Invalid money format` on 3-decimal amounts (e.g., `125.500 BHD`); DB `numeric(14,2)` truncates fils/baisa; UI hardcodes `$`; multi-currency runs sum heterogeneous currencies. | Refactor `MoneyService` to currency-aware scale (`0/2/3`), migrate monetary DB columns to `numeric(18,4)`, enforce single currency per run, format with `Intl.NumberFormat`. | DB Migrations, Payroll, UI |
| **CRIT-07** | **Multi-Run Payslip Number Collision Permanently Locks Run With Zero Payslips** | **P0** | `src/modules/payroll/services/payroll.service.ts:139-173`, `src/db/schema.ts:686` | `lockRun` locks run & period **before** inserting payslips, and omits `runId` from `PS-YYYYMM-0001`. Any 2nd run in the same month crashes with `23505`, permanently locking the run with 0 payslips. | Include unique run suffix in `payslipNumber`, insert payslips + lock atomically inside `db.transaction()`. | CRIT-03, Payroll |
| **CRIT-08** | **Service Worker Caches All Authenticated API Responses & Biometrics** | **P0** | `public/sw.js:14-25` | Every `GET` request (`/api/attendance/kiosk-sync`, `/api/employees`, `/api/payroll/*`, `/api/faces/register`) is stored in unencrypted Cache Storage and never cleared on logout — leaks PII & biometrics on shared devices. | Never cache `/api/*` or authenticated HTML pages in `sw.js`; cache only static assets & self-hosted models; clear caches on logout. | PWA, Auth, Kiosk |
| **CRIT-09** | **RBAC Privilege Escalations Across Reports, Payroll & Kiosk Sync** | **P0** | `api/reports/export/route.ts:43`, `api/payroll/salary/[employeeId]/route.ts:14`, `api/payroll/runs/[id]/payslips/route.ts:14`, `actions.ts:30-42`, `api/attendance/kiosk-sync/route.ts` | `manager` downloads all salaries & payslips; `lockRunAction` runs `payRun` without `payroll.pay`; `viewer` dumps all org biometric templates via `kiosk-sync`. | Enforce domain-specific permissions (`payroll.export`, `payroll.salary.read`, `payroll.payslip.read`, `payroll.pay`, kiosk admin permission) on every endpoint & server action. | RBAC, Payroll, Reports, Kiosk |
| **CRIT-10** | **Global `KIOSK_PROVISIONING_KEY` & Plaintext Biometric Exposure** | **P0** | `api/attendance/kiosk-sync/route.ts:10-19,43-90,123`, `api/faces/register/route.ts:160,230`, `schema.ts:191` | Single global env key grants cross-tenant biometric extraction & 12h token minting for ANY org; plaintext 128-d embeddings stored in DB/`localStorage` and returned in APIs; `kioskToken` passed in URL query string. | Replace global key with per-tenant/per-device revocable provisioning secrets, bind `allowedSiteId` + `type: "kiosk"`, encrypt embeddings at rest, strip raw embeddings from API responses. | Auth, Biometrics, Kiosk |
| **CRIT-11** | **Global Unique Constraints Break Multi-Tenancy & Rejoining** | **P0** | `src/db/schema.ts:165-166,330` | `employees.employeeCode`, `employees.governmentId`, and `systemSettings.key` are globally unique across all tenants — Tenant A blocks Tenant B and can probe other tenants' IDs. | Migrate to partial composite unique indexes `(organization_id, employee_code) WHERE deleted_at IS NULL`, `(organization_id, government_id) WHERE deleted_at IS NULL`, `(organization_id, key)`. | DB Migrations |
| **CRIT-12** | **Stateless JWT Without Revocation & Soft-Deleted Users Can Still Login** | **P0** | `src/lib/auth.ts:24-99,184-202`, `api/auth/login/route.ts:39-90`, `api/auth/me/route.ts:15-24` | Logged-out/deleted/demoted users keep valid 24h JWTs; soft-deleted users & deleted orgs can still log in; Support Mode JWT stays valid 24h instead of 2h. | Wire `sessions` table or Redis session/JTI revocation, check `isNull(users.deletedAt)` & org status on login/session check, set 2h JWT `exp` on Support Mode. | Auth, Platform Admin |
| **CRIT-13** | **Zero Liveness Detection / Anti-Spoofing (PAD) & Inverted Face Threshold** | **P0** | `attendance/page.tsx:122,409-425`, `authentication-stage.ts:51`, `persist-stage.ts:77`, `operations.service.ts:89` | Printed photo/phone screen passes enrollment & punch; server (`<=0.40`) vs. offline (`<=0.60`) inverted thresholds; `confidenceScore` stores distance causing Ops Hub to flag 100% of valid punches. | Implement PAD/liveness + server challenge nonce; unify distance threshold; store true similarity score (`1 - dist` or separate `faceDistance` column) and fix Ops Hub check. | CRIT-02, Biometrics, Operations |
| **CRIT-14** | **No Maker-Checker Separation & Mutable Non-Ledger Leave Balances** | **P0** | `payroll.service.ts:74-96`, `leave.service.ts:63,110-154`, `schema.ts:455-475` | Single admin can create, calculate, approve, pay, and lock payroll; leave balances use mutable floats with broken `maxCarryForward` & client-controlled `requestedDays`. | Enforce `approverId !== createdBy`; compute `requestedDays` server-side; replace mutable balance counters with auditable `leave_ledger` table. | CRIT-03, Payroll, Leave |
| **CRIT-15** | **Broken Platform Support Mode on Core Dashboards** | **P0** | `dashboard/page.tsx:75`, `dashboard/leave/page.tsx:12`, `dashboard/payroll/page.tsx:12` | Platform operators entering Support Mode (`organizationId: null`, `supportTenantId: "<id>"`) are redirected to `/login` or blocked with 403. | Consistently resolve tenant via `getTenantId(session)` / `requireActiveTenantContext()` across all tenant pages & APIs. | Platform Admin, Dashboard |
| **CRIT-16** | **Broken Core UI Pages & Forms (Audit Logs Crash, Empty Attendance Table, 400 Payroll Export, 404 Links, Invisible Form Errors)** | **P1** | `dashboard/audit-logs/page.tsx:28-44`, `dashboard/attendance/page.tsx:68-92`, `dashboard/reports/page.tsx:189`, `dashboard/payroll/page.tsx:28,124`, `components/ui/form.tsx:8-79`, `employee-form.tsx:106`, `admin-form.tsx:24,55` | Audit Logs crashes at runtime; Attendance table & filters are always empty; Payroll Detail CSV fails 400; Salary & New Period links are 404; form validation errors never display; Dept `"None"` & blank admin password fail 400. | Fix API response unwrapping, query param names, domain key, `Form`/`FormMessage`, sentinel values, and missing routes. | Frontend, API Standards |
| **CRIT-17** | **Broken Employee Deactivation, Multiple Punches, Rapid IN→OUT & Offline Kiosk Sync** | **P1** | `dashboard/employees/page.tsx:110`, `employee-validation-stage.ts:34`, `attendance-engine.repository.ts:82-95`, `duplicate-stage.ts:26`, `attendance/page.tsx:128-218` | Disabled employees still punch; multiple punches corrupt open-log lookup; rapid IN→OUT not blocked; kiosk offline sync never wired & books punches to sync date. | Unify `status`/`isActive`, fix `findOpenAttendanceLog` & `DuplicateStage`, wire kiosk sync & `capturedAt` date bucketing. | Attendance Engine, Kiosk, Employees |
| **CRIT-18** | **Destructive `ON DELETE CASCADE` on Historical Financial/Attendance Tables & Offboarded Faces Left in Pool** | **P1** | `src/db/schema.ts:232,635-636,666-667`, `employee.repository.ts:132-144`, `attendance-engine.repository.ts:29-37` | Hard-deleting an employee or salary setting wipes locked payslips & attendance history; soft-deleted employees stay in live face matching pool. | Switch historical FKs to `ON DELETE RESTRICT`; deactivate `face_profiles` & `attendance_credentials` on employee offboarding; filter active employees in face matching. | DB Migrations, Employees, Biometrics |
| **CRIT-19** | **Missing Real Email/Notifications, Broken Password Reset/Invite UI & Plaintext Secrets** | **P1** | `api/auth/{forgot-password,invite}/route.ts`, `api/settings/route.ts:146`, `auth.service.ts:105` | Production password resets do nothing; `/reset-password` & `/accept-invitation` pages missing; SMTP passwords & reset/invite tokens stored plaintext in DB. | Encrypt SMTP credentials at rest, hash reset/invite tokens, integrate transactional email provider, create missing auth pages. | Auth, Integrations |
| **CRIT-20** | **Unsafe DB-Mutating Test Suite (2 Suites Pollute Real DB With Zero Cleanup) & Missing CI/CD** | **P1** | `src/e2e/full-workflow.test.ts`, `src/modules/attendance-engine/__tests__/kiosk-device-uat.test.ts`, `payroll-financial-reconciliation.test.ts:201` | Running `npm test` permanently pollutes `.env.local`'s DB; payroll reconciliation test has tautological assertions; zero GitHub Actions CI or HTTP API tests. | Enforce `TEST_DATABASE_URL` guard, add cleanup/rollback fixtures, replace tautological tests, add CI workflow & HTTP/E2E tests. | QA, DevOps |
| **CRIT-21** | **External GitHub Pages CDN SPOF for Face Models & 10 req/min Kiosk IP Rate Limit** | **P1** | `attendance/page.tsx:69`, `face-registration.tsx:23`, `api/attendance/punch/route.ts:21` | Third-party GitHub Pages outage breaks every kiosk globally; 10 req/min/IP blocks normal office shift check-ins. | Self-host models under `public/models/` with SRI/SW precache; rate-limit kiosks by `kioskId` with appropriate burst limits. | Biometrics, Rate Limiting |
| **CRIT-22** | **CSV Formula Injection Bypass, `Content-Disposition` Header Injection & Unbounded Export OOM** | **P1** | `src/app/api/reports/export/route.ts:10-21,295`, `api/audit-logs/route.ts:30`, `api/attendance/route.ts:29` | Leading space/newline bypasses CSV sanitization; unsanitized query params injected into HTTP header; unbounded `limit` & non-streaming CSV cause OOM DoS. | Sanitize leading whitespace/newlines, whitelist filename characters, clamp `limit`, enforce max date range & stream CSV exports. | Reports, API Layer |

---

## 27. Technical Debt Register

| ID | Category | Location | Description | Severity |
|---|---|---|---|---|
| **TD-01** | Architecture Violation | 24 API routes + 6 UI pages/layouts (Section 18.1) | Direct `@/db` SQL imports violating `AGENTS.md` Repository Pattern & "No SQL in Components / Route Handlers". | P1 |
| **TD-02** | Dead Code & Stray Binary | `src/app/dashboard/child.zip` (24 KB), `src/modules/attendance/service/attendance.service.ts` (313 LOC), `src/hooks/useFaceRecognition.ts`, `src/components/BrandingProvider.tsx`, `src/modules/reports/README.md`, `scratch/test-apis.ts` | Stray backup zip committed inside App Router; dead legacy attendance service (with cross-tenant bug!); unmounted provider; misleading README. | P2 |
| **TD-03** | Dead Database Tables | `sessions`, `login_history`, `face_profile_images`, `projects`, `subscriptions`, `system_settings` (`src/db/schema.ts`) | 6 of 26 tables have zero active production writers/readers (`SystemHealthService` reads empty `sessions` → `activeSessions: 0`). | P2 |
| **TD-04** | API Contract Drift | `src/app/api/**` | 4 incompatible JSON error/response envelopes across 60 routes; 7+ routes leak raw Drizzle/Postgres `error.message` and omit `isValidUuid` / `handleApiError`. | P1 |
| **TD-05** | Type & Constant Drift | `src/types/index.ts:2`, `src/constants/index.ts:8-9`, `src/db/schema.ts:174` | `EmployeeStatus` omits `"suspended"`; `USER_ROLES` omits `"manager"`/`"viewer"`; `employees` has redundant `department` (varchar) + `departmentId` and `status` + `isActive`. | P2 |
| **TD-06** | Unused Org Config Columns | `organizations.{attendanceMode, allowMultiplePunches, autoCheckout, autoCheckoutTime, faceLightingThreshold, faceMinSize, faceCaptureDelaySeconds, faceRetryAttempts, language, dateFormat}` | 10 schema columns & UI settings are ignored by `AttendanceEngine` or stripped by `PUT /api/settings`. | P2 |
| **TD-07** | ESLint Warnings & Duplication | 79 ESLint warnings across 29 files; duplicate `admin/loading.tsx` == `dashboard/loading.tsx`; duplicate `skeleton.tsx` & `skeletons.tsx`; 3 conflicting hardcoded pricing tables; 5 unnecessary `"use client"` marketing pages | High maintenance drag, unused imports, missing hook dependencies, conflicting UI themes (`slate-900` vs `#0e0e11`). | P3 |
| **TD-08** | Missing Navigation & UI States | `dashboard/layout.tsx:11-21`, multiple dashboard pages | `/dashboard/admins`, `/dashboard/departments`, `/dashboard/audit-logs` missing from sidebar; native `confirm()` used; several pages fall through to empty state on fetch error. | P2 |
| **TD-09** | Lockfile & Config Hygiene | Root `package-lock.json` + untracked `pnpm-lock.yaml`, `vitest.config.ts` CJS loader warning, hardcoded `/api/version` (`1.0.0` vs `package.json` `0.1.0`) | Dual lockfiles risk build drift; Vite native config loader deprecation warning. | P3 |

---

## 28. Missing Features Register (Against GCC & South India SaaS Product Vision)

| ID | Domain | Missing Capability | Priority | Target Market Impact |
|---|---|---|---|---|
| **MF-01** | Localization | Multi-language i18n (`ar`, `ta`, `ml`, `kn`, `te`) & Arabic RTL layout + regional script fonts | P1 | Mandatory for GCC (Arabic) & South India frontline/HR adoption |
| **MF-02** | Compliance | Country/State Statutory Policy Engine (GCC: SIO, GOSI, GPSSA, EOSB, WPS SIF, Ramadan hours; South India: EPF, ESIC, state-specific PT & LWF, TDS) | P1 | Mandatory legal requirement to sell payroll in GCC & South India |
| **MF-03** | Scheduling | Shift Templates, Overnight/Rotating/Split/Flexible Shifts, Workforce Rosters, Swaps, Minimum Rest & Holiday Calendars | P1 | Core requirement for hospitality, retail, security, manufacturing, healthcare |
| **MF-04** | Biometrics | Active/Passive Liveness Detection (PAD), Multi-Face Rejection, Encrypted Templates & Third-Party Biometric Terminals (ZKTeco/Hikvision/Suprema) | P0/P1 | Prevents buddy-punching fraud & supports enterprise wall-mounted devices |
| **MF-05** | HRMS | Employee Lifecycle (Probation, Confirmation, Promotion, Transfer, Resignation, Termination, Final Settlement, Rejoining), Contracts, Bank Details, Documents & Expiry Alerts | P1 | Essential for GCC visa/Iqama/CPR/Emirates ID compliance & HR ops |
| **MF-06** | HRMS / ESS | Employee Self-Service (ESS) Portal & Mobile Experience (`employee` role, `users ↔ employees` link, mobile punch, leave request, payslip download) | P1 | Required for modern SaaS adoption & reducing HR admin load |
| **MF-07** | Approvals | Configurable Multi-Level Approval Engine (Manager → Dept → HR, delegation, SLA escalation) for Leave, Regularization, OT, Swaps, Profile Changes | P1 | Enterprise governance & manager autonomy |
| **MF-08** | Leave | Auditable Leave Ledger, Accrual & Carry-Forward Engine, Expiry, Encashment, Half-Day/Hourly Leave, Leave Calendar & Team Availability | P1 | Accurate statutory leave compliance & payroll reconciliation |
| **MF-09** | Payroll | Variable Pay, Bonuses, Loans/EMI, Advances, Arrears, Late Deductions, Pro-Rata, Reversals, Dry-Run Preview, PDF/Bulk Payslips, GL & Cost Centers | P1 | Required for real-world monthly payroll operations |
| **MF-10** | Integrations | Transactional Email, SMS, WhatsApp, In-App & Push Notifications, Cloud Object Storage (S3/R2/Blob), Background Job Queue, Developer API/Webhooks | P1 | Required for password reset, approvals, alerts, document storage & async jobs |
| **MF-11** | Attendance | RFID, NFC, Fingerprint, Break Tracking, Early Departure Rules, Attendance Period Locking, Bulk API/CSV Imports | P2 | Expands industry & hardware coverage |
| **MF-12** | Reporting | XLSX (`exceljs`) & PDF Exports, Late/Absence/Overtime/Employee/Shift/Biometric/Audit Analytics Reports | P2 | Operational visibility & auditor compliance |

---

## 29. Recommended Remediation Roadmap

### Phase 0: Critical Security & Data-Integrity Blockers (Priority: **P0 — Immediate**)
- **Tasks:**
  1. Fix `LeaveRequestRepository.list()` sequential `.where()` overwrite using `and(...conditions)` (CRIT-01).
  2. Fix `AuthenticationStage` to reject failed face verification (`outcome = "REJECTED"`) and disallow untrusted `employeeCode` fallback in `FACE` mode (CRIT-02).
  3. Migrate `src/db/index.ts` from `neon-http` to transactional `neon-serverless` `Pool` and wrap all multi-table mutations (`LeaveService`, `PayrollEngine`, `PayrollService`, `persistPunchTransaction`, `signup`, `accept-invite`) in `db.transaction()` with checked optimistic locks (CRIT-03).
  4. Enforce tenant ownership validation on `employeeId`, `siteId`, and `departmentId` in `LeaveService`, `SalaryService`, and `EmployeeService` (CRIT-04).
  5. Fix RBAC escalations on `/api/reports/export`, `/api/payroll/salary/[employeeId]`, `/api/payroll/runs/[id]/payslips`, `lockRunAction`, `/api/attendance/kiosk-sync`, `/api/leave/payroll-summary`, and `/api/sites` (CRIT-09).
  6. Restrict `public/sw.js` to static assets only (never cache `/api/*`) and purge caches on logout (CRIT-08).
  7. Replace global `KIOSK_PROVISIONING_KEY` with per-tenant/per-device revocable credentials, enforce `type: "kiosk"` + `allowedSiteId`, encrypt `face_profiles.embedding` at rest, and strip raw embeddings from API responses (CRIT-10).
  8. Add session/JTI revocation, check `users.deletedAt` & org status on login/session validation, and fix Support Mode JWT `2h` expiry & `getTenantId()` across `/dashboard`, `/dashboard/leave`, and `/dashboard/payroll` (CRIT-12, CRIT-15).
  9. Migrate `employees.{employee_code, government_id}` and `system_settings.key` to composite tenant-scoped partial unique indexes; change historical payroll/attendance FKs from `CASCADE` to `RESTRICT` (CRIT-11, CRIT-18).
  10. Enforce Maker-Checker separation (`approverId !== createdBy`) on payroll approval and leave approval (CRIT-14).
- **Affected Modules:** `db`, `auth`, `rbac`, `leave`, `payroll`, `attendance-engine`, `reports`, `platform`, `public/sw.js`.
- **Dependencies:** None (must complete before any pilot or feature expansion).
- **Acceptance Criteria:** Zero cross-tenant read/write vectors; 0% face auth bypass; 100% of multi-write operations execute inside ACID transactions; `sw.js` caches zero `/api/*` paths; all P0 issues closed.
- **Test Requirements:** Automated cross-tenant penetration tests (Org A vs Org B across all 60 API routes), RBAC matrix HTTP tests, face bypass negative tests, transactional rollback tests.

### Phase 1: Build, Type-Check, Lint, Broken UI & Test Stabilization (Priority: **P1**)
- **Tasks:**
  1. Fix broken UIs & forms: `/dashboard/audit-logs` crash, `/dashboard/attendance` response unwrap & query params, `/dashboard/reports` `payroll_detail` key, `/onboarding` bugs, `Form`/`FormMessage` error rendering, `employee-form` `"none"` bug, `admin-form` blank password bug, `site-form` negative coordinate bug, dead 404 links (`/payroll/salary`, `/payroll/periods/new`), and remove `src/app/dashboard/child.zip` & dead files.
  2. Standardize all 60 API routes onto Repository Pattern (eliminate all 24 direct-DB route handlers and 6 direct-DB pages), `createApiResponse`, `handleApiError`, `isValidUuid`, `parseJsonBody`, and clamped pagination.
  3. Eliminate all 79 ESLint warnings; enforce strict `TEST_DATABASE_URL` guard and cleanup in all Vitest suites; replace tautological tests in `payroll-financial-reconciliation.test.ts`; add GitHub Actions CI (`type-check`, `lint`, `test`, `build`).
  4. Fix CSV formula injection bypass and `Content-Disposition` header injection; remove raw error message leak from `/api/health`.
- **Affected Modules:** All API routes, `src/components/ui/form.tsx`, dashboard pages, `vitest.config.ts`, `.github/workflows`.
- **Dependencies:** Phase 0.
- **Acceptance Criteria:** 0 TS errors, 0 ESLint warnings, 100% of tests run safely against isolated test DB, zero 400/404/crash regressions on core dashboard flows, CI green on every PR.
- **Test Requirements:** HTTP API integration test suite for all 60 routes + Playwright E2E smoke tests for login, onboarding, employees, attendance, leave, payroll, reports, audit logs.

### Phase 2: Attendance & Biometric Reliability (Priority: **P1**)
- **Tasks:**
  1. Self-host pinned face-api.js weights under `public/models/` with SRI & SW precaching (remove `justadudewhohacks.github.io` dependency).
  2. Implement active/passive liveness detection (PAD), multi-face rejection (`detectAllFaces`), landmark pose/blur/size quality checks, server-side challenge nonce, and descriptor replay defense.
  3. Unify face distance threshold semantics across server/client/UI; store distance and similarity unambiguously; fix `OperationsService` false positives (`FACE_LOW_CONFIDENCE`, `>50m`, no-op resolutions).
  4. Fix `findOpenAttendanceLog` (`isNull(checkOutTime)` + `orderBy`), `DuplicateStage` (block rapid IN→OUT), `ShiftStage` midnight `"24:xx"` bug, `employee.status`/`isActive` unification, and offboarded face deactivation.
  5. Wire client kiosk provisioning (`/api/attendance/kiosk-sync`) and IndexedDB offline queue sync (`/api/attendance/sync` using `capturedAt` date); fix kiosk rate-limiting by `kioskId`; build Admin PIN enrollment UI & alphanumeric kiosk code input.
  6. Add `pgvector` HNSW indexing (or site-partitioned matching) and configurable strict/warn geofence enforcement against `employee.siteId` & `sites.allowedDevices`.
- **Affected Modules:** `attendance-engine`, `operations`, `employees`, `sites`, `dashboard/attendance`, `attendance` kiosk, `faces`.
- **Dependencies:** Phase 0, Phase 1.
- **Acceptance Criteria:** Photo/video replay rejected; offline kiosk syncs cleanly across midnight; 100% of valid punches stop triggering false Ops anomalies; shared kiosk supports >100 punches/min without 429s.
- **Test Requirements:** Biometric PAD/spoof tests, FAR/FRR calibration benchmark on physical devices, offline-to-online sync E2E tests, concurrency/double-punch tests.

### Phase 3: Employee Lifecycle, Leave Ledger & Approval Completeness (Priority: **P1**)
- **Tasks:**
  1. Replace mutable `leave_balances` counters with an immutable `leave_ledger` (`numeric(6,2)`) transaction model; compute `requestedDays` server-side excluding weekends/holidays; support half-day/hourly leave, accrual, carry-forward jobs, expiry, and encashment.
  2. Build complete Leave UIs (Create Request, Leave Type CRUD, Balance Allocation/Adjustment, Leave Calendar/Team Availability).
  3. Implement Employee Lifecycle tables & flows: personal profile, reporting manager hierarchy, contracts, bank details (IBAN/IFSC), documents vault (S3/R2/Blob) with expiry reminders, probation/confirmation/promotion/transfer/resignation/termination/rejoining, and bulk CSV/XLSX import.
  4. Build Employee Self-Service (ESS) portal (`employee` role, `users ↔ employees` FK) and configurable multi-level Approval Engine (manager → dept → HR, delegation, SLA escalation) covering leave, attendance regularization, overtime, shift swaps, and profile changes.
  5. Integrate real transactional email (encrypted SMTP / Resend / SES), in-app notifications table + real `<Bell>` inbox, and build `/forgot-password`, `/reset-password`, and `/accept-invitation` pages.
- **Affected Modules:** `employees`, `departments`, `leave`, `approvals` (new), `notifications` (new), `auth`, `storage` (new).
- **Dependencies:** Phase 0, Phase 1.
- **Acceptance Criteria:** Leave balances reconstructible 100% from ledger entries; zero silent balance drift; real emails delivered for password reset, invites, and approvals; employees can self-serve leave/attendance/payslips.
- **Test Requirements:** Ledger invariant property tests, concurrent leave submit/approve/cancel race tests, multi-level approval routing tests, document upload security tests.

### Phase 4: Shift Scheduling & Payroll Completeness (Priority: **P1**)
- **Tasks:**
  1. Build Shift & Workforce Scheduling module: shift templates, overnight/rotating/split/flexible shifts, breaks, workweeks, public holiday calendars, rosters, swaps, conflict & minimum-rest checks, and attendance-vs-schedule reconciliation.
  2. Fix Payroll Engine financial core: currency-aware `MoneyService` (`0/2/3` decimals for BHD/KWD/OMR/INR/SAR/AED/QAR), `numeric(18,4)` DB schema, proper `unpaidLeaveDays` + unlogged workday deduction, fixed Gross/Deduction/Net identity, single-currency runs, active-employee filter, effective-dated salary history, and unique `payslipNumber` with run ID.
  3. Add variable pay, bonuses, loans/EMI, advances, arrears, late/early deductions, pro-rata hire/exit, EOSB/final settlement, dry-run previews, reversals, attendance period locking after payroll approval/lock, and server-side PDF/bulk ZIP payslips.
  4. Eliminate O(N/50) full-org scans in payroll batching; move payroll calculation & large exports to background job queue; implement `ReportsService` with `exceljs` XLSX, PDF, streaming CSV, and operational reports.
- **Affected Modules:** `scheduling` (new), `payroll`, `attendance-engine`, `reports`, `jobs` (new).
- **Dependencies:** Phase 0, Phase 1, Phase 2, Phase 3.
- **Acceptance Criteria:** `Gross - Deductions === Net` invariant holds across 100% of items, runs, and payslips in BHD (3 decimals) and INR (2 decimals); historical payroll 100% reproducible; overnight shifts calculate hours & OT accurately; locked periods block retroactive attendance/leave edits.
- **Test Requirements:** Penny/fils-exact financial reconciliation tests across BHD/INR/SAR/AED/USD, overnight & holiday OT tests, 1,000-employee async payroll benchmark.

### Phase 5: GCC & South India Localization & Compliance (Priority: **P1**)
- **Tasks:**
  1. Integrate `next-intl` with complete translation catalogs (`en`, `ar`, `ta`, `ml`, `kn`, `te`), dynamic `<html lang dir>`, Tailwind logical CSS properties for Arabic RTL, and Arabic/Indic web fonts.
  2. Centralize organization-timezone date/time/currency formatting (`Intl.DateTimeFormat`, `Intl.NumberFormat` including `en-IN` lakh/crore) and Hijri calendar display option; add all GCC & `Asia/Kolkata` timezones.
  3. Build pluggable `CountryComplianceModule` (backed by external local legal review):
     - **GCC Packs (BH, SA, AE, QA, KW, OM):** country-specific workweeks, Ramadan reduced-hour schedules, OT multipliers, social insurance (SIO, GOSI, GPSSA/ILOE, GRSIA, PIFSS, SPF), EOSB gratuity calculators, WPS SIF bank files, and CPR/Iqama/Emirates ID/QID/Civil ID document rules.
     - **South India Packs (TN, KL, KA, AP, TS):** EPF, ESIC, TDS slabs, state-specific Professional Tax (PT) & Labour Welfare Fund (LWF), state holiday packs, Aadhaar/PAN/UAN/IFSC validation, and NEFT/RTGS bank files.
- **Affected Modules:** `i18n` (new), `compliance` (new), `payroll`, `scheduling`, `employees`, all UI layouts/pages.
- **Dependencies:** Phase 3, Phase 4 + external GCC & Indian labor-law counsel validation.
- **Acceptance Criteria:** Full Arabic RTL visual QA pass with zero clipped layouts; accurate BHD/SAR/AED/INR payslips & WPS/EPF/PT test files signed off by regional payroll specialists.
- **Test Requirements:** RTL visual regression tests, country statutory golden-file calculation tests, WPS SIF schema validation tests.

### Phase 6: Enterprise Security, Infrastructure & Scalability (Priority: **P2**)
- **Tasks:**
  1. Add MFA (TOTP), SSO/SAML/OIDC option, custom tenant RBAC roles, Redis/Upstash distributed rate limiting, CSRF origin validation, nonce-based strict CSP, and immutable tamper-evident audit logs.
  2. Configure production deployment IaC (`vercel.json` / containers), observability (Sentry + OpenTelemetry `@vercel/otel` + structured log drain), automated Neon PITR backups + quarterly restore drills, read replicas for reporting, and table partitioning for `attendance_logs`/`attendance_events`.
  3. Implement third-party biometric terminal gateway (ZKTeco/Hikvision/Suprema ADMS), public developer API keys (hashed, scoped) & signed webhooks, and RFID/NFC support.
- **Affected Modules:** `auth`, `security`, `infra`, `observability`, `devices` (new), `webhooks` (new).
- **Dependencies:** Phase 0–5.
- **Acceptance Criteria:** External pentest clean (0 critical/high); verified PITR restore RTO/RPO; automated alerts on 5xx spikes & failed background jobs.
- **Test Requirements:** Load tests at 100 / 1,000 / 10,000 employees, failover/restore drill, OWASP ASVS security verification.

### Phase 7: Pilot Readiness & Production Validation (Priority: **P1 — Release Gate**)
- **Tasks:**
  1. Provision isolated staging & pilot environments with clean migration verification (`drizzle-kit migrate`), zero demo seed data, and rotated production secrets.
  2. Execute parallel payroll dry-run (shadow payroll) for 1–2 pilot customers against their existing payroll software for 2 full cycles (1 GCC BHD/AED tenant + 1 South India INR tenant).
  3. Conduct physical kiosk UAT (tablet camera, low light, offline disconnect/reconnect, rush-hour burst, PIN fallback) and legal/privacy sign-off (GCC PDPL, India DPDP).
- **Affected Modules:** All modules (end-to-end release gate).
- **Dependencies:** Phases 0–4 (minimum for attendance/HR pilot); Phase 5 required for GCC/South India payroll pilot.
- **Acceptance Criteria:** 100% shadow payroll reconciliation to the exact fil/paisa; zero P0/P1 defects open; physical kiosk FAR/FRR within target SLA; customer sign-off.
- **Test Requirements:** Full E2E UAT sign-off, shadow payroll reconciliation report, physical device UAT matrix.

---

## 30. Final Production Readiness Verdict

**VERDICT: NO-GO — NOT SAFE FOR A REAL CUSTOMER PILOT OR FIRST PAYING CUSTOMER.**

Although the codebase compiles cleanly (`tsc`, `eslint`, `next build`) and demonstrates solid architectural intentions in parts of the 11-stage attendance pipeline, immutable `attendance_events`, `PermissionService` abstraction, and `BigInt`-based `MoneyService`, **the repository currently contains active P0 multi-tenant data leaks, a complete face authentication bypass, zero database transactions, broken payroll financial calculations (including 3-decimal BHD failure and unpaid leave overpayment), service worker PII caching, and multiple crashing or unwired UI pages.**

### Minimum Mandatory Gate Before Pilot / First Paying Customer
1. **Before ANY real customer pilot (even free attendance-only pilot):** Complete **Phase 0**, **Phase 1**, and **Phase 2** in full (zero cross-tenant leaks, fixed face auth & PAD/liveness, transactional DB driver, safe `sw.js`, self-hosted models, working kiosk sync & `/dashboard/attendance` + `/dashboard/audit-logs`, isolated CI test DB).
2. **Before accepting the FIRST PAYING CUSTOMER (with Leave & Payroll in GCC / South India):** Additionally complete **Phase 3**, **Phase 4**, **Phase 5** (for the target customer's specific country/state), and **Phase 7** (shadow payroll reconciliation + legal review + backup/restore verification).
