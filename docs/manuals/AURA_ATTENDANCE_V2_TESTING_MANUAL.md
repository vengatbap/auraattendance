# Aura Attendance V2 — Comprehensive QA & UAT Testing Manual

**Version:** 2.0  
**Last Updated:** 2026-12-11  
**Scope:** Automated Quality Gates, Functional End-to-End Test Cases (`TC-01`–`TC-75`), Security/Negative Tests, Hardware Kiosk UAT, and Release Sign-Off

---

## 1. Automated Quality Gates (Run Before Every Release)

Execute these commands in order from the repository root. **Every command must exit with code `0`.**

| Gate | Command | What It Verifies | Expected Result |
| :--- | :--- | :--- | :--- |
| **1. Type Check** | `npm run type-check` | Strict TypeScript compilation across all routes, services, repos, and UI | Exit `0`, 0 errors |
| **2. Linter** | `npm run lint` | ESLint + Next.js + React rules | Exit `0`, 0 errors |
| **3. Unit & Shadow Payroll Suite** | `npm test` | 64 unit/security/reconciliation tests (RBAC, Phase 0–2 security, Phase 3–5 features, BigInt payroll, 2-cycle BHD/INR shadow payroll) | Exit `0`, 64 passed, 0 failed (36 DB tests safely skipped without `ALLOW_DB_TESTS`) |
| **4. Staging DB Integration Suite** | `ALLOW_DB_TESTS=true TEST_DATABASE_URL="<staging-url>" DATABASE_URL="<staging-url>" npm test` | Runs all 100 tests including live PostgreSQL tenant isolation, leave transactions, kiosk UAT, and full E2E workflow (**NEVER point at production DB**) | Exit `0`, 100 passed, 0 failed |
| **5. Routing & Auth Smoke** | `npx tsx scripts/test-routing.ts` | Role-based redirect rules, `/admin` guard, Support Mode guard, anonymous access blocks | Exit `0`, 9/9 passed |
| **6. Migration & Backup Check** | `npx tsx scripts/verify-backup-restore.ts` | All Drizzle SQL migrations match `drizzle/meta/_journal.json` cleanly | Exit `0`, 17/17 verified |
| **7. Production Build** | `npm run build` | Next.js Turbopack production bundle + static/dynamic route compilation | Exit `0`, 103/103 routes built |

---

## 2. Manual QA Test Environment & Seed Persona Setup

Before executing manual test cases, prepare **two separate organizations** on a clean staging deployment (after running `npm run db:migrate`):

1. **Tenant A — `Gulf Water Co.` (GCC Bahrain)**
   - Settings: Country = `BH`, Currency = `BHD`, Weekend Days = `[5, 6]` (Fri–Sat), Timezone = `Asia/Bahrain`.
   - Users: `adminA@gulf.test` (`admin`), `adminA2@gulf.test` (`admin` — for Maker-Checker testing), `mgrA@gulf.test` (`manager`), `viewerA@gulf.test` (`viewer`), `empA@gulf.test` (`employee`, linked to Employee `BH-001`).
   - Employees: `BH-001` (Bahraini citizen, Basic `800.000 BHD`, Housing `200.000`, SIO `72.000`, face enrolled + PIN `1234`), `BH-002` (Expat, Basic `520.000 BHD`, Housing `100.000`, SIO `5.200`, face enrolled + PIN `5678`).
2. **Tenant B — `Deccan Tech Pvt Ltd` (South India — Tamil Nadu)**
   - Settings: Country = `IN`, State = `TN`, Currency = `INR`, Weekend Days = `[0]` (Sunday), Timezone = `Asia/Kolkata`.
   - Users: `adminB@deccan.test` (`admin`), `adminB2@deccan.test` (`admin`).
   - Employees: `IN-TN-001` (Basic `30000.00 INR`, Allowances `12000.00`, IFSC `HDFC0001234`), `IN-KA-002` (Basic `14000.00 INR`, Allowances `4000.00`).
