# Phase 7 — 2-Cycle Shadow Payroll Reconciliation Report

**Date:** 2026-12-11  
**Automated Verification Harness:** `src/modules/payroll/__tests__/phase7-shadow-payroll-reconciliation.test.ts`  
**Automated Reconciliation Result:** **0.000 BHD variance (exact fil) & 0.00 INR variance (exact paisa)** across 2 consecutive monthly cycles.

---

## 1. Tenant A — GCC Bahrain (`BHD`, 3-Decimal Precision)

### Cycle 1 (October 2026 — Standard, Paid Leave, Overtime & SIO)

| Employee | Nationality | Basic (BHD) | Allowances | OT Pay | Gross Pay | SIO Deduction | Unpaid Absence | Expected Net | Aura Engine Net | Variance |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `BH-001` Hasan Al-Khalifa | Citizen | 800.000 | 200.000 | 19.232 | **1019.232** | 72.000 | 0.000 | **947.232** | **947.232** | **0.000** |
| `BH-002` Arjun Nair | Expat | 520.000 | 100.000 | 0.000 | **620.000** | 5.200 | 0.000 | **614.800** | **614.800** | **0.000** |
| **Cycle 1 Total** | — | **1320.000** | **300.000** | **19.232** | **1639.232** | **77.200** | **0.000** | **1562.032** | **1562.032** | **0.000** |

- **Accounting Identity Check:** `1639.232 (Gross) - 77.200 (Deductions) = 1562.032 (Net)` — **EXACT MATCH**.
- **EOSB Gratuity Check (`BH-002`, 4 years service):** `3 × 15 + 1 × 30 = 75 days → 520.000 × 75 / 30 = 1300.000 BHD` — **EXACT MATCH**.
- **WPS SIF Export Verification:** Generated `EDR` records + `SCR` control record totaling `2,1562.032,BHD,AURA-PAYROLL` — **VALID**.

### Cycle 2 (November 2026 — Unpaid Leave Pro-Ration & Fractional OT Rounding)

| Employee | Working Days | Unpaid Leave | OT (2.5h @ 3.125) | Gross Pay | Fixed SIO | Unpaid Leave Ded. | Expected Net | Aura Engine Net | Variance |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `BH-002` Arjun Nair | 26 | 2 | 7.813 | **627.813** | 5.200 | 40.000 | **582.613** | **582.613** | **0.000** |

---

## 2. Tenant B — South India (`INR`, 2-Decimal Precision — Tamil Nadu & Karnataka)

### Cycles 1 & 2 (EPF ₹15k Ceiling, ESIC ≤ ₹21k, State-Specific PT & Absence Pro-Ration)

| Cycle | Employee | State | Basic (INR) | Allowances | OT | Gross Pay | Statutory (EPF/ESIC/PT) | Unpaid Absence | Expected Net | Aura Engine Net | Variance |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Cycle 1** | `IN-TN-001` Karthik S. | TN | 30,000.00 | 12,000.00 | 0.00 | **42,000.00** | 2,008.33 *(EPF 1800 + TN PT 208.33)* | 0.00 | **39,991.67** | **39,991.67** | **0.00** |
| **Cycle 2** | `IN-KA-002` Priya G. | KA | 14,000.00 | 4,000.00 | 350.00 | **18,350.00** | 1,815.00 *(EPF 1680 + ESIC 135 + KA PT 0)* | 466.67 | **16,068.33** | **16,068.33** | **0.00** |

- **Payment of Gratuity Act Check (`IN-TN-001`, 6 years):** `(15 / 26) × 30000 × 6 = 103,846.15 INR` — **EXACT MATCH**.
- **NEFT Bank Export Verification:** Generated `NEFT_Salary_Nov-2026.csv` with IFSC codes and exact `39991.67` & `16068.33` net transfer amounts — **VALID**.

---

## 3. Live Customer Pilot Shadow-Run Gate (Field Sign-Off Required)

| Gate Item | Automated Harness | Live Customer Pilot Execution |
| :--- | :--- | :--- |
| Deterministic BigInt BHD (3-dec) & INR (2-dec) math | **PASSED** (`vitest`) | Run parallel against customer legacy payroll for 2 consecutive months |
| WPS SIF & India NEFT bank upload test | **PASSED** (format verified) | Upload test file to pilot customer's bank portal (BBK / NBB / HDFC / ICICI) |
| Statutory rate & wage ceiling legal review | **FLAGGED** (`REQUIRES_LOCAL_COUNSEL_SIGN_OFF`) | Obtain written sign-off from Bahrain/GCC and Indian CA payroll counsel |
