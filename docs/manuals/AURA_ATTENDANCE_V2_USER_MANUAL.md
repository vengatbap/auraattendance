# Aura Attendance V2 — Complete Feature & Role-Based User Manual

**Version:** 2.0  
**Target Markets:** GCC (Bahrain, Saudi Arabia, UAE, Qatar, Kuwait, Oman) & South India (Tamil Nadu, Kerala, Karnataka, Andhra Pradesh, Telangana)  
**Supported Languages:** English (`EN`), Arabic (`AR` — Full RTL), Tamil (`TA`), Malayalam (`ML`), Kannada (`KN`), Telugu (`TE`)

---

## 1. System Overview & User Roles

Aura Attendance V2 is a **multi-tenant HRMS, Attendance, Scheduling, Leave, Compliance, and Payroll SaaS platform**. Every company operates inside an isolated organization (tenant) workspace, while platform operators manage all tenants from a separate Platform Control Plane (`/admin`).

### 1.1 User Roles & Access Matrix

| Role | Where They Log In | What They Can Do | What They Cannot Do |
| :--- | :--- | :--- | :--- |
| **Platform Super Admin** (`isPlatformUser: true`) | `/login` → redirected to `/admin/dashboard` | Manage all tenants, view platform health/audit logs, toggle feature flags, and enter a tenant workspace via **Support Mode** (explicitly audited banner) | Cannot access `/dashboard` without explicitly entering Support Mode for a tenant |
| **Organization Admin / Super Admin** (`admin` / `super_admin`) | `/login` → `/dashboard` | Full access to company settings, employees, face/PIN enrollment, sites, departments, scheduling, leave policies & ledger adjustments, approval policies, payroll runs/approval/locking/exports, compliance packs, reports, admins, kiosk device keys, and audit logs | Cannot approve their own leave, payroll run, or approval request (**Maker-Checker policy**) |
| **Manager** (`manager`) | `/login` → `/dashboard` | View & manage employees, view attendance, manage shift schedules, approve/reject/delegate leave & approval inbox requests, view compliance & payroll summaries, export reports | Cannot edit company settings, provision kiosk keys, invite admins, modify payroll/salary profiles, or lock/pay payroll |
| **Viewer / Auditor** (`viewer`) | `/login` → `/dashboard` | Read-only access to dashboard, attendance, employees, sites, departments, schedules, leave, compliance, reports, and ESS | Cannot create, edit, approve, delete, or export restricted payroll/admin data |
| **Employee** (`employee`) | `/login` → `/dashboard/ess` (and punches on `/attendance` kiosk) | View own profile, attendance history, leave balances, assigned shifts, download own PDF payslips, submit leave requests, and request shift swaps | Cannot view other employees, payroll runs, admin settings, or approve requests |
| **Shared Kiosk Tablet** (`x-kiosk-key` provisioned) | `/attendance` (No user login required) | Performs Face Recognition (+ Liveness) & Employee PIN check-in/check-out for its assigned site; works offline for face punches | Cannot access `/dashboard` or `/admin`; cannot verify PIN offline; revocable anytime by Admin |

---

## 2. Complete Page-by-Page Feature Directory

### 2.1 Public & Authentication Pages
| Route | Purpose & How It Works |
| :--- | :--- |
| `/` | Marketing landing page showcasing Aura Attendance V2 capabilities. |
| `/features`, `/pricing`, `/faq`, `/blog`, `/contact`, `/privacy`, `/terms` | Public product, pricing, legal, and support pages. |
| `/signup` | **Self-Service Organization Registration:** Creates a new tenant organization + first Admin user account and redirects to `/onboarding`. |
| `/login` | **Sign In:** Authenticates email + password via HttpOnly JWT session cookie (`POST /api/auth/login`). Redirects Platform Admins to `/admin` and Tenant users to `/dashboard`. |
| `/forgot-password` | **Password Recovery Request:** Sends a time-limited password reset link via configured SMTP (`POST /api/auth/forgot-password`). |
| `/reset-password` | **Set New Password:** Validates reset token and updates password hash (`POST /api/auth/reset-password`). |
| `/accept-invitation` | **Team Member Onboarding:** Allows an invited Admin/Manager/Viewer/Employee to set their password and activate their account (`POST /api/auth/accept-invite`). |
| `/onboarding` | **First-Run Setup Wizard:** Guides a new organization through creating its first branch Site, Department, and Employee. |

