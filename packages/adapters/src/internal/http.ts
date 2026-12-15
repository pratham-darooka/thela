export type FetchLike = typeof fetch;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Read a short, safe error message from a provider error body. */
export function providerMessage(raw: string): string {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isRecord(parsed)) {
      if (isRecord(parsed.error) && typeof parsed.error.message === "string") return parsed.error.message.slice(0, 200);
      if (typeof parsed.error === "string") return parsed.error.slice(0, 200);
      if (typeof parsed.detail === "string") return parsed.detail.slice(0, 200);
      if (typeof parsed.message === "string") return parsed.message.slice(0, 200);
    }
  } catch {
    // The body is not JSON. Fall through to the plain text slice.
  }
  const trimmed = raw.trim();
  return trimmed.length > 200 ? `${trimmed.slice(0, 200)}…` : trimmed || "empty error body";
}
