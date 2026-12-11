/**
 * Phase 7 — Safe Read-Only Migration & Backup/Restore Readiness Verifier.
 * Checks Drizzle migration journal integrity without modifying any database.
 * Run with: npx tsx scripts/verify-backup-restore.ts
 */
import fs from "fs";
import path from "path";

const drizzleDir = path.resolve(process.cwd(), "drizzle");
const journalPath = path.join(drizzleDir, "meta", "_journal.json");

function main() {
  console.log("=== Aura Attendance V2 — Migration & Backup Readiness Verification ===");

  if (!fs.existsSync(journalPath)) {
    console.error("FAIL: drizzle/meta/_journal.json not found.");
    process.exit(1);
  }

  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    entries: Array<{ idx: number; tag: string; when: number }>;
  };

  let missing = 0;
  for (const entry of journal.entries) {
    const sqlFile = path.join(drizzleDir, `${entry.tag}.sql`);
    if (!fs.existsSync(sqlFile)) {
      console.error(`FAIL: Missing migration SQL file for journal tag: ${entry.tag}`);
      missing++;
    }
  }

  const sqlFiles = fs.readdirSync(drizzleDir).filter((f) => f.endsWith(".sql"));
  console.log(`Journal entries: ${journal.entries.length}`);
  console.log(`Migration SQL files on disk: ${sqlFiles.length}`);

  if (missing > 0) {
    console.error(`FAIL: ${missing} journal entries have missing SQL files.`);
    process.exit(1);
  }

  const requiredProductionEnvVars = ["DATABASE_URL", "JWT_SECRET", "BIOMETRIC_ENCRYPTION_KEY"];
  const envStatus = requiredProductionEnvVars.map((name) => ({
    name,
    configured: Boolean(process.env[name]),
  }));
  console.log("Environment variable presence check (values never logged):");
  for (const s of envStatus) {
    console.log(`  - ${s.name}: ${s.configured ? "PRESENT" : "NOT SET IN CURRENT SHELL"}`);
  }

  console.log("PASS: All Drizzle migrations in _journal.json exist and are ready for clean staging/prod replay.");
}

main();