### 2.2 Shared Attendance Kiosk (`/attendance`)
| Feature | How It Works |
| :--- | :--- |
| **Kiosk Provisioning** | Tap the Kiosk Key icon to paste an `aura_kiosk_...` device key created in `/dashboard/settings`. Syncs org rules, site geofence, and face descriptors. |
| **Face Recognition + Active Liveness (PAD)** | Uses the tablet camera and self-hosted AI models (`/models/*`). Checks frame brightness, ensures only **1 face** is visible, verifies **active blink (Eye Aspect Ratio) or head movement** to block photos/video replays, matches against enrolled embeddings, checks GPS geofence, and records Check-In or Check-Out. |
| **Employee PIN Fallback** | If camera fails or lighting is poor, tap **Use PIN**, enter `Employee Code` + `4–6 digit PIN`. Verified online with atomic brute-force lockout after 5 failed attempts. |
| **Offline Mode & Auto-Sync** | If Wi-Fi drops, an Offline indicator appears. Face punches continue using cached local profiles and queue in `localStorage` (`aura_pending_punches`) with the exact capture timestamp. When internet returns, queued punches automatically drain to `/api/attendance/sync`. |

### 2.3 Tenant Workspace Pages (`/dashboard/*`)

Every dashboard page shares the **Topbar** (`AppTopbar`) containing:
- **Language & RTL Switcher:** Switch instantly between `EN`, `AR` (flips entire UI to Right-to-Left + Hijri calendar formatting), `TA`, `ML`, `KN`, and `TE`.
- **Live Notification Bell:** Displays unread approval, leave, and system notifications with **Mark all read**.
- **User Menu:** Profile settings (`/dashboard/profile`) and Sign Out.
- **Support Mode Banner** *(if a Platform Admin entered your tenant)*: Clearly shows who is inspecting the tenant and offers an **Exit Support Mode** button.

