import { ZodError } from "zod";
import { AppError } from "@/lib/errors";
import { createApiResponse } from "@/lib/api-response";
import { logger } from "@/lib/logger";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

export function invalidUuidResponse(fieldName = "identifier") {
  return createApiResponse({
    success: false,
    message: `Invalid ${fieldName} format`,
    errors: { code: "INVALID_UUID", field: fieldName },
    status: 400,
  });
}

export async function parseJsonBody<T = Record<string, unknown>>(
  req: Request
): Promise<{ data: T; error: null } | { data: null; error: ReturnType<typeof createApiResponse> }> {
  try {
    const data = (await req.json()) as T;
    if (data === null || typeof data !== "object") {
      return {
        data: null,
        error: createApiResponse({
          success: false,
          message: "Request body must be a valid JSON object",
          errors: { code: "INVALID_JSON" },
          status: 400,
        }),
      };
    }
    return { data, error: null };
  } catch {
    return {
      data: null,
      error: createApiResponse({
        success: false,
        message: "Invalid JSON request body",
        errors: { code: "INVALID_JSON" },
        status: 400,
      }),
    };
  }
}

function extractPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const errObj = error as { code?: unknown; cause?: { code?: unknown } };
  if (typeof errObj.code === "string") return errObj.code;
  if (errObj.cause && typeof errObj.cause.code === "string") return errObj.cause.code;
  return undefined;
}

/**
 * Industry-standard centralized API error handler.
 * - Maps domain AppErrors, ZodErrors, malformed JSON SyntaxErrors, and PostgreSQL error codes cleanly.
 * - Never leaks raw SQL queries or internal stack traces in HTTP 500 responses.
 */
export function handleApiError(error: unknown, fallbackMessage = "Internal server error", context?: string) {
  if (error instanceof AppError) {
    return createApiResponse({
      success: false,
      message: error.message,
      errors: { code: error.code },
      status: error.statusCode,
    });
  }

  if (error instanceof ZodError) {
    return createApiResponse({
      success: false,
      message: "Validation failed",
      errors: error.flatten().fieldErrors,
      status: 400,
    });
  }

  if (error instanceof SyntaxError) {
    return createApiResponse({
      success: false,
      message: "Invalid JSON request body",
      errors: { code: "INVALID_JSON" },
      status: 400,
    });
  }

  const pgCode = extractPgErrorCode(error);
  if (pgCode === "22P02") {
    return createApiResponse({
      success: false,
      message: "Invalid identifier or input format",
      errors: { code: "INVALID_INPUT" },
      status: 400,
    });
  }
  if (pgCode === "23505") {
    return createApiResponse({
      success: false,
      message: "A record with the provided unique value already exists",
      errors: { code: "CONFLICT" },
      status: 409,
    });
  }
  if (pgCode === "23503" || pgCode === "23502") {
    return createApiResponse({
      success: false,
      message: "Referenced record is invalid or required fields are missing",
      errors: { code: "BAD_REQUEST" },
      status: 400,
    });
  }

  logger.error(context || fallbackMessage, error instanceof Error ? error : new Error(String(error)));

  return createApiResponse({
    success: false,
    message: fallbackMessage,
    errors: { code: "INTERNAL_ERROR" },
    status: 500,
  });
}
