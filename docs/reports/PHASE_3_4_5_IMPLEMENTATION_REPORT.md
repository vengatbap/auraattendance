# Aura Attendance V2 — Phases 3, 4 & 5 Implementation Report

**Date:** 2026-12-11  
**Baseline Migration:** `drizzle/0016_tired_vanisher.sql` (38 total database tables)  
**Architectural Compliance:** 100% Repository Pattern across `src/app/` (0 direct `@/db` imports in pages or API routes), RBAC via `PermissionService.can/cannot`, compliance audit logging via `AuditService.log()`.

---

## 1. Phase 3 — Employee Lifecycle, Leave Ledger, Multi-Level Approvals, Real Notifications & ESS

| Capability | Status | Key Code Paths |
| :--- | :--- | :--- |
| **Immutable Leave Ledger & Working-Day Engine** | IMPLEMENTED | `src/modules/leave/service/leave-ledger.service.ts`, `src/app/api/leave/ledger/route.ts`, `src/app/api/leave/balances/adjust/route.ts`, `src/app/dashboard/leave/balances/page.tsx` |
| **Real Transactional Email (Encrypted SMTP)** | IMPLEMENTED | `src/modules/notifications/email.service.ts` (uses `nodemailer`, decrypts AES-256-GCM tenant `smtpSettings` or falls back to `SMTP_*` env vars), wired into `AuthService.forgotPassword` & `InvitationService.inviteAdmin` |
| **In-App Notifications & Real Topbar Inbox** | IMPLEMENTED | `src/modules/notifications/notification.repository.ts`, `src/modules/notifications/notification.service.ts`, `src/app/api/notifications/route.ts`, `src/components/layout/app-topbar.tsx` |
| **Auth Recovery & Invite Pages** | IMPLEMENTED | `src/app/forgot-password/page.tsx`, `src/app/reset-password/page.tsx`, `src/app/accept-invitation/page.tsx` |
| **Employee Lifecycle & Documents Vault** | IMPLEMENTED | `src/modules/employees/repository/employee-lifecycle.repository.ts`, `src/app/api/employees/[id]/lifecycle/route.ts`, `src/app/api/employees/[id]/documents/route.ts`, `src/components/dashboard/employee-lifecycle-card.tsx` |
| **Configurable Multi-Level Approval Engine + Maker-Checker** | IMPLEMENTED | `src/modules/approvals/approval.service.ts`, `src/app/api/approvals/{policies,requests,requests/[id]/action}/route.ts`, `src/app/dashboard/approvals/page.tsx` |
| **Employee Self-Service (ESS) Portal & `employee` Role** | IMPLEMENTED | `src/lib/rbac.ts`, `src/app/api/ess/me/route.ts`, `src/app/dashboard/ess/page.tsx` |

### Key Governance Invariants Verified
- **Maker-Checker Enforcement:** Both `ApprovalService.actOnRequest` and `PayrollService.approveRun` / `LeaveService.approveRequest` reject self-approval (`actorUserId === requesterUserId`) with HTTP `403`.
- **Auditable Leave Ledger:** Every allocation, carry-forward, encashment, manual adjustment, approval debit, and cancellation refund writes an immutable row in `leave_transactions` with a `balance_snapshot` inside an ACID `db.transaction()`.
- **Holiday & Weekend Exclusion:** `calculateWorkingLeaveDays` excludes organization-specific weekend days (e.g., `[5, 6]` Fri/Sat in Bahrain/Saudi/Qatar/Kuwait/Oman; `[6, 0]` or `[0]` in UAE/India) and public holiday dates, and supports `0.5` half-day leave.

---

## 2. Phase 4 — Shift Scheduling, Payroll Precision & XLSX / PDF Exports

