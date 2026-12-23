import { createHmac, randomBytes } from "node:crypto";
import { env } from "../config/env";

/** Coturn's REST scheme: a username that expires, signed with the shared secret. The label is random so relay logs can't be tied to a session. */
export function turnCredentials(now = Date.now()) {
  const expiresAt = Math.floor(now / 1000) + env.TURN_CREDENTIAL_TTL_SECONDS;
  const username = `${expiresAt}:${randomBytes(9).toString("base64url")}`;
  const credential = createHmac("sha1", env.TURN_SHARED_SECRET).update(username).digest("base64");
  return {
    expiresAt: expiresAt * 1000,
    iceServers: [...(env.STUN_URLS.length && env.ICE_TRANSPORT_POLICY === "all" ? [{ urls: env.STUN_URLS }] : []), ...(env.TURN_URLS.length ? [{ urls: env.TURN_URLS, username, credential }] : [])],
  };
}

/** In relay mode only relay candidates pass, and the address behind the relay is blanked. Returns null to drop the candidate. */
export function cleanCandidate(line: string): string | null {
  if (env.ICE_TRANSPORT_POLICY !== "relay" || line === "") return line;
  if (!/ typ relay( |$)/.test(line)) return null;
  return line.replace(/ raddr \S+/, " raddr 0.0.0.0").replace(/ rport \d+/, " rport 0");
}
export function cleanSdp(sdp: string): string {
  if (env.ICE_TRANSPORT_POLICY !== "relay") return sdp;
  return sdp.split(/\r?\n/).flatMap((l) => {
    if (l.startsWith("a=candidate:")) { const c = cleanCandidate(l); return c ? [c] : []; }
    return [l.replace(/^(c=IN IP4) \S+/, "$1 0.0.0.0").replace(/^(c=IN IP6) \S+/, "$1 ::").replace(/^(a=rtcp:\d+ IN IP4) \S+/, "$1 0.0.0.0")];
  }).join("\r\n");
}
