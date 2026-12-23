import { requireMatch } from "../services/match.service";
import { emitTo } from "../services/realtime";
import { cleanCandidate, cleanSdp } from "../services/turn.service";
import type { Registrar } from "./handler";

export function signaling(on: Registrar) {
  const relay = async (id: string, matchId: string, epoch: number) => {
    const m = await requireMatch(id, matchId);
    // Anything from before a reconnect belongs to a peer connection that no longer exists.
    return m.epoch === epoch && m.mode !== "text" && (m.state === "CONNECTING" || m.state === "CONNECTED") ? m.partner : null;
  };
  for (const event of ["webrtc:offer", "webrtc:answer"] as const) {
    on(event, [60, 60_000], async (p, id) => {
      const to = await relay(id, p.matchId, p.epoch);
      if (to) emitTo(to, event, { ...p, sdp: cleanSdp(p.sdp) });
    });
  }
  on("webrtc:ice-candidate", [400, 60_000], async (p, id) => {
    const to = await relay(id, p.matchId, p.epoch);
    const candidate = cleanCandidate(p.candidate.candidate);
    if (to && candidate !== null) emitTo(to, "webrtc:ice-candidate", { ...p, candidate: { ...p.candidate, candidate } });
  });
  on("media:status", [120, 60_000], async (p, id) => emitTo((await requireMatch(id, p.matchId)).partner, "media:status", p));
}
