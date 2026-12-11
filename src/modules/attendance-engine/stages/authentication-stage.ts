import { PunchStage } from "../engine/pipeline";
import { PunchContext } from "../engine/context";
import { AuthenticationService, AuthenticationAttempt } from "../authentication/authentication.service";
import { AttendanceEngineRepository } from "../repository/attendance-engine.repository";
import { FeatureService, FeatureRegistry } from "@/lib/features";
import { AttendanceFlag } from "../types";

export function isValidFaceDescriptor(descriptor: unknown): descriptor is number[] {
  return (
    Array.isArray(descriptor) &&
    descriptor.length === 128 &&
    descriptor.every((v) => typeof v === "number" && Number.isFinite(v))
  );
}

export function computeEuclideanDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export class AuthenticationStage implements PunchStage {
  async execute(context: PunchContext): Promise<void> {
    if (context.outcome === "REJECTED") return;

    const orgId = context.trusted.organizationId;
    const method = context.input.authMethod || "FACE";
    context.authMethod = method;
    context.authResult = "FAILED";

    if (method === "FACE") {
      const isFaceEnabled = await FeatureService.isEnabled(orgId, FeatureRegistry.FACE);
      if (!isFaceEnabled && !context.organization?.attendanceFaceEnabled) {
        context.outcome = "REJECTED";
        context.warnings.push("Face authentication is disabled for this organization.");
        return;
      }

      // Enforce PAD/liveness checks if liveness metadata explicitly failed or detected multiple faces
      if (context.input.liveness) {
        if (context.input.liveness.faceCount !== undefined && context.input.liveness.faceCount > 1) {
          context.outcome = "REJECTED";
          context.flags.push(AttendanceFlag.LIVENESS_FAILED);
          context.warnings.push("Multiple faces detected in frame. Only one person may punch at a time.");
          return;
        }
        if (context.input.liveness.verified === false) {
          context.outcome = "REJECTED";
          context.flags.push(AttendanceFlag.LIVENESS_FAILED);
          context.warnings.push("Liveness check failed. Please look at the camera and blink or move slightly.");
          return;
        }
      }

      // Zero-trust rule: in FACE mode, NEVER allow untrusted employeeCode/employeeId to bypass biometric matching
      context.input.employeeId = undefined;
      context.input.employeeCode = undefined;

      if (!isValidFaceDescriptor(context.input.descriptor)) {
        context.outcome = "REJECTED";
        context.flags.push(AttendanceFlag.FACE_NOT_REGISTERED);
        context.warnings.push("Valid 128-dimensional biometric face descriptor is required.");
        return;
      }

      const profiles = await AttendanceEngineRepository.findEmployeeProfiles(orgId);
      if (profiles.length === 0) {
        context.outcome = "REJECTED";
        context.flags.push(AttendanceFlag.FACE_NOT_REGISTERED);
        context.warnings.push("No active enrolled face profiles found for this organization.");
        return;
      }

      let bestMatch: { employeeId: string; distance: number } | null = null;
      for (const profile of profiles) {
        const dist = computeEuclideanDistance(context.input.descriptor, profile.embedding);
        if (bestMatch === null || dist < bestMatch.distance) {
          bestMatch = { employeeId: profile.employeeId, distance: dist };
        }
      }

      // Unified Euclidean distance threshold across server & client (default 0.60 for ResNet-34 face-api)
      const maxDistance = context.organization?.faceMatchThreshold ?? 0.6;
      let faceMatchPassed = false;
      let matchedEmployeeId: string | undefined = undefined;

      if (bestMatch) {
        context.faceDistance = bestMatch.distance;
        context.faceThreshold = maxDistance;
        faceMatchPassed = bestMatch.distance <= maxDistance;
        if (faceMatchPassed) {
          matchedEmployeeId = bestMatch.employeeId;
        }
      }

      const authAttempt: AuthenticationAttempt = {
        method: "FACE",
        payload: { employeeId: matchedEmployeeId, faceMatchPassed },
      };

      const result = await AuthenticationService.authenticate(orgId, authAttempt);
      if (result.success && result.employeeId) {
        context.authResult = "VERIFIED";
        context.faceMatchPassed = true;
        context.input.employeeId = result.employeeId;
      } else {
        // CRITICAL P0 FIX: Failed face match MUST reject the punch (never ACCEPTED_WITH_WARNING!)
        context.outcome = "REJECTED";
        context.faceMatchPassed = false;
        context.flags.push(AttendanceFlag.FACE_NOT_REGISTERED);
        context.flags.push(AttendanceFlag.LOW_CONFIDENCE);
        context.warnings.push(result.reason || "Face verification failed.");
      }
    } else if (method === "PIN") {
      if (context.input.isOffline) {
        context.outcome = "REJECTED";
        context.flags.push(AttendanceFlag.OFFLINE_PIN_PROHIBITED);
        context.warnings.push("Offline PIN authentication is not supported.");
        return;
      }

      if (!context.organization?.attendancePinFallbackEnabled) {
        context.outcome = "REJECTED";
        context.warnings.push("PIN fallback authentication is disabled for this organization.");
        return;
      }

      if ((!context.input.employeeCode && !context.input.employeeId) || !context.input.pin) {
        context.outcome = "REJECTED";
        context.warnings.push("Missing employee code or PIN.");
        return;
      }

      let employeeId = context.input.employeeId;
      if (!employeeId && context.input.employeeCode) {
        const employee = await AttendanceEngineRepository.findEmployeeByCode(
          orgId,
          context.input.employeeCode.trim()
        );
        if (!employee) {
          context.outcome = "REJECTED";
          context.warnings.push("Invalid employee code.");
          return;
        }
        employeeId = employee.id;
      }

      const authAttempt: AuthenticationAttempt = {
        method: "PIN",
        payload: { employeeId, pin: context.input.pin },
      };

      const result = await AuthenticationService.authenticate(orgId, authAttempt);
      if (result.success) {
        context.authResult = "VERIFIED";
        context.input.employeeId = result.employeeId;
      } else {
        context.outcome = "REJECTED";
        context.warnings.push(result.reason || "Invalid PIN.");
      }
    } else if (method === "SUPERVISOR") {
      const authAttempt: AuthenticationAttempt = {
        method: "SUPERVISOR",
        payload: { performedBy: context.trusted.performedBy },
        employeeId: context.input.employeeId,
      };

      const result = await AuthenticationService.authenticate(orgId, authAttempt);
      if (result.success) {
        context.authResult = "VERIFIED";
      } else {
        context.outcome = "REJECTED";
        context.warnings.push(result.reason || "Supervisor override rejected.");
      }
    } else {
      context.outcome = "REJECTED";
      context.warnings.push(`Unsupported authentication method: ${method}`);
    }
  }
}
