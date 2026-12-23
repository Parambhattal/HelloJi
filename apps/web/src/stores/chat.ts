import type { EndReason, MatchView, MediaStatus, Mode, RoomStateView } from "@helloji/shared-types";
import { toast } from "@helloji/ui";
import { create } from "zustand";
import { Peer, type Signal, type Strength } from "../services/peer";
import { connectSocket, markFinal, send, socket, SocketFailure } from "../services/socket";
import { usePrefs } from "./prefs";
import { useSession } from "./session";

export type Phase = "idle" | "searching" | "connecting" | "connected" | "ended" | "replaced";
export interface Message { id: string; mine: boolean; text: string; at: number; state: "sending" | "sent" | "delivered" | "read" | "failed"; flagged?: boolean; error?: string }

interface Chat {
  phase: Phase;
  mode: Mode;
  online: boolean;
  search: "searching" | "widened" | "timeout";
  match: MatchView | null;
  /** The conversation that just ended, so it can still be reported. */
  lastMatchId: string | null;
  endReason: { reason: EndReason; byPartner: boolean } | null;
  connectedAt: number | null;
  messages: Message[];
  partnerTyping: boolean;
  partnerAway: boolean;
  partnerMedia: MediaStatus;
  remoteStream: MediaStream | null;
  strength: Strength;
  interrupted: boolean;
  friend: "none" | "sent" | "received" | "friends";
  room: RoomStateView | null;
}
const fresh = { match: null, connectedAt: null, messages: [], partnerTyping: false, partnerAway: false, partnerMedia: { audio: true, video: true }, remoteStream: null, strength: "unknown", interrupted: false, friend: "none" } as const;
export const useChat = create<Chat>(() => ({ phase: "idle", mode: "text", online: false, search: "searching", lastMatchId: null, endReason: null, room: null, ...fresh, messages: [] }));
const set = useChat.setState, get = useChat.getState;

let peer: Peer | null = null;
let localStream: MediaStream | null = null;
let localStatus: MediaStatus = { audio: true, video: true };
/** Signals can arrive a moment before we've built our side of the connection. */
let early: Signal[] = [];
let typingSent = false, typingTimer: ReturnType<typeof setTimeout> | undefined;

const fail = (e: unknown) => { if (e instanceof Error) toast(e.message, "bad"); };
const isCurrent = (matchId: string) => get().match?.matchId === matchId;
function closePeer() { peer?.close(); peer = null; early = []; }

export const setLocalMedia = (stream: MediaStream | null, status: MediaStatus) => {
  localStream = stream;
  localStatus = status;
  peer?.setStatus(status);
};
export const replaceTrack = (t: MediaStreamTrack) => peer?.replaceTrack(t);
export const setQuality = (q: Parameters<Peer["setQuality"]>[0]) => peer?.setQuality(q);

const joinQueue = () => send("queue:join", { mode: get().mode, preferences: usePrefs.getState().match });

/** Connects first if needed; `session:ready` then does the joining. */
export function startSearching(mode: Mode) {
  set({ ...fresh, messages: [], phase: "searching", mode, search: "searching", endReason: null, lastMatchId: null });
  if (socket.connected) joinQueue().catch(giveUp);
  else connectSocket();
}
function giveUp(e: unknown) {
  if (e instanceof SocketFailure && (e.code === "ALREADY_IN_MATCH" || e.code === "SESSION_NOT_READY" || e.code === "OFFLINE")) return; // session:ready sorts these out
  fail(e);
  if (get().phase === "searching") set({ phase: "idle" });
  if (e instanceof SocketFailure && e.code === "AGE_CHECK_REQUIRED") void useSession.getState().reload();
}
export function resumeConversation(mode: Mode) { set({ ...fresh, messages: [], phase: "connecting", mode, endReason: null }); connectSocket(); }

export function nextStranger() {
  const { match, mode } = get();
  if (!match) return startSearching(mode);
  const matchId = match.matchId;
  closePeer();
  set({ ...fresh, messages: [], phase: "searching", search: "searching", endReason: null, lastMatchId: matchId });
  send("match:next", { matchId }).catch(giveUp);
}
export function stop() {
  const { match, phase } = get();
  closePeer();
  if (match) {
    send("match:end", { matchId: match.matchId }).catch(() => {});
    set({ ...fresh, phase: "ended", endReason: { reason: "stop", byPartner: false }, lastMatchId: match.matchId, messages: get().messages });
  } else {
    if (phase === "searching") send("queue:leave", {}).catch(() => {});
    set({ ...fresh, messages: [], phase: "idle" });
  }
}
/** Leaving the page: end everything and stop counting as online. */
export function leave() {
  const { match, room } = get();
  if (socket.connected) {
    if (match) send("match:end", { matchId: match.matchId }).catch(() => {});
    if (room) send("room:leave", { code: room.code }).catch(() => {});
  }
  closePeer();
  set({ ...fresh, messages: [], phase: "idle", room: null, endReason: null, lastMatchId: null });
  setTimeout(() => { if (get().phase === "idle" && !get().room) socket.disconnect(); }, 300);
}
export function useHere(mode: Mode) { set({ phase: "idle", mode }); }

