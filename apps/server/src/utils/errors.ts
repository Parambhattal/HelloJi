export class AppError extends Error {
  constructor(public code: string, message: string, public status = 400, public details?: unknown, public retryAfterMs?: number) {
    super(message);
  }
}
export const unavailable = () => new AppError("SERVICE_UNAVAILABLE", "HelloJi can't reach one of its services. Try again in a moment.", 503);
export const notFound = (what = "That") => new AppError("NOT_FOUND", `${what} wasn't found.`, 404);
