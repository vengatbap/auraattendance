import bcrypt from "bcryptjs";
import { AttendanceEngineRepository } from "../repository/attendance-engine.repository";

export type AuthenticationMethod = "FACE" | "PIN" | "FINGERPRINT" | "SUPERVISOR";
export type AuthenticationResult = "VERIFIED" | "FAILED";

export interface AuthenticationAttempt {
  method: AuthenticationMethod;
  payload: {
    employeeId?: string;
    faceMatchPassed?: boolean;
    pin?: string;
    performedBy?: string;
    [key: string]: unknown;
  };
  employeeId?: string;
}

export interface AuthenticationOutcome {
  success: boolean;
  method: AuthenticationMethod;
  employeeId?: string;
  reason?: string;
}

export class AuthenticationService {
  static async authenticate(
    orgId: string,
    attempt: AuthenticationAttempt
  ): Promise<AuthenticationOutcome> {
    switch (attempt.method) {
      case "FACE":
        return this.authenticateFace(attempt);
      case "PIN":
        return this.authenticatePin(orgId, attempt);
      case "SUPERVISOR":
        return this.authenticateSupervisor(attempt);
      case "FINGERPRINT":
        return {
          success: false,
          method: "FINGERPRINT",
          reason: "Fingerprint authentication is not yet implemented.",
        };
      default:
        return {
          success: false,
          method: attempt.method,
          reason: "Unknown authentication method",
        };
    }
  }

  private static async authenticateFace(
    attempt: AuthenticationAttempt
  ): Promise<AuthenticationOutcome> {
    const { employeeId, faceMatchPassed } = attempt.payload;

    if (faceMatchPassed && employeeId) {
      return { success: true, method: "FACE", employeeId };
    }
    return {
      success: false,
      method: "FACE",
      reason: "Face verification failed: no matching active employee profile found.",
    };
  }

  private static async authenticatePin(
    orgId: string,
    attempt: AuthenticationAttempt
  ): Promise<AuthenticationOutcome> {
    const { employeeId, pin } = attempt.payload;
    if (!employeeId || !pin) {
      return { success: false, method: "PIN", reason: "Missing employee code or PIN" };
    }

    const credential = await AttendanceEngineRepository.findPinCredential(orgId, employeeId);

    if (!credential) {
      return { success: false, method: "PIN", reason: "No PIN credential found for employee" };
    }

    if (!credential.enabled) {
      return { success: false, method: "PIN", reason: "PIN credential is disabled" };
    }

    if (credential.lockedUntil && new Date() < credential.lockedUntil) {
      return {
        success: false,
        method: "PIN",
        reason: "Account is temporarily locked due to too many failed attempts",
      };
    }

    const isMatch = await bcrypt.compare(pin, credential.pinHash || "");

    if (isMatch) {
      await AttendanceEngineRepository.recordPinSuccess(credential.id, orgId);
      return { success: true, method: "PIN", employeeId };
    }

    const updated = await AttendanceEngineRepository.recordPinFailureAtomic(credential.id, orgId);
    const locked = Boolean(updated?.lockedUntil && new Date() < updated.lockedUntil);
    return {
      success: false,
      method: "PIN",
      reason: locked
        ? "Account locked for 15 minutes after too many failed PIN attempts"
        : "Invalid PIN",
    };
  }

  private static async authenticateSupervisor(
    attempt: AuthenticationAttempt
  ): Promise<AuthenticationOutcome> {
    if (!attempt.payload.performedBy || !attempt.employeeId) {
      return {
        success: false,
        method: "SUPERVISOR",
        reason: "Supervisor override requires an authenticated operator identity and target employee.",
      };
    }
    return { success: true, method: "SUPERVISOR", employeeId: attempt.employeeId };
  }
}
