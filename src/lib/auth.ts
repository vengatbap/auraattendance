import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME } from "@/constants";
import type { SessionPayload, UserRole } from "@/types";
import type { JWTPayload } from "jose";
import { AppError } from "@/lib/errors";
import { hashToken } from "@/lib/crypto";

const DEV_FALLBACK_SECRET = "dev-only-insecure-jwt-secret-change-before-production";

function getJwtSecretKey(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("FATAL: JWT_SECRET environment variable must be set in production.");
    }
    return new TextEncoder().encode(DEV_FALLBACK_SECRET);
  }
  if (process.env.NODE_ENV === "production" && secret.length < 32) {
    throw new Error("FATAL: JWT_SECRET must be at least 32 characters in production.");
  }
  return new TextEncoder().encode(secret);
}

export async function encrypt(payload: SessionPayload, expiresIn: string = "24h") {
  return await new SignJWT(payload as unknown as JWTPayload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getJwtSecretKey());
}

export interface KioskTokenPayload {
  organizationId: string;
  kioskId: string;
  allowedSiteId?: string;
  type: "kiosk";
}

export async function signKioskToken(payload: {
  organizationId: string;
  kioskId: string;
  allowedSiteId?: string;
}) {
  return await new SignJWT({
    ...payload,
    type: "kiosk",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(getJwtSecretKey());
}

export async function verifyKioskToken(input: string): Promise<KioskTokenPayload | null> {
  if (!input) return null;
  try {
    const { payload } = await jwtVerify(input, getJwtSecretKey(), {
      algorithms: ["HS256"],
    });
    if (
      payload.type !== "kiosk" ||
      typeof payload.organizationId !== "string" ||
      typeof payload.kioskId !== "string"
    ) {
      return null;
    }
    return {
      organizationId: payload.organizationId,
      kioskId: payload.kioskId,
      allowedSiteId: typeof payload.allowedSiteId === "string" ? payload.allowedSiteId : undefined,
      type: "kiosk",
    };
  } catch {
    return null;
  }
}

export async function decrypt(input: string): Promise<SessionPayload | null> {
  if (!input) return null;
  try {
    const { payload } = await jwtVerify(input, getJwtSecretKey(), {
      algorithms: ["HS256"],
    });
    if (payload.type === "kiosk") {
      return null;
    }
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

export async function loginSession(
  userId: string,
  role: UserRole,
  organizationId: string | null = null,
  isPlatformUser: boolean = false
) {
  const jti = crypto.randomUUID();
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const user: SessionPayload = {
    userId,
    role,
    organizationId,
    isPlatformUser,
    jti,
    type: "user",
  };
  const sessionToken = await encrypt(user, "24h");

  // Persist server-side session record for immediate revocation on logout/deactivation
  try {
    const { authRepository } = await import("@/modules/auth/repository/auth.repository");
    await authRepository.createSession({
      userId,
      organizationId,
      token: hashToken(jti),
      expiresAt: expires,
    });
  } catch (err) {
    console.error("Failed to persist server-side session record:", err);
  }

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, sessionToken, {
    expires,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

export async function logoutSession() {
  const cookieStore = await cookies();
  const current = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (current) {
    try {
      const payload = await decrypt(current);
      if (payload?.jti) {
        const { authRepository } = await import("@/modules/auth/repository/auth.repository");
        await authRepository.deleteSessionByToken(hashToken(payload.jti));
      }
    } catch {
      // Best-effort revocation
    }
  }

  cookieStore.set(SESSION_COOKIE_NAME, "", {
    expires: new Date(0),
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const session = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!session) return null;
  try {
    const payload = await decrypt(session);
    if (!payload) return null;

    // Enforce server-side session revocation and active user check when jti is present
    if (payload.jti) {
      const { authRepository } = await import("@/modules/auth/repository/auth.repository");
      const activeSession = await authRepository.findActiveSessionWithUser(hashToken(payload.jti));
      if (!activeSession) {
        return null;
      }
      return {
        ...payload,
        role: activeSession.userRole as UserRole,
        isPlatformUser: activeSession.isPlatformUser,
      };
    }

    return payload;
  } catch {
    return null;
  }
}

export function getTenantId(session: SessionPayload | null | undefined): string | null {
  if (!session) return null;
  if (session.isPlatformUser && session.supportTenantId) {
    return session.supportTenantId;
  }
  return session.organizationId || null;
}

/**
 * Resolves an active tenant context for either a normal tenant user
 * OR a platform operator currently inside an audited Support Mode session.
 */
export async function requireActiveTenantContext() {
  const session = await getSession();
  if (!session || !session.userId) {
    throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
  }

  const tenantId = getTenantId(session);
  if (!tenantId) {
    if (session.isPlatformUser) {
      throw new AppError("Platform user cannot act as a tenant without Support Mode", 403, "FORBIDDEN");
    }
    throw new AppError("Tenant context required", 403, "FORBIDDEN");
  }

  return {
    ...session,
    organizationId: tenantId,
  } as SessionPayload & { organizationId: string };
}

export async function requireTenantContext() {
  const session = await getSession();
  if (!session || !session.userId) {
    throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
  }

  if (session.isPlatformUser) {
    if (session.supportTenantId) {
      throw new AppError("Platform user must use requirePlatformTenantAccess to act as tenant", 403, "FORBIDDEN");
    }
    throw new AppError("Platform user cannot act as a tenant", 403, "FORBIDDEN");
  }

  if (!session.organizationId) {
    throw new AppError("Tenant context required", 403, "FORBIDDEN");
  }

  return session as SessionPayload & { organizationId: string };
}

export async function requirePlatformAccess() {
  const session = await getSession();
  if (!session || !session.userId) {
    throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
  }

  if (!session.isPlatformUser) {
    throw new AppError("Platform access required", 403, "FORBIDDEN");
  }

  return session as SessionPayload & { isPlatformUser: true };
}

export async function requirePlatformTenantAccess() {
  const session = await getSession();
  if (!session || !session.userId) {
    throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
  }

  if (!session.isPlatformUser) {
    throw new AppError("Platform access required", 403, "FORBIDDEN");
  }

  if (!session.supportTenantId) {
    throw new AppError("Support tenant context required", 403, "FORBIDDEN");
  }

  return session as SessionPayload & { isPlatformUser: true; supportTenantId: string };
}

export async function enterSupportSession(tenantId: string) {
  const session = await getSession();
  if (!session || !session.isPlatformUser) {
    throw new AppError("Only platform users can enter support mode", 403, "FORBIDDEN");
  }

  const payload: SessionPayload = { ...session, supportTenantId: tenantId };
  const expires = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2 hours
  const token = await encrypt(payload, "2h");

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    expires,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

export async function exitSupportSession() {
  const session = await getSession();
  if (!session || !session.isPlatformUser) return;

  const payload: SessionPayload = { ...session };
  delete payload.supportTenantId;
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
  const token = await encrypt(payload, "24h");

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    expires,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}