3. **Platform Super Admin:** `platform@aura.test` (`isPlatformUser: true`).

---

## 3. End-to-End Functional Test Cases (`TC-01` – `TC-75`)

### Module A: Authentication, Onboarding & Session Security (`TC-01`–`TC-07`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-01** | Organization Signup & Onboarding | Open `/signup`, fill company name/slug/admin email/password, submit. Complete `/onboarding` wizard. | Org + Admin created; HttpOnly cookie set; redirected to `/onboarding` then `/dashboard`; `audit_logs` records org creation. |
| **TC-02** | Valid & Invalid Login | Log in at `/login` with wrong password (repeat 6 times), then valid password. | Wrong password returns `401` (never discloses whether email exists); rate limiter blocks excessive failures (`429`); valid login redirects to `/dashboard`. |
| **TC-03** | Password Reset Flow | Visit `/forgot-password`, enter `mgrA@gulf.test`, submit. Open emailed reset URL at `/reset-password?token=...`, set new password. | Real email dispatched via SMTP (if configured); old password rejected; new password succeeds; reusing the same token fails (`400`). |
| **TC-04** | Team Invitation Flow | As `adminA`, go to `/dashboard/admins/new`, invite `newmgr@gulf.test` as `manager`. Open invite link at `/accept-invitation?token=...`. | User sets password, account activates in Tenant A as `manager`, cannot re-accept token, logged in `audit_logs`. |
| **TC-05** | Logout & Cache Hygiene | Click Sign Out in topbar, then press browser Back button and call `GET /api/auth/me`. | Session cookie cleared; `/dashboard` redirects to `/login`; `/api/auth/me` returns `401`. |
| **TC-06** | Anonymous Access Guard | In an incognito window, navigate directly to `/dashboard`, `/dashboard/payroll`, `/admin`, and `GET /api/employees`. | Pages redirect to `/login`; APIs return `401 Unauthorized`. |
| **TC-07** | Role-Based Nav Hiding | Log in as `empA@gulf.test` (`employee`), then `viewerA@gulf.test` (`viewer`), then `mgrA@gulf.test` (`manager`). | Each role only sees permitted sidebar links; direct URL/API calls to restricted actions (e.g., `POST /api/payroll/runs`) return `403 Forbidden`. |

### Module B: Multi-Tenant Isolation & Support Mode (`TC-08`–`TC-14`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-08** | Cross-Tenant Employee IDOR | Copy an `employeeId` UUID from Tenant B. Logged in as `adminA`, call `GET/PATCH/DELETE /api/employees/<TenantB_ID>`. | Strictly returns `404` or `403`; zero Tenant B data returned or mutated. |
| **TC-09** | Cross-Tenant Attendance & Leave IDOR | Logged in as `adminA`, request Tenant B's `leaveRequestId` approval (`POST /api/leave/requests/<TenantB_ID>/approve`) and attendance logs. | Strictly rejected (`404`/`403`); Tenant B balance unchanged. |
| **TC-10** | Cross-Tenant Payroll & Payslip IDOR | Logged in as `adminA`, call `GET /api/payroll/runs/<TenantB_RunId>/payslips/<TenantB_EmpId>/pdf` and `/bank-export`. | Returns `404`/`403`; zero PDF or bank details leaked. |
| **TC-11** | Cross-Tenant Kiosk Key Isolation | Use Tenant A's `x-kiosk-key` to call `GET /api/attendance/kiosk-sync`. | Only Tenant A's `profiles` and `sites` are returned; zero Tenant B records. |
| **TC-12** | Platform Admin Default Routing | Log in as `platform@aura.test`. Navigate to `/dashboard` directly without entering Support Mode. | Redirected to `/admin`; cannot accidentally read tenant data without explicit context. |
| **TC-13** | Support Mode Entry & Audit | As `platform@aura.test`, open `/admin/tenants`, click **Enter Support Mode** on Tenant A. | Redirects to `/dashboard` with visible Support Mode banner showing Tenant A; `audit_logs` records `SUPPORT_MODE_ENTERED`. |
| **TC-14** | Support Mode Exit | Click **Exit Support Mode** in banner. | Support context cookie cleared; redirected to `/admin/tenants`; `audit_logs` records `SUPPORT_MODE_EXITED`. |

