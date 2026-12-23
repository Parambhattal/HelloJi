export type Mode = "video" | "voice" | "text";

export type SessionState = "IDLE" | "QUEUED" | "RESERVED" | "CONNECTING" | "CONNECTED";
export type MatchState = "RESERVED" | "CONNECTING" | "CONNECTED" | "ENDED";

export type EndReason =
  | "next"
  | "stop"
  | "partner_left"
  | "disconnected"
  | "not_accepted"
  | "connect_failed"
  | "blocked"
  | "reported"
  | "moderation"
  | "room_closed";

export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data: T | null;
  error: { code: string; details?: unknown } | null;
}

export interface MatchPreferences {
  country: string | null;
  showCountry: boolean;
  preferredCountry: string;
  countryStrict: boolean;
  language: string;
  preferredLanguage: string;
  languageStrict: boolean;
  interests: string[];
}

/** Everything a stranger may learn about the person they are matched with. */
export interface PartnerView {
  alias: string;
  country: string | null;
  language: string | null;
  sharedInterests: string[];
  canBefriend: boolean;
}

export interface MatchView {
  matchId: string;
  mode: Mode;
  epoch: number;
  /** The polite peer yields when both sides negotiate at once. */
  polite: boolean;
  partner: PartnerView;
  icebreaker: string | null;
  roomCode: string | null;
  connectedAt: number | null;
}

export interface SessionView {
  kind: "guest" | "user";
  displayName: string;
  ageVerified: boolean;
  guidelinesAccepted: boolean;
  emailVerified: boolean;
  ban: { reason: string; expiresAt: string | null; banId: string } | null;
}

export interface MediaStatus {
  audio: boolean;
  video: boolean;
}

export interface RoomStateView {
  code: string;
  mode: Mode;
  isHost: boolean;
  phase: "waiting" | "pending_approval" | "in_call" | "closed" | "declined";
  guestName: string | null;
  expiresAt: string;
}

export type SdpPayload = { matchId: string; epoch: number; sdp: string };
export type IcePayload = {
  matchId: string;
  epoch: number;
  candidate: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null; usernameFragment?: string | null };
};

export type Ack<T = undefined> = (r: { ok: true; data: T } | { ok: false; error: SocketError }) => void;
export interface SocketError {
  code: string;
  message: string;
  event?: string;
  retryAfterMs?: number;
}

export interface ClientToServerEvents {
  "session:init": (p: { resumeMatchId?: string; hasPeer?: boolean }, ack?: Ack) => void;
  "queue:join": (p: { mode: Mode; preferences: MatchPreferences }, ack?: Ack) => void;
  "queue:leave": (p: Record<string, never>, ack?: Ack) => void;
  "match:accept": (p: { matchId: string }, ack?: Ack) => void;
  "match:connected": (p: { matchId: string }, ack?: Ack) => void;
  "match:next": (p: { matchId: string }, ack?: Ack) => void;
  "match:end": (p: { matchId: string; reason?: "stop" | "connect_failed" }, ack?: Ack) => void;
  "webrtc:offer": (p: SdpPayload, ack?: Ack) => void;
  "webrtc:answer": (p: SdpPayload, ack?: Ack) => void;
  "webrtc:ice-candidate": (p: IcePayload, ack?: Ack) => void;
  "chat:send": (p: { matchId: string; clientId: string; text: string }, ack?: Ack<{ sentAt: number }>) => void;
  "chat:typing": (p: { matchId: string; typing: boolean }) => void;
  "chat:received": (p: { matchId: string; clientId: string }) => void;
  "chat:read": (p: { matchId: string; clientId: string }) => void;
  "media:status": (p: { matchId: string } & MediaStatus) => void;
  "moderation:signal": (p: { matchId: string; source: "local" | "remote"; score: number }) => void;
  "report:create": (p: { matchId: string; reason: ReportReason; details?: string; block?: boolean }, ack?: Ack) => void;
  "user:block": (p: { matchId: string }, ack?: Ack) => void;
  "friend:request": (p: { matchId: string }, ack?: Ack<{ status: "sent" | "accepted" }>) => void;
  "room:enter": (p: { code: string }, ack?: Ack) => void;
  "room:leave": (p: { code: string }, ack?: Ack) => void;
  "room:decide": (p: { code: string; approve: boolean }, ack?: Ack) => void;
  "presence:heartbeat": (p: Record<string, never>) => void;
}

export interface ServerToClientEvents {
  "session:ready": (p: { session: SessionView; activeMatch: MatchView | null }) => void;
  "session:replaced": () => void;
  "session:banned": (p: NonNullable<SessionView["ban"]>) => void;
  "queue:joined": (p: { mode: Mode; joinedAt: number }) => void;
  "queue:status": (p: { phase: "searching" | "widened" | "timeout" | "paused"; waitedMs: number }) => void;
  "match:found": (p: MatchView) => void;
  "match:ready": (p: MatchView) => void;
  "match:connected": (p: { matchId: string; connectedAt: number }) => void;
  "match:ended": (p: { matchId: string; reason: EndReason; byPartner: boolean; requeued: boolean }) => void;
  "partner:disconnected": (p: { matchId: string }) => void;
  "partner:reconnecting": (p: { matchId: string; graceMs: number }) => void;
  "partner:reconnected": (p: { matchId: string }) => void;
  "webrtc:offer": (p: SdpPayload) => void;
  "webrtc:answer": (p: SdpPayload) => void;
  "webrtc:ice-candidate": (p: IcePayload) => void;
  "chat:message": (p: { matchId: string; clientId: string; text: string; sentAt: number; flagged: boolean }) => void;
  "chat:typing": (p: { matchId: string; typing: boolean }) => void;
  "chat:delivered": (p: { matchId: string; clientId: string }) => void;
  "chat:read": (p: { matchId: string; clientId: string }) => void;
  "media:status": (p: { matchId: string } & MediaStatus) => void;
  "presence:count": (p: { online: number }) => void;
  "moderation:warning": (p: { message: string }) => void;
  "friend:request": (p: { matchId: string }) => void;
  "friend:accepted": (p: { matchId: string }) => void;
  "friend:invite": (p: { from: string; code: string; mode: Mode }) => void;
  "room:state": (p: RoomStateView) => void;
  error: (p: SocketError) => void;
}

export type ReportReason = "harassment" | "sexual_content" | "suspected_minor" | "hate_speech" | "threats" | "spam" | "other";
export type AdminRole = "SUPER_ADMIN" | "ADMIN" | "MODERATOR" | "ANALYST";
export type AdminPermission =
  | "analytics:read"
  | "reports:read"
  | "reports:evidence"
  | "reports:act"
  | "bans:permanent"
  | "appeals:decide"
  | "settings:write"
  | "admins:manage"
  | "audit:read";

export interface MatchmakingSettings {
  weightInterests: number;
  weightLanguage: number;
  weightCountry: number;
  weightWait: number;
  /** How long until soft preferences no longer hold a match back. */
  relaxAfterMs: number;
  matchTimeoutMs: number;
}
