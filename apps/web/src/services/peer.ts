import type { IcePayload, MediaStatus, SdpPayload } from "@helloji/shared-types";
import { api } from "./api";
import { send } from "./socket";

export type Quality = "auto" | "low" | "hd";
export type Strength = "good" | "fair" | "poor" | "unknown";
export type Signal = { kind: "offer" | "answer"; p: SdpPayload } | { kind: "ice"; p: IcePayload };
export interface PeerEvents {
  onStream: (s: MediaStream) => void;
  onConnected: () => void;
  onInterrupted: () => void;
  onFailed: () => void;
  onStatus: (s: MediaStatus) => void;
  onStrength: (s: Strength) => void;
}
interface Relay { iceServers: RTCIceServer[]; expiresAt: number }
interface RtcConfig { iceTransportPolicy: RTCIceTransportPolicy; iceCandidatePoolSize: number }

let relay: Relay | null = null, rtc: RtcConfig | null = null;
async function rtcConfiguration(): Promise<RTCConfiguration> {
  rtc ??= await api.get<RtcConfig>("/rtc/config");
  if (!relay || relay.expiresAt - Date.now() < 15 * 60_000) relay = await api.get<Relay>("/rtc/credentials");
  return { ...rtc, iceServers: relay.iceServers, bundlePolicy: "max-bundle" };
}

const LADDER = [{ h: 180, kbps: 200 }, { h: 360, kbps: 500 }, { h: 480, kbps: 900 }, { h: 720, kbps: 1800 }, { h: 1080, kbps: 3200 }];
const CEILING: Record<Quality, number> = { low: 0, auto: 3, hd: 4 };
const CONNECT_TIMEOUT = 25_000, MAX_RESTARTS = 3;

/** One conversation's peer connection. It's never reused: Next, or a new epoch, means a new Peer. */
export class Peer {
  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private remote = new MediaStream();
  private waitingIce: RTCIceCandidateInit[] = [];
  private inbox: Signal[] = [];
  private busy = false;
  private makingOffer = false;
  private ignoreOffer = false;
  private greeted = false;
  private restarts = 0;
  private closed = false;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private statsTimer?: ReturnType<typeof setInterval>;
  private level: number;
  private steady = 0;
  private last = { lost: 0, received: 0 };
  private status: MediaStatus = { audio: true, video: true };

  constructor(private o: { matchId: string; epoch: number; polite: boolean; stream: MediaStream; quality: Quality; on: PeerEvents }) {
    this.level = Math.min(2, CEILING[o.quality]);
  }

  async start() {
    let config: RTCConfiguration;
    try { config = await rtcConfiguration(); } catch { if (!this.closed) this.o.on.onFailed(); return; }
    if (this.closed) return;
    const pc = (this.pc = new RTCPeerConnection(config));
    pc.onnegotiationneeded = () => void this.offer();
    pc.onicecandidate = ({ candidate: c }) => {
      if (c) this.post("webrtc:ice-candidate", { ...this.ids(), candidate: { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex, usernameFragment: c.usernameFragment } });
    };
    pc.ontrack = ({ track }) => { this.remote.addTrack(track); this.o.on.onStream(this.remote); };
    pc.onconnectionstatechange = () => this.stateChanged();

    this.channel = pc.createDataChannel("status", { negotiated: true, id: 0 });
    this.channel.onopen = () => this.sendStatus();
    this.channel.onmessage = ({ data }) => {
      try {
        const s = JSON.parse(String(data)) as MediaStatus;
        if (typeof s.audio === "boolean" && typeof s.video === "boolean") this.o.on.onStatus(s);
      } catch { /* not ours */ }
    };
    for (const t of this.o.stream.getTracks()) pc.addTrack(t, this.o.stream);
    this.later(CONNECT_TIMEOUT, () => { if (pc.connectionState !== "connected") this.o.on.onFailed(); });
    this.statsTimer = setInterval(() => void this.measure(), 2000);
    void this.drain();
  }