### Module C: Sites, Departments & Employee Lifecycle (`TC-15`–`TC-21`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-15** | Site Geofence Creation | Create site at `/dashboard/sites/new` with lat/lng, radius `150m`, `allowedDevices: both`. | Site appears in list; duplicate invalid coordinates rejected by Zod validation. |
| **TC-16** | Department CRUD | Create department `Operations` at `/dashboard/departments`, rename to `Field Operations`. | Updates cleanly; shows in employee dropdown; audit logged. |
| **TC-17** | Employee Creation & Validation | Create employee at `/dashboard/employees/new` with duplicate `employeeCode`. Then use unique code + IBAN/IFSC + Manager. | Duplicate code blocked (`409`); valid creation persists all fields and writes `EMPLOYEE_CREATED` audit entry. |
| **TC-18** | Employee Lifecycle Events | Open `/dashboard/employees/[id]/edit` → **Lifecycle** card → log `CONFIRMED` and `PROMOTION` events with effective dates. | Events appear in chronological history; `POST /api/employees/[id]/lifecycle` writes `employee_lifecycle_events` + `audit_logs`. |
| **TC-19** | Employee Documents & Expiry Badges | In employee edit → **Documents** card, add Passport expiring in 10 days and Visa expired yesterday. | Passport shows amber **Expiring Soon** badge; Visa shows red **Expired** badge. |
| **TC-20** | Employee PIN Setup & Lockout Reset | In employee edit → **Attendance PIN** card, set PIN `1234`. | PIN hashed (never returned in API responses); card shows PIN Active status. |
| **TC-21** | Employee Archival / Offboarding | Archive/terminate an employee and attempt a kiosk punch with their face/PIN. | Terminated/inactive employee is rejected from punching; historical attendance/payroll records remain intact. |

### Module D: Face Recognition, Liveness & Kiosk Punching (`TC-22`–`TC-33`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-22** | Face Enrollment | Open `/dashboard/employees/[id]/face`, allow camera, capture face samples, save. | Self-hosted `/models/*` load with 0 external CDN calls; embedding saved encrypted (`AES-256-GCM`) in `face_profiles`; employee shows Enrolled badge. |
| **TC-23** | Kiosk Device Provisioning | In `/dashboard/settings`, create Kiosk Key `HQ-01` bound to Site A. Open `/attendance` in a clean browser/tablet and enter the key. | Sync succeeds (`200`); `kioskToken`, `sites`, `profiles`, `config` cached; no admin login cookie present on tablet. |
| **TC-24** | Live Face Check-In (Happy Path) | Enrolled employee `BH-001` faces `/attendance` camera and blinks naturally inside Site A geofence. | Liveness passes; face distance ≤ `0.55`; green **Check-In** confirmation displayed; `attendance_logs` row created with check-in timestamp and GPS distance. |
| **TC-25** | Duplicate Punch Gap Enforcement | Immediately punch again with `BH-001` within `minimumPunchGapMinutes` (e.g., 2 minutes). | Rejected with `DUPLICATE_PUNCH` message; no duplicate DB record created. |
| **TC-26** | Check-Out Flow | After punch gap elapses (or adjusting gap to `1` min in settings), `BH-001` punches again. | Confirmation shows **Check-Out**; existing day's log updated with `checkOutTime` and calculated worked duration. |
| **TC-27** | Presentation Attack (Photo/Video Spoof) | Hold a printed photo or phone screen displaying `BH-001`'s face in front of the camera. | Rejected with `LIVENESS_FAILED` ("photos are rejected"); no attendance log written. |
| **TC-28** | Multi-Face Frame Rejection | Have 2 people stand in the camera frame simultaneously. | Blocked client-side before submission (`faceCount > 1`). |
| **TC-29** | Geofence Violation | Simulate GPS coordinates 5 km outside Site A radius (Chrome DevTools → Sensors → Location) and punch. | Rejected with `OUTSIDE_GEOFENCE` (when geofence enforcement applies). |
| **TC-30** | PIN Fallback & 5-Strike Lockout | Tap **Use PIN** on `/attendance`. Enter `BH-001` + wrong PIN 5 times, then correct PIN `1234`. | 5th failure triggers atomic lockout; 6th attempt blocked even with correct PIN until Admin unlocks in `/dashboard/employees/[id]/edit`. |
| **TC-31** | Offline Face Punch Queue & Sync | Toggle DevTools Network → **Offline**. Have `BH-001` punch via face. Verify `localStorage["aura_pending_punches"]` has 1 item. Restore **Online**. | Offline punch succeeds locally with original `capturedAt`; on reconnect, auto-drains to `POST /api/attendance/sync`; DB stores original `capturedAt`; `clientEventId` prevents duplicates if retried. |
| **TC-32** | Offline PIN Prohibited | While Offline, tap **Use PIN** and submit `BH-001` + `1234`. | Immediately rejected with `OFFLINE_PIN_PROHIBITED`. |
| **TC-33** | Kiosk Key Revocation | Admin revokes `HQ-01` in `/dashboard/settings`. Trigger sync/punch from that tablet. | Returns `401 Unauthorized`; tablet cannot sync or punch. |

