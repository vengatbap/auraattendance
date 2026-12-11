import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  encryptSecret,
  decryptSecret,
  encryptEmbedding,
  decryptEmbedding,
  isEncryptedPayload,
  hashToken,
} from "@/lib/crypto";
import { sanitizeCSVCell, sanitizeFilename } from "@/lib/csv";
import { computeAvailableLeaveDays } from "@/modules/leave/service/leave-balance.service";
import { AuthenticationStage } from "../stages/authentication-stage";
import { DecisionStage } from "../stages/decision-stage";
import { PunchContext, OrganizationEntity } from "../engine/context";
import { AttendanceFlag, PunchInput } from "../types";
import { AuthenticationService } from "../authentication/authentication.service";

vi.mock("../authentication/authentication.service", () => ({
  AuthenticationService: {
    authenticate: vi.fn(),
  },
}));

vi.mock("@/lib/features", () => ({
  FeatureRegistry: { FACE: "face", GPS: "gps", OFFLINE: "offline" },
  FeatureService: {
    isEnabled: vi.fn().mockResolvedValue(true),
  },
}));

vi.mock("../repository/attendance-engine.repository", () => ({
  AttendanceEngineRepository: {
    findEmployeeByCode: vi.fn(),
  },
}));

describe("Phase 0 & Phase 2 Security, Biometrics & Data Integrity Unit Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("1. AES-256-GCM Encryption & SHA-256 Token Hashing", () => {
    it("round-trips sensitive secrets with distinct random IVs", () => {
      const cipher1 = encryptSecret("smtp-super-secret", "smtp");
      const cipher2 = encryptSecret("smtp-super-secret", "smtp");
      expect(isEncryptedPayload(cipher1)).toBe(true);
      expect(cipher1.iv).not.toBe(cipher2.iv); // random IV per encryption
      expect(decryptSecret(cipher1, "smtp")).toBe("smtp-super-secret");
      expect(decryptSecret(cipher2, "smtp")).toBe("smtp-super-secret");
    });

    it("rejects decryption under a mismatched context (purpose binding)", () => {
      const cipher = encryptSecret("secret", "smtp");
      expect(() => decryptSecret(cipher, "face_embedding")).toThrow();
    });

    it("round-trips 128-d face embeddings and stays compatible with legacy plaintext arrays", () => {
      const vec = Array.from({ length: 128 }, (_, i) => Number((Math.sin(i) * 0.25).toFixed(6)));
      const encrypted = encryptEmbedding(vec);
      expect(isEncryptedPayload(encrypted)).toBe(true);
      expect(decryptEmbedding(encrypted)).toEqual(vec);
      // Legacy plaintext array compatibility
      expect(decryptEmbedding(vec)).toEqual(vec);
    });

    it("produces deterministic SHA-256 token hashes", () => {
      const h1 = hashToken("token-abc");
      const h2 = hashToken("token-abc");
      expect(h1).toHaveLength(64);
      expect(h1).toBe(h2);
      expect(h1).not.toBe(hashToken("token-xyz"));
    });
  });

  describe("2. Biometric AuthenticationStage & DecisionStage Fail-Closed Guarantees (CRIT-02)", () => {
    const authStage = new AuthenticationStage();
    const decisionStage = new DecisionStage();

    function makeContext(inputOverrides: Partial<PunchInput> = {}): PunchContext {
      return {
        requestId: "req-sec",
        input: {
          clientEventId: "evt-sec-1",
          capturedAt: new Date().toISOString(),
          ...inputOverrides,
        },
        trusted: {
          organizationId: "org-sec",
          requestId: "req-sec",
          ipAddress: "127.0.0.1",
          receivedAt: new Date(),
        },
        organization: {
          id: "org-sec",
          name: "Sec Org",
          status: "active",
          timezone: "UTC",
          lateAfterTime: "09:15",
          gracePeriodMinutes: 15,
          minimumPunchGapMinutes: 30,
          faceMatchThreshold: 0.55,
          allowMultiplePunches: true,
          autoCheckout: false,
          autoCheckoutTime: "23:59",
          attendanceFaceEnabled: true,
          attendancePinFallbackEnabled: true,
        } as unknown as OrganizationEntity,
        flags: [],
        warnings: [],
        isIdempotentRepeat: false,
      };
    }

    it("rejects FACE punch when descriptor is missing even if employeeCode is provided", async () => {
      const ctx = makeContext({
        authMethod: "FACE",
        employeeCode: "EMP-VICTIM",
        // intentionally missing descriptor
      });

      await authStage.execute(ctx);
      expect(ctx.outcome).toBe("REJECTED");
      expect(ctx.employee).toBeUndefined();
      expect(ctx.flags).toContain(AttendanceFlag.FACE_NOT_REGISTERED);
      expect(AuthenticationService.authenticate).not.toHaveBeenCalled();

      await decisionStage.execute(ctx);
      expect(ctx.outcome).toBe("REJECTED");
    });

    it("rejects multi-face frames (liveness.faceCount > 1)", async () => {
      const ctx = makeContext({
        authMethod: "FACE",
        descriptor: Array(128).fill(0.1),
        liveness: { verified: true, faceCount: 2 },
      });

      await authStage.execute(ctx);
      expect(ctx.outcome).toBe("REJECTED");
      expect(ctx.flags).toContain(AttendanceFlag.LIVENESS_FAILED);
      expect(AuthenticationService.authenticate).not.toHaveBeenCalled();
    });

    it("rejects failed PAD / liveness frames (liveness.verified === false)", async () => {
      const ctx = makeContext({
        authMethod: "FACE",
        descriptor: Array(128).fill(0.1),
        liveness: { verified: false, faceCount: 1 },
      });

      await authStage.execute(ctx);
      expect(ctx.outcome).toBe("REJECTED");
      expect(ctx.flags).toContain(AttendanceFlag.LIVENESS_FAILED);
      expect(AuthenticationService.authenticate).not.toHaveBeenCalled();
    });

    it("rejects offline PIN punches", async () => {
      const ctx = makeContext({
        authMethod: "PIN",
        employeeCode: "EMP-001",
        pin: "4821",
        isOffline: true,
      });

      await authStage.execute(ctx);
      expect(ctx.outcome).toBe("REJECTED");
      expect(ctx.flags).toContain(AttendanceFlag.OFFLINE_PIN_PROHIBITED);
    });
  });

  describe("3. Leave Carry-Forward Calculation", () => {
    it("respects carryForwardAllowed=false (ignores carriedForwardDays)", () => {
      const available = computeAvailableLeaveDays(
        { allocatedDays: 20, carriedForwardDays: 5, usedDays: 3, pendingDays: 2 },
        { carryForwardAllowed: false, maxCarryForward: 5 }
      );
      expect(available).toBe(15);
    });

    it("caps carriedForwardDays at maxCarryForward when enabled", () => {
      const available = computeAvailableLeaveDays(
        { allocatedDays: 20, carriedForwardDays: 10, usedDays: 3, pendingDays: 2 },
        { carryForwardAllowed: true, maxCarryForward: 5 }
      );
      expect(available).toBe(20);
    });
  });

  describe("4. CSV Formula Injection & Filename Sanitization", () => {
    it("neutralizes spreadsheet formulas including leading whitespace bypasses", () => {
      expect(sanitizeCSVCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
      expect(sanitizeCSVCell("  =SUM(A1:A5)")).toBe("'  =SUM(A1:A5)");
      expect(sanitizeCSVCell("+1+2")).toBe("'+1+2");
      expect(sanitizeCSVCell('@HYPERLINK("http://evil")')).toBe("\"'@HYPERLINK(\"\"http://evil\"\")\"");
      // Plain negative numeric values remain uncorrupted
      expect(sanitizeCSVCell("-125.50")).toBe("-125.50");
    });

    it("strips CRLF and header injection characters from export filenames", () => {
      expect(sanitizeFilename("2026-01-01\r\nX-Injected: evil")).toBe("2026-01-01X-Injectedevil");
    });
  });
});
