# Aura Attendance V1 — Complete Manual & Automated Testing Guide

Use this step-by-step QA guide to test every role, workflow, security boundary, and edge case in Aura Attendance V1 on your local machine or Vercel staging deployment.

---

## 1. Environment & Seed Setup

### A. Required `.env.local` Variables
Ensure `.env.local` (for local dev/testing) and **Vercel Environment Variables** (for deployment) contain:

```env
DATABASE_URL="postgresql://<user>:<password>@<host>-pooler.<region>.aws.neon.tech/<db>?sslmode=require"
JWT_SECRET="<at-least-32-character-cryptographically-random-secret>"
TZ="Asia/Bahrain"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
```

### B. Seed the Deterministic QA Dataset
Run the idempotent seeder (safe to re-run at any time):

```bash
npm run seed:demo
```

Start the app locally:
```bash
npm run dev
# Or test the exact production build:
npm run build && npm run start
```

---

## 2. Seeded Test Accounts & Workforce Data

### User Login Accounts (All Passwords: `Demo1234!`)

| Role / Persona | Email | Password | Expected Login Landing | Notes |
|---|---|---|---|---|
| **Platform Super Admin** | `admin@platform.aura` | `Demo1234!` | `/admin/dashboard` | Full Platform Control Plane + Support Mode |
| **Tenant Admin** | `admin@bahrainwater.com` | `Demo1234!` | `/dashboard` | Full access to Bahrain Water Services |
| **Operations Manager** | `manager.ops@bahrainwater.com` | `Demo1234!` | `/dashboard` | Employees, Attendance, Leave Approve/Reject, Reports Export |
| **Supervisor** | `supervisor@bahrainwater.com` | `Demo1234!` | `/dashboard` | Same `manager` RBAC role |
| **Payroll Officer** | `payroll@bahrainwater.com` | `Demo1234!` | `/dashboard` | Full Payroll Calculate / Approve / Lock / Payslips |
| **Read-Only Auditor** | `auditor@bahrainwater.com` | `Demo1234!` | `/dashboard` | `viewer` role — read-only, zero mutations or exports |
| **Suspended Tenant** | `blocked@suspended-qa.com` | `Demo1234!` | **Blocked (403)** | Verifies suspended organization login rejection |

### Seeded Organization, Sites & Employees
- **Organization:** `Bahrain Water Services` (slug: `bahrain-water`)
- **Geofenced Sites:**
  1. `Tubli Pumping Station` — Lat `26.2089`, Lng `50.5577`, Radius `250m`
  2. `Sitra Desalination Plant` — Lat `26.1550`, Lng `50.6200`, Radius `300m`
  3. `Hidd Pumping Station` — Lat `26.2450`, Lng `50.6650`, Radius `200m`
- **8 Active Employees (All Kiosk PINs = `4821`):**
  - `BWS-1042` — Ahmed Hassan (Tubli, Present log today)
  - `BWS-1043` — Mariam Al-Hashimi (Tubli, Late log today)
  - `BWS-1044` — Yousef Al-Shamsi (Sitra, **Missing Checkout** anomaly from yesterday)
  - `BWS-1045` — Noura Al-Marzouqi (Tubli, **Outside Geofence** 480m anomaly)
  - `BWS-1046` — Omar Al-Qubaisi (Hidd, **Low Face Confidence** 52% anomaly)
  - `BWS-1047` — Aisha Al-Dhaheri (Sitra, **Pending 2-day Annual Leave request**)
  - `BWS-1048` — Sami Al-Neyadi (Hidd, available for fresh Kiosk PIN punch)
  - `BWS-1049` — Dana Al-Habsi (Tubli, available for fresh Kiosk PIN punch)
- **Payroll Seed:** `Monthly Payroll <YYYY-MM>` in `DRAFT` status ready for Calculate → Approve → Lock → Print Payslip.

---

## 3. Step-by-Step Manual Test Scenarios

### Scenario A — Public Site, Redirects & Auth Guards
- [ ] **A1. Public Marketing:** Visit `/`, `/features`, `/pricing`, `/faq`, `/privacy`, `/terms` — all load cleanly without login.
- [ ] **A2. Anonymous Redirects:** While logged out, open `/dashboard` and `/admin` — both redirect to `/login`.
- [ ] **A3. Legacy Route Zero-404 Check:** Open `/admins` and `/admins/new` — browser receives a `308 Permanent Redirect` to `/dashboard/admins` and `/dashboard/admins/new` (no 404).
- [ ] **A4. Suspended Tenant Block:** On `/login`, enter `blocked@suspended-qa.com` / `Demo1234!` — login fails cleanly with *"Your organization has been suspended"*.