export function say(text: string) {
  const { match } = get(), id = crypto.randomUUID();
  if (!match) return;
  set((s) => ({ messages: [...s.messages, { id, mine: true, text, at: Date.now(), state: "sending" }] }));
  setTyping(false);
  void deliver(match.matchId, id, text);
}
export function retry(m: Message) {
  const { match } = get();
  if (!match) return;
  patch(m.id, { state: "sending", error: undefined });
  void deliver(match.matchId, m.id, m.text);
}
async function deliver(matchId: string, clientId: string, text: string) {
  try {
    const { sentAt } = await send("chat:send", { matchId, clientId, text });
    patch(clientId, { at: sentAt }, "sent");
  } catch (e) {
    patch(clientId, { state: "failed", error: e instanceof Error ? e.message : undefined });
  }
}
const RANK = { failed: 0, sending: 0, sent: 1, delivered: 2, read: 3 };
function patch(id: string, p: Partial<Message>, state?: Message["state"]) {
  // Receipts can overtake the send acknowledgement, so a message's state only ever moves forward.
  set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...p, ...(state && RANK[state] > RANK[m.state] ? { state } : {}) } : m)) }));
}
export function setTyping(typing: boolean) {
  const { match } = get();
  clearTimeout(typingTimer);
  if (typing) typingTimer = setTimeout(() => setTyping(false), 3500);
  if (!match || typing === typingSent) return;
  typingSent = typing;
  if (socket.connected) socket.emit("chat:typing", { matchId: match.matchId, typing });
}

export async function report(p: { matchId: string; reason: Parameters<typeof send<"report:create">>[1]["reason"]; details?: string; block: boolean }) { await send("report:create", p); }
export async function block() { const { match } = get(); if (match) await send("user:block", { matchId: match.matchId }); }
export async function befriend() {
  const { match } = get();
  if (!match) return;
  try { const { status } = await send("friend:request", { matchId: match.matchId }); set({ friend: status === "accepted" ? "friends" : "sent" }); } catch (e) { fail(e); }
}
export const enterRoom = (code: string, mode: Mode) => { pendingRoom = code; set({ ...fresh, messages: [], mode, phase: "idle", endReason: null }); if (socket.connected) send("room:enter", { code }).catch(fail); else connectSocket(); };
export const decideRoom = (code: string, approve: boolean) => send("room:decide", { code, approve }).catch(fail);
export const leaveRoomPage = () => { pendingRoom = null; leave(); };
let pendingRoom: string | null = null;

function startPeer(match: MatchView) {
  peer?.close();
  if (!localStream) return;
  const { matchId, epoch } = match;
  const mine = (peer = new Peer({
    matchId, epoch, polite: match.polite, stream: localStream, quality: usePrefs.getState().quality,
    on: {
      onStream: (remoteStream) => set({ remoteStream }),
      onConnected: () => { set({ interrupted: false }); send("match:connected", { matchId }).catch(() => {}); if (get().connectedAt) set({ phase: "connected" }); },
      onInterrupted: () => set({ interrupted: true }),
      onStatus: (partnerMedia) => set({ partnerMedia }),
      onStrength: (strength) => set({ strength }),
      onFailed: () => {
        if (peer !== mine) return;
        closePeer();
        send("match:end", { matchId, reason: "connect_failed" }).catch(() => set({ ...fresh, messages: get().messages, phase: "ended", endReason: { reason: "connect_failed", byPartner: false }, lastMatchId: matchId }));
      },
    },
  }));
  mine.setStatus(localStatus);
  void mine.start();
  for (const s of early.splice(0)) mine.receive(s);
}
function signal(s: Signal) {
  const { match } = get();
  if (match?.matchId !== s.p.matchId) return;
  if (peer && match.epoch === s.p.epoch) peer.receive(s);
  else if (s.p.epoch >= match.epoch) early.push(s);
}

