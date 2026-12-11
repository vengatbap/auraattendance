# Phase 7 — Physical Kiosk UAT Protocol & Backup/Restore Verification Runbook

**Date:** 2026-12-11  
**Status Classification:**
- **Software/Automated Controls:** VERIFIED & PASSING (`npm run type-check`, `npm run lint`, `npm test`, `scripts/test-routing.ts`, `scripts/verify-backup-restore.ts`, `npm run build`).
- **Physical Hardware UAT & Live Production PITR Drill:** **PENDING FIELD EXECUTION** (cannot be executed without physical tablets, real lighting conditions, and live Neon staging/production credentials).

---

## 1. Physical Kiosk Hardware UAT Matrix

Execute on target pilot tablets (iPad / Android kiosk tablet) before enabling live workforce punching:

| Test ID | Scenario | Acceptance Criterion | Field Status |
| :--- | :--- | :--- | :--- |
| **K-01** | Provisioning via `/dashboard/settings` Kiosk Terminal Key | Tablet locks to org + site; token stored without user login | Pending Field Test |
| **K-02** | Self-Hosted Model Load (`/models/*`) offline & online | Zero requests to external CDNs; models load < 4s on tablet | Pending Field Test |
| **K-03** | Enrolled employee face check-in (daylight + indoor fluorescent) | Match distance ≤ 0.55, PAD blink/motion passes, < 2s latency | Pending Field Test |
| **K-04** | Low-light / backlit lobby test | Quality gate prompts user or allows clean PIN fallback; 0 false accepts | Pending Field Test |
| **K-05** | Spoof / Presentation Attack (printed photo + phone video) | PAD/liveness rejects replay with `LIVENESS_FAILED` | Pending Field Test |
| **K-06** | Multi-face frame (2 staff standing in camera view) | Rejected immediately before server call (`faceCount > 1`) | Pending Field Test |
| **K-07** | Offline Wi-Fi disconnect → 10 punches → reconnect | Punches queued in IndexedDB & drained cleanly to `/api/attendance/sync` using original `capturedAt` | Pending Field Test |
| **K-08** | Employee PIN fallback + lockout | Valid alphanumeric code + PIN succeeds online; 5 wrong PINs trigger atomic lockout; offline PIN rejected | Pending Field Test |
| **K-09** | Shift-change rush burst (50 punches in 2 minutes) | Zero HTTP 429 rate-limit false positives (kiosk keyed at 120 req/min per `kioskId`) | Pending Field Test |

---

## 2. Database Migration, Backup & Point-in-Time Recovery (PITR) Runbook

### Automated Pre-Flight Verification
Run `npx tsx scripts/verify-backup-restore.ts` to verify all Drizzle migration files (`0000` through `0016_tired_vanisher.sql`) match `drizzle/meta/_journal.json` with zero missing entries.

### Production Neon PostgreSQL Backup & Restore Drill Procedure
1. **Verify Neon PITR Retention:** Confirm Neon project history retention window is set to **≥ 7 days** (or 30 days on Scale/Business plan).
2. **Pre-Migration Branch Snapshot:** Before running `npm run db:migrate`, create an instant Neon branch snapshot `pre-release-YYYYMMDD`.
3. **Apply Migrations on Clean Staging Branch:**
   ```bash
   DATABASE_URL="<staging-branch-url>" npm run db:migrate
   ALLOW_DB_TESTS=true TEST_DATABASE_URL="<staging-branch-url>" DATABASE_URL="<staging-branch-url>" npm test
   ```
4. **Quarterly Restore Drill (Target: RPO ≤ 5 min, RTO ≤ 30 min):**
   - Create a point-in-time recovery branch in Neon at `T - 15 minutes`.
   - Connect read-only psql/app instance and verify row counts on `organizations`, `employees`, `attendance_logs`, `leave_transactions`, `payroll_runs`, and `payslips`.
   - Record measured RTO/RPO, operator name, and UTC timestamp in the compliance audit log.
5. **Secret Rotation Pre-Pilot Checklist:**
   - Rotate `JWT_SECRET` (≥ 32 bytes random hex)
   - Provision dedicated `BIOMETRIC_ENCRYPTION_KEY` (≥ 32 bytes random hex, stored exclusively in secret manager — never committed to Git)
   - Verify `NODE_ENV=production` fails fast if either secret is missing.