| Capability | Status | Key Code Paths |
| :--- | :--- | :--- |
| **Shift Templates (Standard, Overnight, Rotating, Split, Flexible)** | IMPLEMENTED | `src/modules/scheduling/scheduling.service.ts`, `src/app/api/scheduling/templates/route.ts`, `src/app/dashboard/scheduling/page.tsx` |
| **Conflict-Checked Roster Assignments & Min-Rest Validation** | IMPLEMENTED | `SchedulingService.createAssignment`, `validateRestPeriodHours`, `src/app/api/scheduling/assignments/route.ts` |
| **Regional Public Holiday Calendar & One-Click Seeder** | IMPLEMENTED | `SchedulingService.seedRegionalHolidays`, `src/app/api/scheduling/holidays/route.ts` |
| **Overnight & Holiday Overtime Reconciliation** | IMPLEMENTED | `calculateShiftDurationMinutes`, `reconcileAttendanceAgainstShift` |
| **Currency-Aware BigInt Payroll (3-dec BHD/KWD/OMR, 2-dec INR/SAR/AED/USD)** | IMPLEMENTED | `src/modules/payroll/services/money.service.ts`, `src/modules/payroll/engine/payroll-engine.ts` |
| **Server-Side XLSX (`exceljs`) & PDF (`pdf-lib`) Report Exports** | IMPLEMENTED | `src/modules/reports/service/export-generator.service.ts`, `src/app/api/reports/export/route.ts?format=csv|xlsx|pdf`, `src/app/dashboard/reports/page.tsx` |
| **Server-Side Immutable PDF Payslips** | IMPLEMENTED | `src/app/api/payroll/runs/[id]/payslips/[employeeId]/pdf/route.ts`, wired on `payslips/[employeeId]/page.tsx` & ESS |
| **GCC WPS SIF & South India NEFT Bank Files** | IMPLEMENTED | `ComplianceService.generateWpsSif`, `ComplianceService.generateIndiaNeftCsv`, `src/app/api/payroll/runs/[id]/bank-export/route.ts` |

---

## 3. Phase 5 — Arabic RTL, 6-Language i18n & GCC / South India Statutory Compliance

| Capability | Status | Key Code Paths |
| :--- | :--- | :--- |
| **6-Language Translation Catalogs (`en`, `ar`, `ta`, `ml`, `kn`, `te`)** | IMPLEMENTED | `src/modules/i18n/translations.ts`, `src/modules/i18n/locale-provider.tsx` |
| **Dynamic SSR `<html lang dir="rtl|ltr">` & Topbar Switcher** | IMPLEMENTED | `src/app/layout.tsx`, `src/components/layout/app-topbar.tsx` |
| **Hijri Calendar & Indian Lakh/Crore Number Formatting** | IMPLEMENTED | `src/modules/i18n/format.ts` |
| **GCC Statutory Packs (BH, SA, AE, QA, KW, OM)** | IMPLEMENTED *(Requires local legal counsel sign-off)* | `src/modules/compliance/gcc-rules.ts` (SIO, GOSI, GPSSA, GRSIA, PIFSS, SPF, EOSB gratuity, Ramadan 6h cap, WPS SIF, national ID validators) |
| **South India Statutory Packs (TN, KL, KA, AP, TS)** | IMPLEMENTED *(Requires local CA/legal counsel sign-off)* | `src/modules/compliance/india-rules.ts` (EPF ₹15k cap, ESIC ≤ ₹21k, state-specific Professional Tax slabs, Payment of Gratuity Act formula, NEFT export, PAN/Aadhaar validators) |
| **Interactive Compliance & EOSB/Gratuity UI** | IMPLEMENTED | `src/app/api/compliance/route.ts`, `src/app/dashboard/compliance/page.tsx` |

> **Legal Governance Notice:** All statutory calculation packs are explicitly tagged `legalReviewStatus: "REQUIRES_LOCAL_COUNSEL_SIGN_OFF"` in API responses and UI banners. Regional payroll counsel must sign off on jurisdiction-specific wage ceilings, GOSI new-entrant phased rates, and Indian TDS elections before live payroll disbursement.
