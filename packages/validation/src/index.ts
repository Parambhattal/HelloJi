import { COUNTRIES, LANGUAGES } from "@helloji/shared-config";
import type { MatchPreferences } from "@helloji/shared-types";
import { z } from "zod";

const country = z.string().refine((c) => COUNTRIES.includes(c), "Unknown country");
const language = z.string().refine((l) => l in LANGUAGES, "Unknown language");
const matchId = z.uuid();
const epoch = z.number().int().min(1).max(10_000);

export const mode = z.enum(["video", "voice", "text"]);
export const reportReason = z.enum(["harassment", "sexual_content", "suspected_minor", "hate_speech", "threats", "spam", "other"]);

export const preferences: z.ZodType<MatchPreferences> = z.strictObject({
  country: country.nullable(),
  showCountry: z.boolean(),
  preferredCountry: z.union([z.literal("any"), country]),
  countryStrict: z.boolean(),
  language,
  preferredLanguage: z.union([z.literal("any"), language]),
  languageStrict: z.boolean(),
  interests: z.array(z.string().regex(/^[a-z0-9-]{1,32}$/)).max(10).transform((a) => [...new Set(a)]),
});

export const DEFAULT_PREFERENCES: MatchPreferences = {
  country: null, showCountry: false, preferredCountry: "any", countryStrict: false,
  language: "en", preferredLanguage: "any", languageStrict: false, interests: [],
};

const empty = z.strictObject({});

export const socketSchemas = {
  "session:init": z.strictObject({ resumeMatchId: matchId.optional(), hasPeer: z.boolean().optional() }),
  "queue:join": z.strictObject({ mode, preferences }),
  "queue:leave": empty,
  "match:accept": z.strictObject({ matchId }),
  "match:connected": z.strictObject({ matchId }),
  "match:next": z.strictObject({ matchId }),
  "match:end": z.strictObject({ matchId, reason: z.enum(["stop", "connect_failed"]).optional() }),
  "webrtc:offer": z.strictObject({ matchId, epoch, sdp: z.string().min(1).max(60_000) }),
  "webrtc:answer": z.strictObject({ matchId, epoch, sdp: z.string().min(1).max(60_000) }),
  "webrtc:ice-candidate": z.strictObject({
    matchId, epoch,
    candidate: z.object({
      candidate: z.string().max(1000), sdpMid: z.string().max(64).nullable(),
      sdpMLineIndex: z.number().int().min(0).max(64).nullable(), usernameFragment: z.string().max(256).nullish(),
    }),
  }),
  "chat:send": z.strictObject({ matchId, clientId: z.uuid(), text: z.string().trim().min(1).max(4000) }),
  "chat:typing": z.strictObject({ matchId, typing: z.boolean() }),
  "chat:received": z.strictObject({ matchId, clientId: z.uuid() }),
  "chat:read": z.strictObject({ matchId, clientId: z.uuid() }),
  "media:status": z.strictObject({ matchId, audio: z.boolean(), video: z.boolean() }),
  "moderation:signal": z.strictObject({ matchId, source: z.enum(["local", "remote"]), score: z.number().min(0).max(1) }),
  "report:create": z.strictObject({ matchId, reason: reportReason, details: z.string().trim().max(1000).optional(), block: z.boolean().optional() }),
  "user:block": z.strictObject({ matchId }),
  "friend:request": z.strictObject({ matchId }),
  "room:enter": z.strictObject({ code: z.string().max(32) }),
  "room:leave": z.strictObject({ code: z.string().max(32) }),
  "room:decide": z.strictObject({ code: z.string().max(32), approve: z.boolean() }),
  "presence:heartbeat": empty,
} as const;

const email = z.email().max(254).transform((e) => e.toLowerCase());
const password = z.string().min(10, "Use at least 10 characters").max(128);
const username = z.string().trim().regex(/^[A-Za-z0-9_]{3,20}$/, "Use 3–20 letters, numbers or underscores");
const token = z.string().min(20).max(200);

export const api = {
  guest: z.strictObject({ challenge: z.string().max(500), solution: z.number().int().min(0), displayName: z.string().trim().max(30).optional() }),
  register: z.strictObject({ email, password, username, challenge: z.string().max(500), solution: z.number().int().min(0) }),
  login: z.strictObject({ email, password: z.string().max(128) }),
  verifyEmail: z.strictObject({ token }),
  forgotPassword: z.strictObject({ email }),
  resetPassword: z.strictObject({ token, password }),
  updateMe: z.strictObject({ username: username.optional(), bio: z.string().trim().max(200).optional(), readReceipts: z.boolean().optional() }),
  deleteMe: z.strictObject({ password: z.string().max(128).optional() }),
  verifyAge: z.discriminatedUnion("method", [
    z.strictObject({ method: z.literal("declared"), birthDate: z.iso.date(), acceptGuidelines: z.literal(true) }),
    z.strictObject({ method: z.literal("attestation"), token: z.string().max(8000), acceptGuidelines: z.literal(true) }),
  ]),
  appeal: z.strictObject({ statement: z.string().trim().min(20, "Tell us a little more (20 characters or more)").max(2000) }),
  report: z.strictObject({ matchId, reason: reportReason, details: z.string().trim().max(1000).optional(), block: z.boolean().optional() }),
  block: z.strictObject({ matchId }),
  createRoom: z.strictObject({
    mode, password: z.string().min(4).max(64).optional(),
    expiresInMinutes: z.number().int().min(10).max(1440).default(60), requireApproval: z.boolean().default(true),
  }),
  joinRoom: z.strictObject({ password: z.string().max(64).optional() }),
  friendInvite: z.strictObject({ mode }),
  admin: {
    login: z.strictObject({ email, password: z.string().max(128), code: z.string().regex(/^\d{6}$/).optional() }),
    resolveReport: z.strictObject({
      action: z.enum(["dismiss", "warn", "restrict", "ban"]), durationHours: z.number().int().min(1).max(8760).optional(),
      note: z.string().trim().min(3).max(1000),
    }),
    createBan: z.strictObject({
      actorId: z.string().regex(/^[ugn]_[A-Za-z0-9-]{8,64}$/), reason: z.string().trim().min(3).max(500),
      durationHours: z.number().int().min(1).max(8760).nullable(),
    }),
    liftBan: z.strictObject({ note: z.string().trim().min(3).max(500) }),
    decideAppeal: z.strictObject({ accept: z.boolean(), note: z.string().trim().min(3).max(1000) }),
    interest: z.strictObject({ slug: z.string().regex(/^[a-z0-9-]{2,32}$/), label: z.string().trim().min(2).max(40), active: z.boolean().default(true) }),
    updateInterest: z.strictObject({ label: z.string().trim().min(2).max(40).optional(), active: z.boolean().optional() }),
    matchmaking: z.strictObject({
      weightInterests: z.number().min(0).max(1), weightLanguage: z.number().min(0).max(1), weightCountry: z.number().min(0).max(1),
      weightWait: z.number().min(0).max(1), relaxAfterMs: z.number().int().min(0).max(120_000), matchTimeoutMs: z.number().int().min(5000).max(300_000),
    }),
    createAdmin: z.strictObject({ email, password: z.string().min(12).max(128), role: z.enum(["SUPER_ADMIN", "ADMIN", "MODERATOR", "ANALYST"]) }),
    updateAdmin: z.strictObject({ role: z.enum(["SUPER_ADMIN", "ADMIN", "MODERATOR", "ANALYST"]).optional(), active: z.boolean().optional(), resetMfa: z.boolean().optional() }),
  },
};
