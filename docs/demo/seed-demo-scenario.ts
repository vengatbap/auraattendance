/**
 * Deterministic Demo Seeder: Bahrain Water Services (Expanded Workforce)
 * 
 * Usage: npx tsx docs/demo/seed-demo-scenario.ts
 */

import { db } from "@/db";
import {
  organizations,
  users,
  employees,
  sites,
  departments,
  attendanceCredentials,
  attendanceLogs,
  leaveTypes,
  leaveBalances,
  leaveRequests,
  salarySettings,
  payrollPeriods,
  payrollRuns,
} from "@/db/schema";
import bcrypt from "bcryptjs";
import { eq, and } from "drizzle-orm";

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "true") {
    console.error("🛑 REFUSING TO SEED DEMO DATA IN PRODUCTION ENVIRONMENT!");
    console.error("Set ALLOW_DEMO_SEED=true if you explicitly intend to seed demo data.");
    process.exit(1);
  }

  console.log("🌊 Seeding Flagship Demo Scenario: Bahrain Water Services (DEMO ONLY)...");

  const passwordHash = await bcrypt.hash("Demo1234!", 10);
  const defaultPinHash = await bcrypt.hash("4821", 10);

  // 1. Organization
  let [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, "bahrain-water"));

  if (!org) {
    const [newOrg] = await db
      .insert(organizations)
      .values({
        name: "Bahrain Water Services",
        slug: "bahrain-water",
        subscriptionPlan: "enterprise",
        status: "active",
        attendanceFaceEnabled: true,
        attendancePinFallbackEnabled: true,
      })
      .returning();
    org = newOrg;
  }
  console.log(`✓ Organization ready: ${org.name} (${org.id})`);

  // 2. Demo Users (Super Admin, Tenant Admin, Manager, Supervisor, Payroll Officer, Viewer)
  const usersToSeed = [
    { email: "admin@platform.aura", name: "Alex Morgan", role: "super_admin" as const, isPlatformUser: true },
    { email: "admin@bahrainwater.com", name: "Tariq Al-Mansoor", role: "admin" as const, isPlatformUser: false },
    { email: "manager.ops@bahrainwater.com", name: "Fatima Al-Zaabi", role: "manager" as const, isPlatformUser: false },
    { email: "supervisor@bahrainwater.com", name: "Khalid Al-Shamsi", role: "manager" as const, isPlatformUser: false },
    { email: "payroll@bahrainwater.com", name: "Layla Al-Hosani", role: "admin" as const, isPlatformUser: false },
    { email: "auditor@bahrainwater.com", name: "Zaid Al-Harbi", role: "viewer" as const, isPlatformUser: false },
  ];

  for (const u of usersToSeed) {
    const existing = await db.query.users.findFirst({
      where: eq(users.email, u.email),
    });
    if (!existing) {
      await db.insert(users).values({
        organizationId: u.isPlatformUser ? null : org.id,
        email: u.email,
        passwordHash,
        name: u.name,
        role: u.role,
        isPlatformUser: u.isPlatformUser,
      });
    }
  }
  console.log("✓ Demo Users provisioned.");

  // 3. Departments
  const deptNames = ["Water Distribution", "Plant Maintenance", "Quality & Safety"];
  const deptMap = new Map<string, string>();

  for (const dName of deptNames) {
    let [d] = await db
      .select()
      .from(departments)
      .where(and(eq(departments.organizationId, org.id), eq(departments.name, dName)));
    if (!d) {
      const [newD] = await db
        .insert(departments)
        .values({ organizationId: org.id, name: dName })
        .returning();
      d = newD;
    }
    deptMap.set(dName, d.id);
  }

  // 4. Sites (Tubli Pumping Station, Sitra Desalination, Hidd Pumping Station)
  const sitesData = [
    { name: "Tubli Pumping Station", lat: 26.2089, lng: 50.5577, radius: 250 },
    { name: "Sitra Desalination Plant", lat: 26.1550, lng: 50.6200, radius: 300 },
    { name: "Hidd Pumping Station", lat: 26.2450, lng: 50.6650, radius: 200 },
  ];
  const siteMap = new Map<string, string>();

  for (const s of sitesData) {
    let [st] = await db
      .select()
      .from(sites)
      .where(and(eq(sites.organizationId, org.id), eq(sites.name, s.name)));
    if (!st) {
      const [newSt] = await db
        .insert(sites)
        .values({
          organizationId: org.id,
          name: s.name,
          latitude: s.lat,
          longitude: s.lng,
          radius: s.radius,
          status: "active",
        })
        .returning();
      st = newSt;
    }
    siteMap.set(s.name, st.id);
  }
  console.log("✓ Geofenced Sites created.");

  // 5. 8 Realistic Employees
  const employeeRoster = [
    { code: "BWS-1042", gov: "CPR-890214-5512", name: "Ahmed Hassan", dept: "Water Distribution", site: "Tubli Pumping Station", desig: "Field Maintenance Engineer", salary: "3200.00" },
    { code: "BWS-1043", gov: "CPR-910522-3341", name: "Mariam Al-Hashimi", dept: "Quality & Safety", site: "Tubli Pumping Station", desig: "Water Quality Chemist", salary: "3400.00" },
    { code: "BWS-1044", gov: "CPR-880911-6622", name: "Yousef Al-Shamsi", dept: "Plant Maintenance", site: "Sitra Desalination Plant", desig: "Senior Mechanical Technician", salary: "2900.00" },
    { code: "BWS-1045", gov: "CPR-930419-7711", name: "Noura Al-Marzouqi", dept: "Water Distribution", site: "Tubli Pumping Station", desig: "SCADA Control Specialist", salary: "3100.00" },
    { code: "BWS-1046", gov: "CPR-870303-1199", name: "Omar Al-Qubaisi", dept: "Plant Maintenance", site: "Hidd Pumping Station", desig: "Electrical Systems Engineer", salary: "3500.00" },
    { code: "BWS-1047", gov: "CPR-950815-4422", name: "Aisha Al-Dhaheri", dept: "Quality & Safety", site: "Sitra Desalination Plant", desig: "Environmental Health Officer", salary: "2800.00" },
    { code: "BWS-1048", gov: "CPR-901112-8833", name: "Sami Al-Neyadi", dept: "Water Distribution", site: "Hidd Pumping Station", desig: "Pipeline Pressure Technician", salary: "2600.00" },
    { code: "BWS-1049", gov: "CPR-940728-9955", name: "Dana Al-Habsi", dept: "Plant Maintenance", site: "Tubli Pumping Station", desig: "Intake Valve Inspector", salary: "2750.00" },
  ];

  // 6. Leave Types (Annual, Sick, Unpaid)
  const leaveTypeSpecs = [
    { name: "Annual Leave", code: "AL", annualAllowance: 22, isPaid: true },
    { name: "Sick Leave", code: "SL", annualAllowance: 14, isPaid: true },
    { name: "Unpaid Leave", code: "UL", annualAllowance: 30, isPaid: false },
  ];
  const leaveTypeMap = new Map<string, typeof leaveTypes.$inferSelect>();

  for (const spec of leaveTypeSpecs) {
    let [lt] = await db
      .select()
      .from(leaveTypes)
      .where(and(eq(leaveTypes.organizationId, org.id), eq(leaveTypes.code, spec.code)));
    if (!lt) {
      const [created] = await db
        .insert(leaveTypes)
        .values({ organizationId: org.id, ...spec })
        .returning();
      lt = created;
    }
    leaveTypeMap.set(spec.code, lt);
  }
  const annualLeave = leaveTypeMap.get("AL")!;
  const sickLeave = leaveTypeMap.get("SL")!;

  const employeeMap = new Map<string, typeof employees.$inferSelect>();

  for (const emp of employeeRoster) {
    let [e] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.organizationId, org.id), eq(employees.employeeCode, emp.code)));

    if (!e) {
      const [newE] = await db
        .insert(employees)
        .values({
          organizationId: org.id,
          departmentId: deptMap.get(emp.dept),
          siteId: siteMap.get(emp.site),
          employeeCode: emp.code,
          governmentId: emp.gov,
          name: emp.name,
          email: `${emp.code.toLowerCase()}@bahrainwater.com`,
          phone: "+973-3912-0000",
          designation: emp.desig,
          status: "active",
          isActive: true,
        })
        .returning();
      e = newE;
    }
    employeeMap.set(emp.code, e);

    // Credentials (PIN: 4821)
    const existingCred = await db.query.attendanceCredentials.findFirst({
      where: and(eq(attendanceCredentials.organizationId, org.id), eq(attendanceCredentials.employeeId, e.id)),
    });
    if (!existingCred) {
      await db.insert(attendanceCredentials).values({
        organizationId: org.id,
        employeeId: e.id,
        pinHash: defaultPinHash,
        failedAttempts: 0,
        enabled: true,
      });
    }

    // Salary Setting
    const existingSal = await db.query.salarySettings.findFirst({
      where: and(eq(salarySettings.organizationId, org.id), eq(salarySettings.employeeId, e.id)),
    });
    if (!existingSal) {
      await db.insert(salarySettings).values({
        organizationId: org.id,
        employeeId: e.id,
        currency: "BHD",
        payFrequency: "monthly",
        basicSalary: emp.salary,
        overtimeRate: "1.50",
        workingDaysPerPeriod: "22",
        workingHoursPerDay: "8",
        effectiveFrom: "2026-01-01",
        status: "ACTIVE",
      });
    }

    // Leave Balances (Annual + Sick for current year 2026)
    for (const lt of [annualLeave, sickLeave]) {
      const existingBal = await db.query.leaveBalances.findFirst({
        where: and(
          eq(leaveBalances.organizationId, org.id),
          eq(leaveBalances.employeeId, e.id),
          eq(leaveBalances.leaveTypeId, lt.id)
        ),
      });
      if (!existingBal) {
        await db.insert(leaveBalances).values({
          organizationId: org.id,
          employeeId: e.id,
          leaveTypeId: lt.id,
          year: 2026,
          allocatedDays: lt.annualAllowance,
          usedDays: lt.code === "AL" ? 4.0 : 1.0,
          pendingDays: 0.0,
          status: "ACTIVE",
        });
      }
    }
  }

  // 7. Seed Realistic Attendance Logs & Anomalies for Operations Hub Testing
  const now = new Date();
  const todayStr = now.toISOString().split("T")[0];
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayStr = yesterday.toISOString().split("T")[0];

  const existingLogs = await db
    .select({ id: attendanceLogs.id })
    .from(attendanceLogs)
    .where(eq(attendanceLogs.organizationId, org.id))
    .limit(1);

  if (existingLogs.length === 0) {
    const emp1042 = employeeMap.get("BWS-1042")!;
    const emp1043 = employeeMap.get("BWS-1043")!;
    const emp1044 = employeeMap.get("BWS-1044")!;
    const emp1045 = employeeMap.get("BWS-1045")!;
    const emp1046 = employeeMap.get("BWS-1046")!;
    const tubliId = siteMap.get("Tubli Pumping Station")!;
    const sitraId = siteMap.get("Sitra Desalination Plant")!;
    const hiddId = siteMap.get("Hidd Pumping Station")!;

    await db.insert(attendanceLogs).values([
      // Normal Present Shift (Today)
      {
        organizationId: org.id,
        employeeId: emp1042.id,
        siteId: tubliId,
        date: todayStr,
        checkInTime: new Date(`${todayStr}T07:55:00Z`),
        checkOutTime: new Date(`${todayStr}T16:30:00Z`),
        status: "present",
        authenticationMethod: "FACE",
        authenticationResult: "VERIFIED",
        confidenceScore: 0.94,
        gpsDistanceMeters: 12,
        flags: [],
      },
      // Late Arrival (Today)
      {
        organizationId: org.id,
        employeeId: emp1043.id,
        siteId: tubliId,
        date: todayStr,
        checkInTime: new Date(`${todayStr}T09:42:00Z`),
        status: "late",
        authenticationMethod: "PIN",
        authenticationResult: "VERIFIED",
        gpsDistanceMeters: 18,
        flags: [],
      },
      // ANOMALY 1: Missing Checkout (Yesterday — appears in Operations Hub)
      {
        organizationId: org.id,
        employeeId: emp1044.id,
        siteId: sitraId,
        date: yesterdayStr,
        checkInTime: new Date(`${yesterdayStr}T08:05:00Z`),
        checkOutTime: null,
        status: "present",
        authenticationMethod: "FACE",
        authenticationResult: "VERIFIED",
        confidenceScore: 0.91,
        gpsDistanceMeters: 20,
        flags: [],
      },
      // ANOMALY 2: Outside Geofence (Yesterday — appears in Operations Hub)
      {
        organizationId: org.id,
        employeeId: emp1045.id,
        siteId: tubliId,
        date: yesterdayStr,
        checkInTime: new Date(`${yesterdayStr}T08:10:00Z`),
        checkOutTime: new Date(`${yesterdayStr}T17:00:00Z`),
        status: "present",
        authenticationMethod: "FACE",
        authenticationResult: "VERIFIED",
        confidenceScore: 0.89,
        gpsDistanceMeters: 480,
        flags: ["OUTSIDE_GEOFENCE"],
      },
      // ANOMALY 3: Low Confidence Face Match (Today — appears in Operations Hub)
      {
        organizationId: org.id,
        employeeId: emp1046.id,
        siteId: hiddId,
        date: todayStr,
        checkInTime: new Date(`${todayStr}T08:15:00Z`),
        status: "present",
        authenticationMethod: "FACE",
        authenticationResult: "VERIFIED",
        confidenceScore: 0.52,
        gpsDistanceMeters: 15,
        flags: ["LOW_CONFIDENCE"],
      },
    ]);
    console.log("✓ Seeded 5 realistic attendance logs (including 3 Operations Hub anomalies).");
  }

  // 8. Seed Sample Pending Leave Request (for Manager Approval Testing)
  const emp1047 = employeeMap.get("BWS-1047")!;
  const existingLeaveReq = await db
    .select({ id: leaveRequests.id })
    .from(leaveRequests)
    .where(and(eq(leaveRequests.organizationId, org.id), eq(leaveRequests.employeeId, emp1047.id)))
    .limit(1);

  if (existingLeaveReq.length === 0) {
    await db.insert(leaveRequests).values({
      organizationId: org.id,
      employeeId: emp1047.id,
      leaveTypeId: annualLeave.id,
      startDate: "2026-12-20",
      endDate: "2026-12-21",
      requestedDays: 2,
      reason: "Family travel — scheduled annual leave",
      status: "PENDING",
      submittedAt: new Date(),
    });
    await db
      .update(leaveBalances)
      .set({ pendingDays: 2.0 })
      .where(
        and(
          eq(leaveBalances.organizationId, org.id),
          eq(leaveBalances.employeeId, emp1047.id),
          eq(leaveBalances.leaveTypeId, annualLeave.id)
        )
      );
    console.log("✓ Seeded Pending Annual Leave Request for Aisha Al-Dhaheri (BWS-1047).");
  }

  // 9. Seed Monthly Payroll Period + DRAFT Payroll Run (for Calculate -> Approve -> Lock -> Payslip testing)
  const monthPrefix = todayStr.slice(0, 7); // YYYY-MM
  const periodName = `Monthly Payroll ${monthPrefix}`;
  let [period] = await db
    .select()
    .from(payrollPeriods)
    .where(and(eq(payrollPeriods.organizationId, org.id), eq(payrollPeriods.name, periodName)))
    .limit(1);

  if (!period) {
    const [createdPeriod] = await db
      .insert(payrollPeriods)
      .values({
        organizationId: org.id,
        name: periodName,
        periodStart: `${monthPrefix}-01`,
        periodEnd: `${monthPrefix}-28`,
        status: "DRAFT",
      })
      .returning();
    period = createdPeriod;
  }

  const existingRun = await db
    .select({ id: payrollRuns.id })
    .from(payrollRuns)
    .where(and(eq(payrollRuns.organizationId, org.id), eq(payrollRuns.payrollPeriodId, period.id)))
    .limit(1);

  if (existingRun.length === 0) {
    await db.insert(payrollRuns).values({
      organizationId: org.id,
      payrollPeriodId: period.id,
      status: "DRAFT",
      totalEmployees: 0,
      totalGrossPay: "0.00",
      totalDeductions: "0.00",
      totalNetPay: "0.00",
    });
    console.log(`✓ Seeded DRAFT Payroll Run for ${periodName}.`);
  }

  // 10. Seed Suspended Tenant (for negative login & tenant isolation testing)
  let [suspendedOrg] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, "suspended-qa-corp"))
    .limit(1);

  if (!suspendedOrg) {
    const [created] = await db
      .insert(organizations)
      .values({
        name: "Suspended QA Corp",
        slug: "suspended-qa-corp",
        subscriptionPlan: "starter",
        status: "suspended",
      })
      .returning();
    suspendedOrg = created;
  }

  const existingBlockedUser = await db.query.users.findFirst({
    where: eq(users.email, "blocked@suspended-qa.com"),
  });
  if (!existingBlockedUser) {
    await db.insert(users).values({
      organizationId: suspendedOrg.id,
      email: "blocked@suspended-qa.com",
      passwordHash,
      name: "Suspended Tenant Admin",
      role: "admin",
      isPlatformUser: false,
    });
    console.log("✓ Seeded Suspended Tenant account: blocked@suspended-qa.com (Demo1234!)");
  }

  console.log("\n=======================================================");
  console.log("🎉 FULL QA & DEMO WORKFORCE SUCCESSFULLY SEEDED!");
  console.log("=======================================================");
  console.log("Organization: Bahrain Water Services (slug: bahrain-water)");
  console.log("Super Admin:  admin@platform.aura / Demo1234!");
  console.log("Tenant Admin: admin@bahrainwater.com / Demo1234!");
  console.log("Manager:      manager.ops@bahrainwater.com / Demo1234!");
  console.log("Supervisor:   supervisor@bahrainwater.com / Demo1234!");
  console.log("Payroll Mgr:  payroll@bahrainwater.com / Demo1234!");
  console.log("Viewer:       auditor@bahrainwater.com / Demo1234!");
  console.log("Suspended:    blocked@suspended-qa.com / Demo1234! (Expect 403)");
  console.log("Kiosk PIN:    BWS-1042..BWS-1049 | PIN: 4821");
  console.log("Sites:        Tubli Pumping, Sitra Desalination, Hidd Pumping");
  console.log("=======================================================\n");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Seeding failed:", err);
    process.exit(1);
  });
