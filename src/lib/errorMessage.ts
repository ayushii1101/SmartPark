/**
 * Extracts a message from Supabase/PostgREST errors, native errors and plain
 * `{ message }` objects. PostgREST errors are sometimes plain objects rather
 * than `Error` instances, so `instanceof Error` alone is not enough.
 */
export function errorMessage(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;

  if (typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }

  return "";
}
