import { MINIMUM_AGE } from "@helloji/shared-config";
import { api, preferences } from "@helloji/validation";
import { Router } from "express";
import { env } from "../config/env";
import { body, csrf, h, limit, ok, requireChatter, requireSession, requireUser } from "../middleware";
import { checkPassword, deleteAccount, exportData, getPreferences, savePreferences } from "../services/account.service";
import { startAttestation, verifyAge } from "../services/age.service";
import { db } from "../services/db";
import { answerRequest, friendByName, inviteFriend, listFriends, removeFriend, requireAccount } from "../services/friend.service";
import { activeMatch, endMatch, matchView } from "../services/match.service";
import { blockPartner, onlineCount } from "../services/presence.service";
import { kick } from "../services/realtime";
import { keys, redis } from "../services/redis.service";
import { closeRoom, createRoom, joinRoom, leaveRoom, myRooms } from "../services/room.service";
import { createReport } from "../services/safety.service";
import { activeBan, sessionView } from "../services/session.service";
import { clearCookies } from "../services/token.service";
import { turnCredentials } from "../services/turn.service";
import { AppError, notFound } from "../utils/errors";

const MIN = 60_000;
const uuid = (v: unknown) => { if (typeof v !== "string" || !/^[0-9a-f-]{36}$/i.test(v)) throw notFound(); return v; };
const str = (v: unknown) => String(v);

export const publicApi = Router();
publicApi.use(csrf);

publicApi.get("/config", (_req, res) => ok(res, "Configuration", {
  modes: { video: env.ENABLE_VIDEO_CHAT, voice: env.ENABLE_VOICE_CHAT, text: env.ENABLE_TEXT_CHAT },
  features: { privateRooms: env.ENABLE_PRIVATE_ROOMS, imageModeration: env.ENABLE_AI_MODERATION, backgroundBlur: env.ENABLE_BACKGROUND_BLUR, googleLogin: !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET },
  ageAssurance: env.AGE_ASSURANCE_MODE, minimumAge: MINIMUM_AGE, maxMessageLength: env.MAX_MESSAGE_LENGTH, heartbeatMs: env.HEARTBEAT_INTERVAL_MS,
  supportEmail: env.SUPPORT_EMAIL ?? null, socialLinks: env.SOCIAL_LINKS,
}));
publicApi.get("/stats/online", h(async (_req, res) => ok(res, "Online now", { online: await onlineCount() })));
publicApi.get("/interests", h(async (_req, res) => ok(res, "Interests", await db.interest.findMany({ where: { active: true }, orderBy: { label: "asc" }, select: { slug: true, label: true } }))));

/* Me */
const users = Router();
publicApi.use("/users", users);
users.get("/me", requireSession, h(async (req, res) => {
  const a = req.actor!;
  const u = a.kind === "user" ? await db.user.findUnique({ where: { id: a.rawId } }) : null;
  ok(res, "Your session", { ...(await sessionView(a)), profile: u && { email: u.email, username: u.username, bio: u.bio, readReceipts: u.readReceipts, hasPassword: !!u.passwordHash, createdAt: u.createdAt } });
}));
users.patch("/me", requireUser, h(async (req, res) => {
  const p = body(req, api.updateMe);
  if (p.username && (await db.user.findFirst({ where: { username: { equals: p.username, mode: "insensitive" }, NOT: { id: req.actor!.rawId } } }))) throw new AppError("USERNAME_TAKEN", "That username is taken.", 409);
  await db.user.update({ where: { id: req.actor!.rawId }, data: p });
  ok(res, "Profile saved");
}));
users.delete("/me", requireSession, limit("delete", 10, 60 * MIN), h(async (req, res) => {
  const a = req.actor!, p = body(req, api.deleteMe);
  if (a.kind === "user") {
    const u = await db.user.findUnique({ where: { id: a.rawId } });
    if (u?.passwordHash && !(await checkPassword(u.passwordHash, p.password ?? ""))) throw new AppError("INVALID_CREDENTIALS", "That password isn't right.", 401);
  }
  const m = await activeMatch(a.id);
  if (m) await endMatch(m.id, "stop", a.id);
  kick(a.id);
  await deleteAccount(a);
  await redis.del(keys.session(a.id), keys.blocks(a.id), keys.recent(a.id));
  clearCookies(res);
  ok(res, "Your account and data were deleted");
}));
users.get("/me/export", requireSession, limit("export", 5, 60 * MIN), h(async (req, res) => {
  res.setHeader("Content-Disposition", 'attachment; filename="helloji-data.json"');
  res.json(await exportData(req.actor!));
}));
users.get("/preferences", requireSession, h(async (req, res) => ok(res, "Preferences", await getPreferences(req.actor!))));
users.patch("/preferences", requireUser, h(async (req, res) => { await savePreferences(req.actor!.rawId, body(req, preferences)); ok(res, "Preferences saved"); }));
users.get("/blocked", requireSession, h(async (req, res) => ok(res, "Blocked people", await db.block.findMany({ where: { blockerId: req.actor!.id }, orderBy: { createdAt: "desc" }, select: { id: true, label: true, createdAt: true } }))));
users.post("/block", requireSession, h(async (req, res) => { await blockPartner(req.actor!.id, body(req, api.block).matchId); ok(res, "Blocked"); }));
users.delete("/block/:id", requireSession, h(async (req, res) => {
  const b = await db.block.findFirst({ where: { id: uuid(req.params.id), blockerId: req.actor!.id } });
  if (!b) throw notFound("That block");
  await db.block.delete({ where: { id: b.id } });
  await redis.srem(keys.blocks(b.blockerId), b.blockedId);
  ok(res, "Unblocked");
}));