| Page Route | Who Uses It | Detailed Explanation of How It Works |
| :--- | :--- | :--- |
| `/dashboard` | Admin, Manager, Viewer | **Executive Overview:** Real-time KPIs (Active Employees, Present Today, Late Arrivals, Absent/On-Leave, Active Sites), attendance trend charts, and recent activity feed. |
| `/dashboard/ess` | **Employee** (and any user) | **Employee Self-Service Portal:** Displays the logged-in employee's personal profile, joining date, recent attendance logs, current leave balances, upcoming assigned shifts, and one-click **PDF Payslip Downloads**. |
| `/dashboard/attendance` | Admin, Manager, Viewer | **Attendance Log Book:** Filter daily/date-range attendance by site, department, status (`present`, `late`, `absent`), search employee, inspect check-in/out times, GPS distance, face confidence score, and trigger manual corrections. |
| `/dashboard/attendance/adjustments` | Admin | **Attendance Corrections & Regularization:** Allows authorized admins to regularize missed check-outs, adjust punch timestamps, or add justified manual punches. Preserves original punch data and writes an immutable entry to `attendance_adjustments` + `audit_logs`. |
| `/dashboard/operations` | Admin | **Operations Anomaly Center:** Live badge in sidebar showing unresolved anomalies (missing check-outs, out-of-geofence punches, repeated late arrivals). Admins can inspect and click **Resolve** with resolution notes. |
| `/dashboard/scheduling` | Admin, Manager, Employee (view) | **Shift Scheduling & Public Holidays:** Three tabs: (1) **Shift Templates** (create Standard, Overnight, Rotating, Split, or Flexible shifts with break duration, grace minutes, and OT threshold); (2) **Roster Assignments** (assign employees to shifts/sites with automatic overlap detection and 11-hour minimum rest-period check); (3) **Public Holidays** (one-click regional holiday seeder for Bahrain, Saudi, UAE, Qatar, Kuwait, Oman, and South India + custom holiday creation). |
| `/dashboard/employees` | Admin, Manager, Viewer | **Employee Directory:** Search, filter by site/department/status, view face-enrollment badge, add new employees (`/dashboard/employees/new`), edit profiles (`/dashboard/employees/[id]/edit`), or enroll faces (`/dashboard/employees/[id]/face`). |
| `/dashboard/employees/new` | Admin, Manager | **Register Employee:** Captures personal details, unique `Employee Code`, `Government ID` (CPR/Iqama/Emirates ID/Aadhaar), site, department, designation, joining date, employment type, manager, and bank/IBAN/IFSC details. |
| `/dashboard/employees/[id]/edit` | Admin, Manager | **Employee Profile, PIN, Lifecycle & Documents Vault:** Update employee fields, set/reset/unlock the employee's **Attendance PIN** (`EmployeePinCard`), record **Lifecycle Events** (Probation Confirmation, Promotion, Transfer, Warning, Resignation, Termination), and track **Compliance Documents** (Passport, Visa, Emirates ID/CPR/Iqama, Contract) with expiry warning badges (Expired / Expiring ≤ 30 days / Valid). |
| `/dashboard/employees/[id]/face` | Admin, Manager | **Biometric Face Enrollment:** Captures live webcam frames using self-hosted AI models, runs quality checks (lighting, single face, pose), generates encrypted 128-D face embeddings (`AES-256-GCM` at rest), and saves them to `face_profiles`. Supports re-enrollment and template revocation on offboarding. |
| `/dashboard/departments` | Admin, Manager, Viewer | **Department Management:** Create, rename, and organize company departments. |
| `/dashboard/sites` (`/new`, `/[id]`) | Admin, Manager, Viewer | **Work Locations & Geofences:** Manage physical branches/sites with GPS latitude/longitude (includes "Use Current Location" button), geofence radius in meters, status, and allowed device modes (`browser`, `kiosk`, `tablet`, `both`). |
| `/dashboard/leave` | Admin, Manager, Employee | **Leave Hub:** Overview of pending leave requests with quick Approve/Reject actions and navigation to Requests, Balances/Ledger, and Leave Types. |
| `/dashboard/leave/requests` | Admin, Manager, Employee | **Leave Requests:** Submit new leave requests (supports Full Day & `0.5` Half-Day; automatically calculates working days excluding org weekends and public holidays), view overlap checks, approve/reject with reason, or cancel. |
| `/dashboard/leave/balances` | Admin, Manager | **Auditable Leave Balances & Ledger:** View per-employee leave quotas (Allocated, Used, Pending, Available), perform **Manual Balance Adjustments / Carry-Forward / Encashment** (requires reason), and inspect the immutable **Leave Ledger** (`leave_transactions`) showing every credit/debit with running `balance_snapshot`. |
| `/dashboard/leave/types` | Admin | **Leave Policies & Types:** Configure Annual, Sick, Emergency, Unpaid, Maternity, Paternity, Compensatory, or custom leave types (paid/unpaid, default annual quota, accrual rules, carry-forward cap). |
| `/dashboard/approvals` | Admin, Manager | **Multi-Level Approval Inbox & Workflow Builder:** Two tabs: (1) **Approval Inbox** — review pending multi-step requests (`LEAVE`, `ATTENDANCE_ADJUSTMENT`, `OVERTIME`, `SHIFT_SWAP`, `PROFILE_CHANGE`) with Approve, Reject (reason required), Delegate, or Cancel. Enforces **Maker-Checker** (you cannot approve your own request); (2) **Approval Policies** *(Admin)* — configure 1 to 5 sequential approval levels per request type with required role and SLA escalation hours. |
| `/dashboard/payroll` | Admin, Manager (view) | **Payroll Hub:** Summary of active payroll periods, runs, salary coverage, and quick links to Periods, Runs, Salary Profiles, and Payslips. |
| `/dashboard/payroll/periods/new` | Admin | **Create Payroll Period:** Define monthly/bi-weekly pay period (`name`, `startDate`, `endDate`). |
| `/dashboard/payroll/salary` | Admin | **Salary Profiles:** Configure per-employee `Basic Salary`, `Currency` (`BHD` 3-decimal, `INR`/`SAR`/`AED`/`USD` 2-decimal), `Overtime Rate`, fixed `Allowances` (Housing, Transport, HRA, Special), and fixed `Deductions` (SIO/GOSI/EPF/ESIC/Loans). |
| `/dashboard/payroll/runs` & `/runs/[id]` | Admin | **Payroll Run Lifecycle:** Create draft run → **Calculate** (integrates attendance days, unpaid leave/absence pro-ration, overtime hours, allowances, deductions using exact BigInt currency arithmetic) → **Approve** (Maker-Checker: approver cannot be the run creator) → **Lock** (immutable snapshot) → **Mark Paid**. Includes one-click **GCC WPS `.sif` Export** and **India NEFT `.csv` Bank Export**. |
| `/dashboard/payroll/payslips` & `/[employeeId]` | Admin, Employee (own) | **Payslips & PDF Download:** View itemized Earnings, Deductions, Net Pay, Attendance/Leave summary, and download an official server-generated **PDF Payslip** (`pdf-lib`). |
| `/dashboard/compliance` | Admin, Manager, Viewer | **GCC & South India Statutory Compliance Center:** Displays active jurisdiction rules (`BH`, `SA`, `AE`, `QA`, `KW`, `OM` or `IN-TN`, `IN-KL`, `IN-KA`, `IN-AP`, `IN-TS`), statutory rates (SIO, GOSI, GPSSA, EPF, ESIC, state-specific Professional Tax), Ramadan reduced-hours toggle, interactive **EOSB / Payment of Gratuity Calculator**, and National ID Validator (CPR, Iqama, Emirates ID, QID, PAN, Aadhaar). Displays legal-counsel sign-off governance notice. |
| `/dashboard/reports` | Admin, Manager, Viewer | **Analytics & Multi-Format Exports:** Generate attendance, late-arrival, absence, overtime, leave, and payroll reports filtered by date range, site, and department. Export directly to **CSV** (formula-injection safe), **XLSX** (formatted Excel workbook via `exceljs`), or **PDF** (`pdf-lib`). |
| `/dashboard/admins` (`/new`, `/[id]/edit`) | Admin | **Team & Role Management:** Invite new Admins, Managers, Viewers, or Employee users by email, assign/update roles, and deactivate accounts. |
| `/dashboard/audit-logs` | Admin | **Compliance Audit Trail:** Chronological, immutable log of every mutation across the tenant (who, what action, entity, timestamp, metadata, IP). |
| `/dashboard/settings` | Admin | **Organization Settings:** Configure company name, **Country & State** (`BH`/`SA`/`AE`/`QA`/`KW`/`OM`/`IN`), **Default Currency** (`BHD`/`INR`/etc.), **Weekend Days** (`Fri-Sat` or `Sat-Sun`), **Timezone**, **Ramadan Mode**, attendance rules (shift start, late grace minutes, min punch gap, multiple punches, face match threshold, PIN fallback), encrypted **Custom SMTP Settings** for branded emails, and **Physical Kiosk Device Keys**. |
| `/dashboard/profile` | All Users | **My Account:** Update own display name and change password. |