---

### Scenario B — Platform Super Admin & Support Mode
1. Log in at `/login` as `admin@platform.aura` / `Demo1234!`.
- [ ] **B1. Platform Landing:** Redirects to `/admin/dashboard` showing live system KPIs and tenant count.
- [ ] **B2. Boundary Enforcement:** Manually type `/dashboard` in the URL bar — automatically redirects back to `/admin` (platform admins cannot enter tenant workspaces accidentally).
- [ ] **B3. Diagnostics & Audit:** Check `/admin/system` (DB health), `/admin/users` (global users), `/admin/features` (tenant feature toggles), and `/admin/audit`.
- [ ] **B4. Enter Support Mode:** Open `/admin/tenants`, locate **Bahrain Water Services**, and click **Enter Support Mode**.
- [ ] **B5. Support Mode Banner & Access:** Confirm you land on `/dashboard` with the amber **Support Mode** banner at the top, and can open `/dashboard/operations`, `/dashboard/employees`, `/dashboard/payroll`, and `/dashboard/settings` with zero 401/403/500 errors.
- [ ] **B6. Exit Support Mode:** Click **Exit Support Mode** in the top amber bar — confirm you return to `/admin` and `/dashboard` is blocked again.
- [ ] **B7. Dual-Attribution Audit:** Open `/admin/audit` and verify `ENTER_SUPPORT_MODE` and `EXIT_SUPPORT_MODE` entries are logged under `admin@platform.aura`.
- [ ] Sign out.

---

### Scenario C — Tenant Admin Workspace & Employee Management
1. Log in at `/login` as `admin@bahrainwater.com` / `Demo1234!`.
- [ ] **C1. Platform Isolation:** Manually navigate to `/admin` — immediately redirected to `/dashboard`.
- [ ] **C2. Dashboard Overview:** Verify `/dashboard` shows live check-in counts, Operations Hub badge count, and recent attendance activity.
- [ ] **C3. Employee Directory & Creation:** Open `/dashboard/employees`, verify all 8 `BWS-*` employees load, click **Add Employee** (`/dashboard/employees/new`), create a test employee, and confirm they appear in the table.
- [ ] **C4. Employee Edit & Face Enrollment:** Open `/dashboard/employees` → Edit an employee (`/dashboard/employees/[id]/edit`) and visit `/dashboard/employees/[id]/face` to verify camera/face enrollment UI loads cleanly.
- [ ] **C5. Sites & Departments:** Open `/dashboard/sites` (verify Tubli, Sitra, Hidd with GPS radii) and `/dashboard/departments` (verify 3 departments; test creating a department).
- [ ] **C6. Workspace Administrators:** Open `/dashboard/admins`, confirm tenant users load without error, and open **Edit** (`/dashboard/admins/[id]/edit`) to verify the form populates cleanly.
- [ ] **C7. Organization Settings:** Open `/dashboard/settings`, change grace period or company display name, save, reload page, and confirm persistence + check `/dashboard/audit-logs` for `SETTINGS_UPDATED`.

---

### Scenario D — Operations Hub (Daily Exception Triage)
*(Logged in as `admin@bahrainwater.com`)*
- [ ] **D1. Anomaly Queue Loaded:** Open `/dashboard/operations` — verify seeded anomalies appear across tabs:
  - **Missing Checkout** (`BWS-1044` Yousef Al-Shamsi)
  - **Outside Geofence** (`BWS-1045` Noura Al-Marzouqi)
  - **Low Confidence** (`BWS-1046` Omar Al-Qubaisi)
  - **Face Not Registered** (employees without enrolled face vectors)
- [ ] **D2. Resolve Missing Checkout:** On `BWS-1044`, click **Signout 17:00** (or **Custom Time**), enter a required audit reason (e.g., *"Confirmed shift end with site logbook"*), and submit.
- [ ] **D3. Queue Update & Audit Trail:** Confirm `BWS-1044` disappears from the active queue, check `/dashboard/attendance` to confirm the checkout time is saved with `SUPERVISOR` method, and verify the compliance record in `/dashboard/audit-logs`.

---

### Scenario E — Attendance Kiosk (`/attendance`)
- [ ] **E1. Kiosk Launch:** While logged in as Tenant Admin (or with a provisioned kiosk token), open `/attendance`.
- [ ] **E2. Camera & Face Detection:** Allow camera permission; verify live video feed renders and status indicates scanning/ready. (Deny camera permission in a second tab to verify clean recovery UI + PIN fallback button.)
- [ ] **E3. Face → PIN Fallback:** Click **Use PIN**, enter Employee Code `BWS-1048` (or `BWS-1049`) and PIN `4821` (allow GPS location), and submit — confirm green check-in confirmation screen and 4-second auto-reset.
- [ ] **E4. Wrong PIN Rejection & Lockout:** Enter `BWS-1048` with wrong PIN `9999` — confirm rejection error. (Optional: 5 consecutive wrong PINs trigger a 15-minute lockout.)
- [ ] **E5. Attendance Register Check:** Return to `/dashboard/attendance` and confirm the new punch appears immediately with method `PIN`.

