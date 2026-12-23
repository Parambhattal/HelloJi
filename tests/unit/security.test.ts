import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ROLE_PERMISSIONS } from "@helloji/shared-config";
import { api, socketSchemas } from "@helloji/validation";
import { loadEnv } from "../../apps/server/src/config/env";
import { ageOn } from "../../apps/server/src/services/age.service";
import { signAccess, verifyAccess } from "../../apps/server/src/services/token.service";
import { cleanCandidate, cleanSdp, turnCredentials } from "../../apps/server/src/services/turn.service";
import { base32, base32Decode, decrypt, encrypt, networkHash, randomCode, totp, verifyTotp } from "../../apps/server/src/utils/crypto";

describe("TURN and ICE privacy", () => {
  it("issues expiring credentials coturn can verify", () => {
    const { iceServers, expiresAt } = turnCredentials(1_000_000_000_000);
    const turn = iceServers.at(-1) as { username: string; credential: string };
    expect(turn.username.split(":")[0]).toBe(String(expiresAt / 1000));
    expect(turn.credential).toBe(createHmac("sha1", "dev-only-turn-not-for-production-use").update(turn.username).digest("base64"));
    expect(JSON.stringify(iceServers)).not.toContain("dev-only-turn");
  });
  it("drops candidates that would reveal an address", () => {
    expect(cleanCandidate("candidate:1 1 udp 2113937151 192.168.1.5 5000 typ host")).toBeNull();
    expect(cleanCandidate("candidate:2 1 udp 1677729535 203.0.113.9 5000 typ srflx raddr 192.168.1.5 rport 5000")).toBeNull();
    expect(cleanCandidate("candidate:3 1 udp 33562367 198.51.100.1 50000 typ relay raddr 203.0.113.9 rport 5000 generation 0")).toBe("candidate:3 1 udp 33562367 198.51.100.1 50000 typ relay raddr 0.0.0.0 rport 0 generation 0");
  });
  it("removes addresses from SDP", () => {
    const out = cleanSdp(["v=0", "c=IN IP4 203.0.113.9", "a=rtcp:9 IN IP4 203.0.113.9", "a=candidate:1 1 udp 1 203.0.113.9 5 typ host", "a=mid:0", ""].join("\r\n"));
    expect(out).not.toContain("203.0.113.9");
    expect(out).toContain("a=mid:0\r\n");
  });
});

describe("tokens and crypto", () => {
  it("signs and checks access tokens", () => {
    const t = signAccess("g_1");
    expect(verifyAccess(t)).toBe("g_1");
    expect(verifyAccess(`${t}x`)).toBeNull();
    expect(verifyAccess("eyJhbGciOiJub25lIn0.eyJzdWIiOiJnXzEifQ.")).toBeNull();
  });
  it("matches the RFC 6238 vectors", () => {
    const secret = Buffer.from("12345678901234567890");
    expect(totp(secret, 59_000)).toBe("287082");
    expect(totp(secret, 1_111_111_109_000)).toBe("081804");
    expect(verifyTotp(secret, totp(secret, 1_000_000), 1_030_000)).not.toBeNull();
    expect(verifyTotp(secret, totp(secret, 1_000_000), 1_200_000)).toBeNull();
    expect(base32Decode(base32(secret)).equals(secret)).toBe(true);
  });
  it("encrypts evidence and detects tampering", () => {
    const e = encrypt("hello");
    expect(Buffer.from(e).toString()).not.toContain("hello");
    expect(decrypt(e)).toBe("hello");
    e[e.length - 1]! ^= 1;
    expect(() => decrypt(e)).toThrow();
  });
  it("groups IPv6 by /64 and normalises mapped IPv4", () => {
    expect(networkHash("2001:db8:1:2::1")).toBe(networkHash("2001:0db8:0001:0002:aaaa::9"));
    expect(networkHash("2001:db8:1:2::1")).not.toBe(networkHash("2001:db8:1:3::1"));
    expect(networkHash("::ffff:10.0.0.1")).toBe(networkHash("10.0.0.1"));
  });
  it("makes unpredictable room codes", () => expect(new Set(Array.from({ length: 2000 }, () => randomCode())).size).toBe(2000));
});

describe("production startup", () => {
  const good = { NODE_ENV: "production", APP_URL: "https://helloji.test", ALLOW_DECLARED_AGE_IN_PRODUCTION: "true", JWT_ACCESS_SECRET: "a".repeat(40), JWT_REFRESH_SECRET: "b".repeat(40), DATA_ENCRYPTION_KEY: "c".repeat(40), TURN_SHARED_SECRET: "d".repeat(40) };
  it("starts with proper settings", () => expect(loadEnv(good).NODE_ENV).toBe("production"));
  it.each([
    [{ JWT_ACCESS_SECRET: "" }, /JWT_ACCESS_SECRET is not set/], [{ TURN_SHARED_SECRET: "short" }, /too weak/], [{ JWT_REFRESH_SECRET: "a".repeat(40) }, /must be different/],
    [{ APP_URL: "http://helloji.test" }, /https/], [{ ALLOW_DECLARED_AGE_IN_PRODUCTION: "false" }, /self-declaration/], [{ AGE_ASSURANCE_MODE: "attestation" }, /attestation mode needs/],
  ])("refuses %j", (bad, message) => expect(() => loadEnv({ ...good, ...bad })).toThrow(message));
});

describe("validation and permissions", () => {
  const matchId = "0b7e3c5e-3f0b-4d0b-9d0e-0a1b2c3d4e5f";
  it("counts age by birthday", () => {
    const today = new Date("2026-06-15T00:00:00Z");
    expect(ageOn("2008-06-15", today)).toBe(18);
    expect(ageOn("2008-06-16", today)).toBe(17);
  });
  it("rejects unknown fields, so nobody can name a recipient", () => {
    expect(socketSchemas["chat:send"].safeParse({ matchId, clientId: matchId, text: "hi", to: "someone" }).success).toBe(false);
    expect(socketSchemas["queue:join"].safeParse({ mode: "video", preferences: {} }).success).toBe(false);
    expect(socketSchemas["chat:send"].safeParse({ matchId, clientId: matchId, text: "   " }).success).toBe(false);
  });
  it("needs the guidelines accepted", () => expect(api.verifyAge.safeParse({ method: "declared", birthDate: "1990-01-01", acceptGuidelines: false }).success).toBe(false));
  it("keeps permanent bans and team management away from moderators", () => {
    expect(ROLE_PERMISSIONS.MODERATOR).not.toContain("bans:permanent");
    expect(ROLE_PERMISSIONS.ADMIN).not.toContain("admins:manage");
    expect(ROLE_PERMISSIONS.ANALYST).toEqual(["analytics:read"]);
  });
});