### 2.4 Platform Control Plane Pages (`/admin/*` — Platform Super Admin Only)
| Route | Purpose |
| :--- | :--- |
| `/admin/dashboard` | Global SaaS metrics (total tenants, active users, total punches, system health). |
| `/admin/tenants` | Search/view all customer organizations, suspend/activate tenants, and click **Enter Support Mode** to inspect a tenant's `/dashboard` safely with an audit trail. |
| `/admin/users` | Global user directory across tenants. |
| `/admin/products` | SaaS plan/tier catalog management. |
| `/admin/features` | Per-tenant or global feature flag toggles. |
| `/admin/system` | Real-time database connectivity, environment checks, and version telemetry. |
| `/admin/audit` | Platform-wide security and administrative audit logs. |

---

## 3. Step-by-Step Operational Workflows by Persona

### 3.1 Organization Admin: Day-1 Launch Checklist (30 Minutes)
1. **Sign Up & Configure Region:** Register at `/signup` → go to `/dashboard/settings` → select Country (e.g., `BH` Bahrain or `IN` India + State `TN`), Currency (`BHD` or `INR`), Timezone, and Weekend Days (`Fri-Sat` or `Sun`) → Save.
2. **Configure SMTP (Optional):** In `/dashboard/settings`, enter your company SMTP credentials (encrypted with AES-256-GCM before DB storage) so password resets and invites send from your domain.
3. **Create Sites & Departments:** Add each office/branch at `/dashboard/sites/new` (with GPS pin & radius) and departments at `/dashboard/departments`.
4. **Seed Public Holidays & Shifts:** Open `/dashboard/scheduling` → click **Seed Regional Holidays** → create your shift templates (e.g., `General Day 08:00–17:00`, `Night Shift 22:00–06:00`).
5. **Configure Leave Types & Approval Chains:** Review `/dashboard/leave/types` and set your 1- or 2-level approval policy in `/dashboard/approvals` → **Approval Policies**.
6. **Add Employees, Enroll Faces & Set PINs:**
   - Create employees at `/dashboard/employees/new`.
   - Open `/dashboard/employees/[id]/face` to enroll each employee's face.
   - Open `/dashboard/employees/[id]/edit` to assign a backup 4–6 digit PIN, add salary/bank IBAN/IFSC, and upload passport/visa/ID expiry dates.
   - Set salary profiles in `/dashboard/payroll/salary`.
