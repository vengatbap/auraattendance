/**
 * Safety guard for integration/E2E tests that write to PostgreSQL.
 * Prevents `npm test` from mutating a developer's `.env.local` database by accident.
 * To run DB-backed integration tests against an isolated test database:
 *   ALLOW_DB_TESTS=true TEST_DATABASE_URL=postgres://... npm test
 */
export const canRunDbTests =
  process.env.ALLOW_DB_TESTS === "true" && Boolean(process.env.TEST_DATABASE_URL);