### Module E: Attendance Management & Operations (`TC-34`–`TC-37`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-34** | Attendance Filtering & Search | Filter `/dashboard/attendance` by date range, site, department, and status (`late`). | Accurate rows displayed; matches database records. |
| **TC-35** | Attendance Adjustment | Go to `/dashboard/attendance/adjustments`, correct a missing checkout time with reason `"Forgot to punch out"`. | Log updated; original record preserved in `attendance_adjustments`; audit entry written. |
| **TC-36** | Operations Anomaly Resolution | Open `/dashboard/operations`, locate an open anomaly (e.g., missing checkout), click **Resolve** with notes. | Anomaly moves to resolved; sidebar badge count decrements immediately. |
| **TC-37** | Late Grace Period Calculation | Set shift start `09:00`, grace `15` min. Punch at `09:10` (present) vs `09:20` (late). | `09:10` marked `present`; `09:20` marked `late`. |

### Module F: Shift Scheduling & Holidays (`TC-38`–`TC-42`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-38** | Overnight Shift Template | In `/dashboard/scheduling`, create Night Shift `22:00` → `06:00`, break `30` min, `isOvernight: true`. | Saved cleanly; net shift duration computes as `450` minutes (7.5h), not negative. |
| **TC-39** | Overlap Conflict Detection | Assign `BH-001` to Day Shift on `2026-11-10`, then try assigning another shift on the same date. | Rejected with overlap conflict error (`409`). |
| **TC-40** | Minimum 11-Hour Rest Validation | Assign `BH-001` to Night Shift ending `06:00` on `2026-11-11`, then try assigning Day Shift starting `08:00` on `2026-11-11`. | Rejected for violating the 11-hour minimum rest period. |
| **TC-41** | Regional Public Holiday Seeder | Click **Seed Regional Holidays** for `BH` (Tenant A) and `IN` (Tenant B). | Country-specific holidays populate cleanly without duplicating on repeat click. |
| **TC-42** | Holiday Overtime Reconciliation | Verify an employee punching on a seeded public holiday via `reconcileAttendanceAgainstShift`. | Worked hours classified under `2.0x` holiday overtime multiplier. |

