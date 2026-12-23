import { CSRF_HEADER } from "@helloji/shared-config";
import type { ApiResponse, SessionView } from "@helloji/shared-types";

export const API_ORIGIN: string = import.meta.env.VITE_API_ORIGIN ?? "";

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) { super(message); }
}

async function raw<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_ORIGIN}/api/v1${path}`, { method, credentials: "include", headers: { "Content-Type": "application/json", [CSRF_HEADER]: "web" }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError("OFFLINE", "Can't reach HelloJi. Check your connection and try again.", 0);
  }
  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!json || !res.ok) throw new ApiError(json?.error?.code ?? "UNREACHABLE", json?.message ?? "HelloJi isn't responding. Try again in a moment.", res.status);
  return json.data as T;
}

let refreshing: Promise<SessionView | null> | null = null;
/** One refresh at a time, shared by everything that needs it. Returns null when there's no session to refresh. */
export const refresh = () => (refreshing ??= raw<SessionView>("POST", "/auth/refresh").catch((e: ApiError) => { if (e.status === 401) return null; throw e; }).finally(() => { refreshing = null; }));

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    return await raw<T>(method, path, body);
  } catch (e) {
    if (e instanceof ApiError && e.code === "UNAUTHENTICATED" && (await refresh())) return raw<T>(method, path, body);
    throw e;
  }
}
export const api = {
  get: <T>(p: string) => request<T>("GET", p),
  post: <T = null>(p: string, b: unknown = {}) => request<T>("POST", p, b),
  patch: <T = null>(p: string, b: unknown) => request<T>("PATCH", p, b),
  del: <T = null>(p: string, b?: unknown) => request<T>("DELETE", p, b),
};
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

/** Solves the anti-bot puzzle in small batches so the page stays responsive. */
export async function solveChallenge(): Promise<{ challenge: string; solution: number }> {
  if (!crypto.subtle) throw new ApiError("INSECURE", "HelloJi needs a secure (https) connection.", 0);
  const { challenge, max } = await api.get<{ challenge: string; max: number }>("/auth/challenge");
  const [salt, target] = challenge.split("|"), enc = new TextEncoder(), BATCH = 400;
  const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
  for (let i = 0; i <= max; i += BATCH) {
    const hashes = await Promise.all(Array.from({ length: BATCH }, (_, k) => crypto.subtle.digest("SHA-256", enc.encode(`${salt}:${i + k}`))));
    const hit = hashes.findIndex((x) => hex(x) === target);
    if (hit >= 0) return { challenge, solution: i + hit };
  }
  throw new ApiError("CHALLENGE_FAILED", "The quick browser check didn't finish. Try again.", 0);
}