7. **Provision Physical Tablet Kiosk:** Generate a Kiosk Key in `/dashboard/settings` and pair the wall tablet at `/attendance` (see [PHYSICAL_KIOSK_HARDWARE_INTEGRATION_GUIDE.md](file:///d:/attendence-v2/docs/manuals/PHYSICAL_KIOSK_HARDWARE_INTEGRATION_GUIDE.md)).

### 3.2 HR / Payroll Officer: Monthly Payroll Close
1. Go to `/dashboard/operations` and resolve all open attendance anomalies (missing check-outs, unverified punches).
2. Ensure all pending leave requests in `/dashboard/leave/requests` and `/dashboard/approvals` are approved or rejected.
3. Go to `/dashboard/payroll/periods/new` and create the monthly period (e.g., `November 2026`).
4. Open `/dashboard/payroll/runs`, create a **Draft Run** for the period, and click **Calculate**.
5. Inspect individual employee calculations (Basic, Allowances, OT, Statutory Deductions, Unpaid Absence pro-ration, Net Pay).
6. Have a **second authorized Admin** review and click **Approve** (Maker-Checker blocks self-approval).
7. Click **Lock** to freeze immutable payslip snapshots, then download the **WPS `.sif`** (GCC) or **NEFT `.csv`** (India) bank payment file.
8. After bank transfer completes, click **Mark Paid**. Employees can immediately download their PDF payslips from `/dashboard/ess`.

### 3.3 Line Manager: Daily Routine
1. Check `/dashboard` and `/dashboard/attendance` each morning for late arrivals and absentees.
2. Open `/dashboard/approvals` (and Notification Bell) to approve, reject (with mandatory reason), or delegate pending leave/overtime/shift-swap requests.
3. Open `/dashboard/scheduling` weekly to publish upcoming team shift assignments (the system automatically warns if an assignment causes an overlap or violates the 11-hour minimum rest period).

### 3.4 Employee: Daily & Monthly Routine
1. **Daily Punch:** Walk up to the branch tablet (`/attendance`), look at the camera and blink/turn slightly until the green confirmation card displays **Check-In / Check-Out**. If camera fails, tap **Use PIN** and enter `Employee Code` + `PIN`.
2. **Self-Service (`/dashboard/ess`):** Log in from phone/browser, switch language (`AR` for Arabic RTL or regional South Indian language) in the topbar, check attendance logs, view remaining leave balances, submit a leave request at `/dashboard/leave/requests`, check assigned shifts, and download monthly **PDF Payslips**.

---

## 4. Common Troubleshooting FAQ

| Symptom | Cause | Resolution |
| :--- | :--- | :--- |
| Kiosk shows `Camera Unavailable / Denied` | Accessed over plain `http://` (non-localhost) or browser camera permission blocked | Always serve `/attendance` over `HTTPS` and allow Camera permission in browser site settings. |
| `LIVENESS_FAILED` on real employee | Employee held completely still without blinking or lighting is too dim | Ask employee to blink naturally or turn head slightly; improve front lighting or use PIN fallback. |
| `OFFLINE_PIN_PROHIBITED` on kiosk | Tablet has lost Wi-Fi and employee tried PIN fallback | Reconnect Wi-Fi (PIN requires server-side hash & lockout verification) or use Face recognition, which works offline. |
| `403 Maker-Checker violation` when approving payroll or leave | Logged-in user is the same user who created the payroll run or submitted the request | Have a second authorized Manager or Admin log in to approve. |
| `401 Unauthorized` on kiosk sync | Kiosk device key was revoked or never entered | Provision a fresh device key in `/dashboard/settings` and paste it into the `/attendance` provisioning modal. |
| Arabic text appears Left-to-Right | Language preference still set to `en` | Click the language selector in the topbar and select `العربية (AR)`; `<html dir="rtl">` applies immediately. |