### Module G: Leave Management & Auditable Ledger (`TC-43`–`TC-48`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-43** | Working-Day Calculation (Weekends + Holidays) | In Tenant A (Fri–Sat weekend), submit leave spanning Thu–Sun with a Public Holiday on Sun. | System excludes Fri, Sat, and Sun holiday → deducts only `1` working day (Thu). |
| **TC-44** | Half-Day Leave Request | Submit a `0.5` day (first-half) Annual Leave request for `BH-001`. | Request shows `0.5` days; pending balance increases by `0.5`. |
| **TC-45** | Overlapping Leave Block | Attempt to submit a second leave request for `BH-001` on the same dates. | Rejected (`409` overlap error). |
| **TC-46** | Approval & Ledger Debit | As `mgrA` (not requester), approve `BH-001`'s leave request. Open `/dashboard/leave/balances` → **Ledger** tab. | `used` increments, `pending` decrements, and an immutable `LEAVE_APPROVED` row appears in `leave_transactions` with exact `balance_snapshot`. |
| **TC-47** | Cancellation & Refund | Cancel an approved/pending leave request. | Balance is refunded atomically; `LEAVE_CANCELLED` credit entry appears in `leave_transactions`. |
| **TC-48** | Manual Balance Adjustment / Encashment | As `adminA`, adjust `BH-001` balance (`+2` carry-forward or `-3` encashment) with reason. | Balance updates atomically; `leave_transactions` + `audit_logs` record adjustment, actor, and reason. |

### Module H: Multi-Level Approvals & Maker-Checker (`TC-49`–`TC-53`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-49** | Configure 2-Level Approval Policy | As `adminA`, open `/dashboard/approvals` → **Policies** → save `LEAVE` policy with Level 1 (`manager`) + Level 2 (`admin`). | Policy saved and audited (`APPROVAL_POLICY_SAVED`). |
| **TC-50** | Multi-Level Progression | Submit a request as `empA`. Approve Level 1 as `mgrA`. Verify status stays `PENDING` at Level 2. Approve Level 2 as `adminA`. | Request transitions `PENDING (L1)` → `PENDING (L2)` → `APPROVED`; requester receives in-app notification + email. |
| **TC-51** | Maker-Checker Self-Approval Block | Create an approval request as `adminA`, then attempt to approve it while logged in as `adminA`. | Strictly blocked with `403` ("Maker-checker policy violation"). |
| **TC-52** | Rejection Requires Reason | Attempt to reject a pending request with an empty comment, then with `"Insufficient coverage"`. | Empty comment rejected (`400`); valid reason sets request to `REJECTED` and notifies requester. |
| **TC-53** | Delegation | As `mgrA`, delegate an active L1 step to `adminA2`, then try delegating back to the requester. | Delegating to requester blocked (`403`); delegating to `adminA2` allows `adminA2` to decide that step. |

