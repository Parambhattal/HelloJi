import { CSRF_HEADER } from "@helloji/shared-config";
import type { AdminPermission, AdminRole, ApiResponse } from "@helloji/shared-types";
import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error { constructor(public code: string, message: string) { super(message); } }
export const signedOut = new EventTarget();

export async function call<T = null>(method: "GET" | "POST" | "PATCH" | "PUT", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(`/api/v1/admin${path}`, { method, credentials: "include", headers: { "Content-Type": "application/json", [CSRF_HEADER]: "admin" }, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new ApiError("OFFLINE", "Can't reach the server."); }
  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!json || !res.ok) {
    const e = new ApiError(json?.error?.code ?? "UNREACHABLE", json?.message ?? "The server isn't responding.");
    if (e.code === "UNAUTHENTICATED") signedOut.dispatchEvent(new Event("out"));
    throw e;
  }
  return json.data as T;
}
export const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
export function useData<T>(path: string, every?: number) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState<string | null>(null);
  const load = useCallback(() => call<T>("GET", path).then((d) => { setData(d); setError(null); }, (e) => setError(text(e))), [path]);
  useEffect(() => { setData(null); void load(); if (!every) return; const t = setInterval(() => { if (!document.hidden) void load(); }, every); return () => clearInterval(t); }, [load, every]);
  return { data, error, load };
}

export interface Me { id: string; email: string; role: AdminRole; permissions: AdminPermission[] }
export interface Day { day: string; matches: number; connected: number; video: number; voice: number; text: number; reports: number; messagesBlocked: number; averageWaitMs: number | null; connectionSuccess: number | null; dropRate: number | null; reportRate: number | null }
export interface Overview { online: number; active: number; waiting: { video: number; voice: number; text: number }; pendingReports: number; pendingAppeals: number; series: { at: number; online: number; active: number; waiting: number }[]; days: Day[] }
export interface Ban { id: string; actorId: string; reason: string; automatic: boolean; expiresAt: string | null; liftedAt: string | null; createdAt: string }
export interface Report { id: string; number: number; reportedId: string; source: string; reason: string; details: string; priority: number; status: "pending" | "resolved" | "dismissed"; createdAt: string; evidenceExpiresAt: string | null; match: { mode: string; createdAt?: string; connectedAt?: string | null; endedAt?: string | null; endReason?: string | null } | null }
export interface ReportDetail extends Report { hasEvidence: boolean; priorReports: number; distinctReporters: number; bans: Ban[]; actions: { id: string; action: string; note: string; createdAt: string; admin: { email: string } | null }[] }
export interface Appeal { id: string; actorId: string; statement: string; status: string; decisionNote: string | null; createdAt: string; ban: Ban }
export interface Page<T> { rows: T[]; total: number }