  /** Signals are handled strictly in order, including any that arrived before the connection existed. */
  receive(s: Signal) {
    if (s.p.matchId !== this.o.matchId || s.p.epoch !== this.o.epoch) return;
    this.inbox.push(s);
    void this.drain();
  }
  private async drain() {
    if (this.busy || !this.pc) return;
    this.busy = true;
    while (this.inbox.length && !this.closed) {
      try { await this.handle(this.inbox.shift()!, this.pc); } catch (e) { if (!this.closed) console.warn("signal ignored", e); }
    }
    this.busy = false;
  }
  private async handle(s: Signal, pc: RTCPeerConnection) {
    if (s.kind === "ice") {
      if (!pc.remoteDescription) this.waitingIce.push(s.p.candidate);
      else await pc.addIceCandidate(s.p.candidate).catch((e) => { if (!this.ignoreOffer) throw e; });
      return;
    }
    const collision = s.kind === "offer" && (this.makingOffer || pc.signalingState !== "stable");
    this.ignoreOffer = !this.o.polite && collision;
    if (this.ignoreOffer) return;
    await pc.setRemoteDescription({ type: s.kind, sdp: s.p.sdp });
    this.greeted = true;
    for (const c of this.waitingIce.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    if (s.kind === "offer") {
      await pc.setLocalDescription();
      this.post("webrtc:answer", { ...this.ids(), sdp: pc.localDescription!.sdp });
    }
  }
  private async offer() {
    // The polite side lets the other make the first offer, which avoids a pointless collision on every call.
    if (!this.pc || this.closed || (this.o.polite && !this.greeted)) return;
    try {
      this.makingOffer = true;
      await this.pc.setLocalDescription();
      if (this.pc.localDescription?.type === "offer") this.post("webrtc:offer", { ...this.ids(), sdp: this.pc.localDescription.sdp });
    } catch (e) { if (!this.closed) console.warn("offer failed", e); } finally { this.makingOffer = false; }
  }

  private stateChanged() {
    const pc = this.pc;
    if (!pc || this.closed) return;
    if (pc.connectionState === "connected") { this.restarts = 0; this.o.on.onConnected(); void this.applyLevel(); }
    if (pc.connectionState === "disconnected") { this.o.on.onInterrupted(); this.later(4000, () => pc.connectionState === "disconnected" && this.restart()); }
    if (pc.connectionState === "failed") { this.o.on.onInterrupted(); this.restart(); }
  }
  private restart() {
    if (this.restarts++ >= MAX_RESTARTS) return this.o.on.onFailed();
    // One side leads. The other steps in only if that didn't work.
    this.later(this.o.polite ? 5000 : 0, () => { if (this.pc && this.pc.connectionState !== "connected") this.pc.restartIce(); });
    this.later(10_000, () => { if (this.pc && this.pc.connectionState !== "connected") this.restart(); });
  }

  /** Steps video quality down quickly when the network struggles and up slowly when it's steady. */
  private async measure() {
    if (this.pc?.connectionState !== "connected") return;
    let rtt = 0, limited = false, lost = 0, received = 0;
    for (const r of (await this.pc.getStats()).values()) {
      if (r.type === "candidate-pair" && r.nominated && r.currentRoundTripTime) rtt = r.currentRoundTripTime;
      if (r.type === "outbound-rtp" && r.kind === "video") limited = r.qualityLimitationReason === "bandwidth";
      if (r.type === "inbound-rtp") { lost += r.packetsLost ?? 0; received += r.packetsReceived ?? 0; }
    }
    const dl = Math.max(0, lost - this.last.lost), dr = Math.max(0, received - this.last.received), loss = dl + dr ? dl / (dl + dr) : 0;
    this.last = { lost, received };
    this.o.on.onStrength(loss > 0.08 || rtt > 0.6 ? "poor" : loss > 0.03 || rtt > 0.3 ? "fair" : "good");
    if (loss > 0.08 || rtt > 0.6 || limited) { this.steady = 0; if (this.level > 0) { this.level--; await this.applyLevel(); } }
    else if (++this.steady >= 5 && this.level < CEILING[this.o.quality]) { this.steady = 0; this.level++; await this.applyLevel(); }
  }
  setQuality(q: Quality) { this.o.quality = q; this.level = Math.min(Math.max(this.level, q === "hd" ? 3 : 0), CEILING[q]); void this.applyLevel(); }
  private async applyLevel() {
    const sender = this.pc?.getSenders().find((s) => s.track?.kind === "video");
    if (!sender?.track) return;
    const { h, kbps } = LADDER[this.level]!, p = sender.getParameters();
    if (!p.encodings?.[0]) return;
    p.encodings[0].maxBitrate = kbps * 1000;
    p.encodings[0].scaleResolutionDownBy = Math.max(1, (sender.track.getSettings().height ?? h) / h);
    await sender.setParameters(p).catch(() => {});
  }

  async replaceTrack(track: MediaStreamTrack) {
    await this.pc?.getSenders().find((s) => s.track?.kind === track.kind)?.replaceTrack(track);
    if (track.kind === "video") await this.applyLevel();
  }
  setStatus(s: MediaStatus) { this.status = s; this.sendStatus(); }
  private sendStatus() {
    if (this.channel?.readyState === "open") this.channel.send(JSON.stringify(this.status));
    else this.post("media:status", { matchId: this.o.matchId, ...this.status });
  }

  private ids = () => ({ matchId: this.o.matchId, epoch: this.o.epoch });
  private post = (event: "webrtc:offer" | "webrtc:answer" | "webrtc:ice-candidate" | "media:status", payload: any) => { if (!this.closed) send(event, payload).catch(() => {}); };
  private later(ms: number, fn: () => void) {
    const t = setTimeout(() => { this.timers.delete(t); if (!this.closed) fn(); }, ms);
    this.timers.add(t);
  }
  get alive() { return !this.closed && this.pc?.connectionState === "connected"; }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.timers.forEach(clearTimeout);
    clearInterval(this.statsTimer);
    this.channel?.close();
    if (this.pc) {
      this.pc.onnegotiationneeded = this.pc.onicecandidate = this.pc.ontrack = this.pc.onconnectionstatechange = null;
      this.pc.close();
    }
    this.remote.getTracks().forEach((t) => { t.stop(); this.remote.removeTrack(t); });
    this.inbox = [];
    this.pc = this.channel = null;
  }
}