### Module I: Payroll Engine, Payslips & Bank Exports (`TC-54`–`TC-61`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-54** | 3-Decimal BHD Payroll Calculation | In Tenant A (`BHD`), create period + draft run, click **Calculate** for `BH-001` (`800.000` basic + `200.000` housing + `19.232` OT − `72.000` SIO). | Gross = `1019.232`, Deductions = `72.000`, Net = `947.232` (exact 3-decimal fils; `Gross - Deductions = Net`). |
| **TC-55** | 2-Decimal INR Payroll Calculation | In Tenant B (`INR`), calculate `IN-TN-001` (`30000.00` basic + `12000.00` allowances − `1800.00` EPF − `208.33` TN PT). | Gross = `42000.00`, Deductions = `2008.33`, Net = `39991.67` (exact 2-decimal paise). |
| **TC-56** | Unpaid Leave & Absence Pro-Ration | Run Cycle 2 with 2 unpaid leave days for `BH-002` (`520.000 / 26 * 2 = 40.000`). | Unpaid leave deduction equals `40.000 BHD` exactly and subtracts from Net Pay. |
| **TC-57** | Payroll Maker-Checker Approval | As `adminA` (run creator), click **Approve** on the run. Then log in as `adminA2` and click **Approve**. | `adminA` blocked (`403`); `adminA2` succeeds and moves status to `APPROVED`. |
| **TC-58** | Payroll Locking & Immutability | Click **Lock** on approved run, then attempt to click **Calculate** again or mutate items. | Status becomes `LOCKED`; recalculation/editing is strictly rejected (`400`/`409`). |
| **TC-59** | Server-Side PDF Payslip Download | Open `/dashboard/payroll/payslips/[employeeId]` (or `/dashboard/ess`) and click **Download PDF**. | Downloads valid `%PDF-1.7` file containing company name, employee details, earnings/deductions table, and exact Net Pay. |
| **TC-60** | GCC WPS `.sif` Bank Export | On Tenant A locked run (`/dashboard/payroll/runs/[id]`), click **Download WPS SIF**. | Downloads `.sif` file with `EDR` employee rows and `SCR` control total matching exact sum of Net Pay in `BHD`. |
| **TC-61** | South India NEFT `.csv` Export | On Tenant B locked run, click **Download NEFT CSV**. | Downloads `.csv` containing employee names, bank account numbers, IFSC codes, and exact `INR` Net Pay. |

### Module J: Compliance, Arabic RTL & 6-Language i18n (`TC-62`–`TC-66`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-62** | Arabic RTL Switch | Click topbar language switcher → select `AR (العربية)`. | `<html lang="ar" dir="rtl">` updates immediately; sidebar, text alignment, and spacing flip cleanly to RTL; persists across page reload. |
| **TC-63** | South Indian Languages | Switch between `TA` (Tamil), `ML` (Malayalam), `KN` (Kannada), `TE` (Telugu). | Navigation and translated labels render cleanly with no missing-key crashes. |
| **TC-64** | GCC EOSB Gratuity Calculator | Open `/dashboard/compliance` in Tenant A (`BH`), enter Basic `520.000`, `4` years service, compute EOSB. | Returns `1300.000 BHD` (`3×15 + 1×30 = 75 days`) with legal-review disclaimer banner visible. |
| **TC-65** | India Payment of Gratuity & Statutory Pack | Open `/dashboard/compliance` in Tenant B (`IN-TN`), enter Basic `30000`, `6` years service. | Returns `103,846.15 INR` (`15/26 × 30000 × 6`); displays EPF ₹15k ceiling, ESIC ≤ ₹21k, and Tamil Nadu PT slabs. |
| **TC-66** | National ID Validation | Test valid & invalid Bahrain CPR (9 digits), Saudi Iqama (`1`/`2` + 9 digits), UAE Emirates ID (`784-...`), Indian PAN (`ABCDE1234F`), and Aadhaar (12 digits). | Valid formats pass; malformed formats return clear validation errors. |

### Module K: Reports, Notifications & Audit Trail (`TC-67`–`TC-71`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-67** | CSV Export & Formula Injection Defense | Create an employee named `=CMD|' /C calc'!A0` (or `=SUM(1,2)`). Export attendance report as **CSV** at `/dashboard/reports`. | File downloads cleanly; formula cell is neutralized with a leading `'` so Excel does not execute formulas. |
| **TC-68** | XLSX Export | Click **Export XLSX** on `/dashboard/reports`. | Downloads valid `.xlsx` workbook (`exceljs`) that opens cleanly in Microsoft Excel / Google Sheets with styled header row. |
| **TC-69** | PDF Report Export | Click **Export PDF** on `/dashboard/reports`. | Downloads valid `.pdf` document (`pdf-lib`) matching on-screen report numbers. |
| **TC-70** | Notification Bell Inbox | Trigger an approval/leave decision for `empA`. Log in as `empA` and click the topbar Bell icon. | Unread badge increments; notification shows title/body; clicking **Mark all read** resets badge to 0. |
| **TC-71** | Audit Log Completeness | Open `/dashboard/audit-logs` after running Modules C–I. | Every mutation (employee edit, face enroll, kiosk key create/revoke, leave adjust, approval action, payroll lock) is logged with actor, timestamp, and entity ID. No passwords, tokens, or raw biometric embeddings appear in logs. |