/* Friends */
const friends = Router();
publicApi.use("/friends", requireUser, friends);
friends.get("/", h(async (req, res) => ok(res, "Friends", await listFriends(req.actor!.rawId))));
friends.post("/requests/:id/accept", h(async (req, res) => { requireAccount(req.actor!); await answerRequest(req.actor!.rawId, uuid(req.params.id), true); ok(res, "You're now friends"); }));
friends.delete("/requests/:id", h(async (req, res) => { await answerRequest(req.actor!.rawId, uuid(req.params.id), false); ok(res, "Request removed"); }));
friends.delete("/:username", h(async (req, res) => { await removeFriend(req.actor!.rawId, str(req.params.username)); ok(res, "Friend removed"); }));
friends.post("/:username/invite", requireChatter, limit("invite", 20, 10 * MIN), h(async (req, res) => {
  const { friend } = await friendByName(req.actor!.rawId, str(req.params.username));
  const { mode } = body(req, api.friendInvite);
  const room = await createRoom(req.actor!, { mode, expiresInMinutes: 30, requireApproval: true });
  inviteFriend(friend.id, req.actor!.displayName, room.code, mode);
  ok(res, "Invite sent", room, 201);
}));

/* Matching and calls */
publicApi.get("/matchmaking/status", requireSession, h(async (req, res) => {
  const [state, mode, joinedAt] = await redis.hmget(keys.session(req.actor!.id), "state", "mode", "joinedAt");
  ok(res, "Status", { state: state ?? "IDLE", mode: mode ?? null, joinedAt: state === "QUEUED" ? Number(joinedAt) : null });
}));
publicApi.get("/matchmaking/preferences", requireSession, h(async (req, res) => ok(res, "Preferences", await getPreferences(req.actor!))));
publicApi.get("/sessions/current", requireSession, h(async (req, res) => { const m = await activeMatch(req.actor!.id); ok(res, "Current conversation", m ? await matchView(m, req.actor!.id) : null); }));
publicApi.post("/sessions/end", requireSession, h(async (req, res) => { const m = await activeMatch(req.actor!.id); if (m) await endMatch(m.id, "stop", req.actor!.id); ok(res, "Conversation ended"); }));
publicApi.get("/rtc/config", (_req, res) => ok(res, "RTC settings", { iceTransportPolicy: env.ICE_TRANSPORT_POLICY, iceCandidatePoolSize: 2 }));
publicApi.get("/rtc/credentials", requireChatter, limit("turn", 60, 10 * MIN), h(async (_req, res) => ok(res, "Relay credentials", turnCredentials())));

/* Safety */
publicApi.post("/reports", requireSession, limit("report", 20, 10 * MIN), h(async (req, res) => { await createReport(req.actor!.id, body(req, api.report)); ok(res, "Report received. Thank you.", null, 201); }));
publicApi.get("/reports/me", requireSession, h(async (req, res) => ok(res, "Your reports", await db.report.findMany({ where: { reporterId: req.actor!.id }, orderBy: { createdAt: "desc" }, take: 50, select: { number: true, reason: true, status: true, createdAt: true } }))));
publicApi.post("/safety/age-attestation", requireSession, limit("age", 20, 10 * MIN), h(async (req, res) => ok(res, "Continue to the age check", { url: await startAttestation(req.actor!) })));
publicApi.post("/safety/verify-age", requireSession, limit("age", 20, 10 * MIN), h(async (req, res) => { await verifyAge(req.actor!, body(req, api.verifyAge)); ok(res, "Thanks, you're all set"); }));
publicApi.get("/safety/status", requireSession, h(async (req, res) => {
  const ban = await activeBan(req.actor!);
  const appeal = ban && (await db.appeal.findUnique({ where: { banId_actorId: { banId: ban.id, actorId: req.actor!.id } }, select: { status: true, decisionNote: true, createdAt: true } }));
  ok(res, "Safety status", { ...(await sessionView(req.actor!)), appeal });
}));
publicApi.post("/safety/appeal", requireSession, limit("appeal", 5, 60 * MIN), h(async (req, res) => {
  const { statement } = body(req, api.appeal);
  const ban = await activeBan(req.actor!);
  if (!ban) throw new AppError("NO_RESTRICTION", "You don't have a restriction to appeal.", 409);
  const where = { banId_actorId: { banId: ban.id, actorId: req.actor!.id } };
  if (await db.appeal.findUnique({ where })) throw new AppError("ALREADY_APPEALED", "You've already appealed this. A moderator will read it.", 409);
  await db.appeal.create({ data: { banId: ban.id, actorId: req.actor!.id, statement } });
  ok(res, "Appeal sent. A person will read it.", null, 201);
}));

/* Private rooms */
const rooms = Router();
publicApi.use("/rooms", requireChatter, rooms);
rooms.get("/", h(async (req, res) => ok(res, "Your rooms", await myRooms(req.actor!.id))));
rooms.post("/create", limit("room-create", 20, 60 * MIN), h(async (req, res) => ok(res, "Room created", await createRoom(req.actor!, body(req, api.createRoom)), 201)));
rooms.post("/:code/join", limit("room-join", 30, 10 * MIN), h(async (req, res) => ok(res, "Joined", await joinRoom(req.actor!, str(req.params.code), body(req, api.joinRoom).password))));
rooms.post("/:code/leave", h(async (req, res) => { await leaveRoom(req.actor!.id, str(req.params.code)); ok(res, "Left the room"); }));
rooms.delete("/:code", h(async (req, res) => { await closeRoom(req.actor!.id, str(req.params.code)); ok(res, "Room closed"); }));
