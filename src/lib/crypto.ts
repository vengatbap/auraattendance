import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const ENCRYPTED_ENVELOPE_VERSION = 1;

export interface EncryptedPayload {
  v: number;
  alg: "aes-256-gcm";
  iv: string;
  tag: string;
  data: string;
}

const DEV_FALLBACK_KEY = "dev-only-insecure-jwt-secret-change-before-production";

function deriveKey(purpose: string): Buffer {
  const baseSecret =
    process.env.BIOMETRIC_ENCRYPTION_KEY ||
    process.env.ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === "production" ? "" : DEV_FALLBACK_KEY);

  if (!baseSecret) {
    throw new Error("FATAL: BIOMETRIC_ENCRYPTION_KEY or JWT_SECRET must be set in production.");
  }

  return Buffer.from(
    hkdfSync("sha256", Buffer.from(baseSecret, "utf8"), Buffer.from("aura-attendance-v2-salt"), Buffer.from(purpose, "utf8"), 32)
  );
}

/**
 * Encrypts a UTF-8 string using AES-256-GCM with a purpose-derived key.
 */
export function encryptSecret(plaintext: string, purpose = "general"): EncryptedPayload {
  const key = deriveKey(purpose);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    v: ENCRYPTED_ENVELOPE_VERSION,
    alg: "aes-256-gcm",
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: encrypted.toString("base64"),
  };
}

/**
 * Decrypts an AES-256-GCM EncryptedPayload back to UTF-8 string.
 */
export function decryptSecret(payload: EncryptedPayload, purpose = "general"): string {
  const key = deriveKey(purpose);
  const iv = Buffer.from(payload.iv, "base64");
  const tag = Buffer.from(payload.tag, "base64");
  const data = Buffer.from(payload.data, "base64");

  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString("utf8");
}

export function isEncryptedPayload(value: unknown): value is EncryptedPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.v === ENCRYPTED_ENVELOPE_VERSION &&
    obj.alg === "aes-256-gcm" &&
    typeof obj.iv === "string" &&
    typeof obj.tag === "string" &&
    typeof obj.data === "string"
  );
}

/**
 * Encrypts a 128-d face biometric embedding for at-rest storage in JSONB.
 */
export function encryptEmbedding(embedding: number[]): EncryptedPayload {
  return encryptSecret(JSON.stringify(embedding), "biometric-embedding");
}

/**
 * Decrypts a stored biometric embedding. Backward-compatible with legacy plaintext number[] rows
 * until all records are re-encrypted.
 */
export function decryptEmbedding(stored: unknown): number[] | null {
  if (Array.isArray(stored)) {
    return stored.every((v) => typeof v === "number" && Number.isFinite(v))
      ? (stored as number[])
      : null;
  }
  if (isEncryptedPayload(stored)) {
    try {
      const parsed = JSON.parse(decryptSecret(stored, "biometric-embedding"));
      if (Array.isArray(parsed) && parsed.every((v) => typeof v === "number" && Number.isFinite(v))) {
        return parsed as number[];
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * One-way SHA-256 hex hash for reset tokens, invite tokens, session JTIs, and device keys.
 */
export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}