### Module L: Platform Control Plane (`TC-72`–`TC-75`)

| ID | Test Scenario | Steps | Expected Result |
| :--- | :--- | :--- | :--- |
| **TC-72** | Tenant Suspension | As `platform@aura.test`, suspend Tenant B in `/admin/tenants`. Attempt login as `adminB` and kiosk sync with Tenant B key. | Tenant B login and kiosk sync are blocked while suspended; re-activating restores access cleanly. |
| **TC-73** | Feature Flag Toggle | Toggle a feature flag at `/admin/features`. | Persists across reload and writes platform audit entry. |
| **TC-74** | System Health Endpoint | Open `/admin/system` and call `GET /api/health`. | Returns HTTP `200`, DB connectivity `ok`, and zero leaked environment variable values. |
| **TC-75** | Platform Audit Log | Open `/admin/audit`. | Records Support Mode entry/exit, tenant suspension, and feature toggles with Platform Admin ID. |

---

## 4. Security & Negative Testing Checklist

Run these checks before production cutover:
- [ ] **No Secrets in Responses/Logs:** Inspect Network tab on `/api/settings`, `/api/employees`, `/api/attendance/kiosk-sync`, and `/api/health` — confirm SMTP passwords, PIN hashes, `JWT_SECRET`, and `BIOMETRIC_ENCRYPTION_KEY` never appear.
- [ ] **Cookie Flags:** Verify `Set-Cookie` on `/api/auth/login` has `HttpOnly`, `SameSite=Lax`, and `Secure` (in HTTPS production).
- [ ] **UUID Validation:** Send malformed IDs (e.g., `/api/employees/not-a-uuid`) → must return `400 Bad Request`, never `500` PostgreSQL syntax errors.
- [ ] **Rate Limiting:** Verify login, forgot-password, kiosk sync, and punch endpoints enforce rate limits without false-blocking normal shift-change bursts (120 req/min per `kioskId`).
- [ ] **Cross-Site Scripting (XSS):** Attempt storing `<script>alert(1)</script>` in employee name, department name, and leave reason → must render escaped as plain text everywhere.

---

## 5. Defect Report Template & Pilot Sign-Off

### Defect Template
```markdown
- **Test Case ID:** TC-XX
- **Severity:** P0 (Blocker) / P1 (Critical) / P2 (Major) / P3 (Minor)
- **Environment:** Staging / Production | Browser/Tablet OS | Role | Tenant
- **Steps to Reproduce:** 1... 2... 3...
- **Actual Result:** (Screenshot / HTTP status / Console log)
- **Expected Result:** ...
```

### Release Sign-Off Checklist
| Sign-Off Gate | Owner | Status | Date |
| :--- | :--- | :--- | :--- |
| Automated Gates (`type-check`, `lint`, `test`, `build`, `verify-backup-restore`) | Engineering | ☐ Pass | |
| Staging DB Integration Suite (`ALLOW_DB_TESTS=true`, 100/100) | QA Lead | ☐ Pass | |
| Manual Functional Matrix (`TC-01`–`TC-75`) & Security Checklist | QA Lead | ☐ Pass | |
| Physical Tablet Kiosk UAT (`K-01`–`K-09`) on Target Hardware | Operations / Pilot Lead | ☐ Pass | |
| 2-Cycle Live Customer Shadow Payroll Reconciliation (0 variance) | Finance / HR Lead | ☐ Pass | |
| Local Legal Counsel Sign-Off (GCC / South India Statutory Rules) | Legal / CA | ☐ Pass | |
| Neon PostgreSQL PITR Restore Drill Verified (RTO ≤ 30 min) | DevOps | ☐ Pass | |