---

### Scenario F — Leave Management Workflow
1. Log in as `manager.ops@bahrainwater.com` / `Demo1234!` (or stay as Tenant Admin).
- [ ] **F1. Pending Queue:** Open `/dashboard/leave` — confirm **Aisha Al-Dhaheri (`BWS-1047`)** has a pending 2-day Annual Leave request (`2026-12-20` to `2026-12-21`) with balance `22 allocated / 4 used / 2 pending`.
- [ ] **F2. Approve Leave:** Click **Approve** on Aisha's request.
- [ ] **F3. Balance Deduction Verification:** Reload `/dashboard/leave` — confirm request status is `APPROVED`, `pendingDays` dropped to `0`, and `usedDays` increased from `4` to `6`.
- [ ] **F4. Leave Types:** Open `/dashboard/leave/types` and verify `Annual Leave (AL)`, `Sick Leave (SL)`, and `Unpaid Leave (UL)` are listed.

---

### Scenario G — End-to-End Payroll & Printable Payslips
1. Log in as `payroll@bahrainwater.com` / `Demo1234!` (or `admin@bahrainwater.com`).
- [ ] **G1. Payroll Overview & Run:** Open `/dashboard/payroll` → `/dashboard/payroll/runs` → click **View Run** on `Monthly Payroll <YYYY-MM>` (status: `DRAFT`).
- [ ] **G2. Calculate Payroll:** Click **Calculate Run** — confirm status transitions to `REVIEW` and all 8 employees appear with exact BHD cent calculations (Basic Salary, Overtime, Unpaid Deductions, Net Pay).
- [ ] **G3. Approve Payroll:** Click **Approve Run** — confirm status transitions to `APPROVED`.
- [ ] **G4. Lock Payroll & Generate Payslips:** Click **Lock Run** — confirm status transitions to `LOCKED` and recalculation actions are permanently disabled.
- [ ] **G5. Printable Payslip:** Open `/dashboard/payroll/payslips`, click an employee's payslip (`/dashboard/payroll/payslips/[employeeId]`), verify earnings/deductions math, and click **Print** to inspect the print preview / Save as PDF output.

---

### Scenario H — Reports & CSV Export
- [ ] **H1. Export Center:** Open `/dashboard/reports`, select a date range, and export **Attendance**, **Leave**, **Payroll Summary**, and **Payslips** CSVs.
- [ ] **H2. Verify CSV:** Open the downloaded CSV and confirm valid columns, data rows, and zero formula injection characters.

---

### Scenario I — RBAC & Security Negative Tests
- [ ] **I1. Manager Restrictions:** Log in as `manager.ops@bahrainwater.com` / `Demo1234!`. Confirm you CAN view `/dashboard/employees` and approve leaves, but CANNOT modify `/dashboard/settings` (`403`) or manage `/dashboard/admins` (`403`) or lock payroll (`403`).
- [ ] **I2. Viewer Restrictions:** Log in as `auditor@bahrainwater.com` / `Demo1234!`. Confirm read-only access to `/dashboard`, `/dashboard/employees`, and `/dashboard/attendance`, while CSV exports (`403`), employee mutations (`403`), and payroll (`/dashboard/payroll` redirects) are blocked.
- [ ] **I3. Security API Checks (Optional curl/DevTools):**
  - Unauthenticated `GET /api/attendance/kiosk-sync?org=bahrain-water` → `401 Unauthorized`
  - `POST /api/auth/forgot-password` → returns `data: null` (never exposes reset token)
  - `POST /api/attendance/punch` with `"authMethod": "SUPERVISOR"` → `403 Forbidden`
  - Response headers on `/` include `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy`, and NO `X-Powered-By`.

---

## 4. Automated Test Commands

Run these anytime before committing or deploying to Vercel:

```bash
# 1. Type safety, lint, and production build gates
npm run type-check
npm run lint
npm run build

# 2. Core automated test suites
npx tsx scripts/test-routing.ts
npx vitest run src/lib/__tests__/rbac-uat.test.ts src/modules/payroll/__tests__/payroll.test.ts src/lib/__tests__/support-and-session-uat.test.ts
```