socket.on("connect", () => {
  const { match } = get();
  set({ online: true });
  send("session:init", match ? { resumeMatchId: match.matchId, hasPeer: match.mode === "text" || !!peer?.alive } : {}).catch(fail);
});
socket.on("disconnect", () => set({ online: false }));
socket.on("error", (e) => { if (e.code !== "MATCH_ENDED" && e.code !== "NOT_IN_MATCH") toast(e.message, "bad"); });
socket.on("session:ready", ({ activeMatch }) => {
  const { phase, match } = get();
  if (activeMatch) {
    // Picking up a conversation, after a refresh or a dropped connection.
    if (activeMatch.connectedAt) set({ connectedAt: activeMatch.connectedAt });
    if (match?.matchId !== activeMatch.matchId) set({ match: activeMatch, mode: activeMatch.mode });
    if (activeMatch.mode === "text" && activeMatch.connectedAt) set({ phase: "connected" });
    else if (!activeMatch.connectedAt) send("match:accept", { matchId: activeMatch.matchId }).catch(() => {});
  } else if (match || phase === "connecting") {
    closePeer();
    set({ ...fresh, messages: get().messages, phase: "ended", endReason: { reason: "disconnected", byPartner: false }, lastMatchId: match?.matchId ?? null });
  } else if (phase === "searching") joinQueue().catch(giveUp);
  if (pendingRoom && !activeMatch) send("room:enter", { code: pendingRoom }).catch(fail);
});
socket.on("session:replaced", () => { markFinal(); closePeer(); set({ ...fresh, messages: [], phase: "replaced" }); });
socket.on("session:banned", () => { markFinal(); closePeer(); set({ ...fresh, messages: [], phase: "idle" }); void useSession.getState().reload(); });

socket.on("queue:joined", () => { if (get().phase !== "searching") set({ phase: "searching", search: "searching" }); });
socket.on("queue:status", ({ phase }) => { if (phase !== "paused") set({ search: phase }); });
socket.on("match:found", (match) => {
  closePeer();
  // They stopped searching just as a match arrived. Decline it so the other person isn't left waiting.
  if (get().phase !== "searching" && !match.roomCode) { send("match:end", { matchId: match.matchId }).catch(() => {}); return; }
  typingSent = false;
  set({ ...fresh, messages: [], phase: "connecting", match, mode: match.mode, endReason: null });
  send("match:accept", { matchId: match.matchId }).catch(() => {});
});
socket.on("match:ready", (match) => {
  if (!["connecting", "connected"].includes(get().phase)) return;
  set({ match, phase: match.connectedAt ? "connected" : "connecting", connectedAt: match.connectedAt, remoteStream: null, partnerAway: false });
  if (match.mode !== "text") startPeer(match);
});
socket.on("match:connected", ({ matchId, connectedAt }) => { if (isCurrent(matchId)) set({ phase: "connected", connectedAt }); });
socket.on("match:ended", ({ matchId, reason, byPartner, requeued }) => {
  if (!isCurrent(matchId)) return;
  closePeer();
  if (requeued) set({ ...fresh, messages: [], phase: "searching", lastMatchId: matchId });
  else set({ ...fresh, messages: get().messages, phase: "ended", endReason: { reason, byPartner }, lastMatchId: matchId });
});
socket.on("partner:reconnecting", ({ matchId }) => { if (isCurrent(matchId)) set({ partnerAway: true, partnerTyping: false }); });
socket.on("partner:reconnected", ({ matchId }) => { if (isCurrent(matchId)) set({ partnerAway: false }); });
socket.on("webrtc:offer", (p) => signal({ kind: "offer", p }));
socket.on("webrtc:answer", (p) => signal({ kind: "answer", p }));
socket.on("webrtc:ice-candidate", (p) => signal({ kind: "ice", p }));
socket.on("media:status", ({ matchId, audio, video }) => { if (isCurrent(matchId)) set({ partnerMedia: { audio, video } }); });
socket.on("chat:message", ({ matchId, clientId, text, sentAt, flagged }) => {
  if (!isCurrent(matchId)) return;
  set((s) => ({ partnerTyping: false, messages: [...s.messages, { id: clientId, mine: false, text, at: sentAt, state: "sent", flagged }] }));
  socket.emit("chat:received", { matchId, clientId });
  if (!document.hidden && useSession.getState().me?.profile?.readReceipts) socket.emit("chat:read", { matchId, clientId });
});
socket.on("chat:delivered", ({ clientId }) => patch(clientId, {}, "delivered"));
socket.on("chat:read", ({ clientId }) => patch(clientId, {}, "read"));
socket.on("chat:typing", ({ matchId, typing }) => { if (isCurrent(matchId)) set({ partnerTyping: typing }); });
socket.on("moderation:warning", ({ message }) => toast(message, "warn"));
socket.on("friend:request", ({ matchId }) => { if (isCurrent(matchId)) set({ friend: "received" }); });
socket.on("friend:accepted", ({ matchId }) => { if (isCurrent(matchId)) set({ friend: "friends" }); });
socket.on("friend:invite", ({ from, code }) => toast(`${from} invited you to a private room`, "info", { label: "Open room", run: () => { location.assign(`/room/${code}`); } }));
socket.on("room:state", (room) => {
  set({ room });
  if (room.phase === "closed" || room.phase === "declined") pendingRoom = null;
});
