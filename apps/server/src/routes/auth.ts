import { api } from "@helloji/validation";
import { randomInt } from "node:crypto";
import { Router } from "express";
import { env } from "../config/env";
import { body, csrf, h, limit, network, ok, optionalSession } from "../middleware";
import { checkPassword, createGuest, createUser, hashPassword } from "../services/account.service";
import { createChallenge, verifyChallenge } from "../services/challenge.service";
import { db } from "../services/db";
import { consumeToken, sendToken } from "../services/mail.service";
import { kick } from "../services/realtime";
import { loadActor, sessionView } from "../services/session.service";
import { clearCookies, cookieBase, issueTokens, REFRESH_COOKIE, revokeByToken, rotateTokens } from "../services/token.service";
import { hmac, randomToken, safeEqual, sha256 } from "../utils/crypto";
import { AppError } from "../utils/errors";

export const auth = Router();
const MIN = 60_000;
const viewOf = async (actorId: string) => sessionView((await loadActor(actorId))!);

auth.get("/challenge", limit("challenge", 60, 10 * MIN), h(async (_req, res) => ok(res, "Challenge created", createChallenge())));

auth.post("/guest", csrf, limit("guest", 20, 10 * MIN), h(async (req, res) => {
  const p = body(req, api.guest);
  await verifyChallenge(p.challenge, p.solution);
  const id = await createGuest(network(req), p.displayName);
  await issueTokens(res, id);
  ok(res, "Session created", await viewOf(id), 201);
}));

auth.post("/register", csrf, limit("register", 10, 60 * MIN), optionalSession, h(async (req, res) => {
  const p = body(req, api.register);
  await verifyChallenge(p.challenge, p.solution);
  const user = await createUser({ email: p.email, username: p.username, passwordHash: await hashPassword(p.password) }, req.actor);
  await sendToken(user, "verify");
  await revokeByToken(req.cookies[REFRESH_COOKIE]);
  await issueTokens(res, `u_${user.id}`);
  ok(res, "Account created. Check your email to confirm it.", await viewOf(`u_${user.id}`), 201);
}));

auth.post("/login", csrf, limit("login", 10, 15 * MIN), h(async (req, res) => {
  const p = body(req, api.login);
  const user = await db.user.findUnique({ where: { email: p.email } });
  if (!(await checkPassword(user?.passwordHash, p.password)) || !user) throw new AppError("INVALID_CREDENTIALS", "That email and password don't match.", 401);
  await revokeByToken(req.cookies[REFRESH_COOKIE]);
  await issueTokens(res, `u_${user.id}`);
  ok(res, "Signed in", await viewOf(`u_${user.id}`));
}));

auth.post("/logout", csrf, optionalSession, h(async (req, res) => {
  await revokeByToken(req.cookies[REFRESH_COOKIE]);
  if (req.actor) kick(req.actor.id);
  clearCookies(res);
  ok(res, "Signed out");
}));
auth.post("/refresh", csrf, limit("refresh", 120, 10 * MIN), h(async (req, res) => ok(res, "Session refreshed", await viewOf(await rotateTokens(res, req.cookies[REFRESH_COOKIE])))));

auth.post("/verify-email", csrf, limit("verify", 20, 60 * MIN), h(async (req, res) => {
  const userId = await consumeToken(body(req, api.verifyEmail).token, "verify");
  if (!userId) throw new AppError("TOKEN_INVALID", "This link has expired or was already used. Ask for a new one from your profile.", 400);
  await db.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
  ok(res, "Email confirmed");
}));
auth.post("/resend-verification", csrf, limit("resend", 5, 60 * MIN), optionalSession, h(async (req, res) => {
  const user = req.actor?.kind === "user" ? await db.user.findUnique({ where: { id: req.actor.rawId } }) : null;
  if (!user) throw new AppError("ACCOUNT_REQUIRED", "Sign in to do that.", 401);
  if (!user.emailVerifiedAt) await sendToken(user, "verify");
  ok(res, "Confirmation email sent");
}));
auth.post("/forgot-password", csrf, limit("forgot", 5, 60 * MIN), h(async (req, res) => {
  const user = await db.user.findUnique({ where: { email: body(req, api.forgotPassword).email } });
  if (user) await sendToken(user, "reset");
  ok(res, "If that email has an account, a reset link is on its way.");
}));
auth.post("/reset-password", csrf, limit("reset", 10, 60 * MIN), h(async (req, res) => {
  const p = body(req, api.resetPassword);
  const userId = await consumeToken(p.token, "reset");
  if (!userId) throw new AppError("TOKEN_INVALID", "This link has expired or was already used. Ask for a new one.", 400);
  // Receiving the email proves they own the address. Sign out everywhere in case someone else had the old password.
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(p.password), emailVerifiedAt: new Date() } }),
    db.refreshToken.updateMany({ where: { userId }, data: { revokedAt: new Date() } }),
  ]);
  kick(`u_${userId}`);
  ok(res, "Password changed. Sign in with the new one.");
}));

/* Google sign-in (optional): authorization code flow with PKCE. Only available when credentials are configured. */
const redirectUri = () => `${env.APP_URL}/api/v1/auth/google/callback`;
const oauthCookie = () => ({ ...cookieBase(), path: "/api/v1/auth/google", maxAge: 10 * MIN });
const googleOn = () => { if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw new AppError("NOT_AVAILABLE", "Google sign-in isn't set up.", 404); };

auth.get("/google/start", limit("google", 20, 10 * MIN), h(async (_req, res) => {
  googleOn();
  const state = randomToken(18), verifier = randomToken(32);
  res.cookie("hj_oauth", `${state}.${verifier}.${hmac(env.JWT_ACCESS_SECRET, `${state}.${verifier}`)}`, oauthCookie());
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(), response_type: "code", scope: "openid email", state,
    code_challenge: Buffer.from(sha256(verifier), "hex").toString("base64url"), code_challenge_method: "S256", prompt: "select_account",
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
}));
auth.get("/google/callback", limit("google", 20, 10 * MIN), optionalSession, h(async (req, res) => {
  googleOn();
  const [state = "", verifier = "", sig = ""] = String(req.cookies.hj_oauth ?? "").split(".");
  res.clearCookie("hj_oauth", oauthCookie());
  const fail = () => res.redirect(`${env.APP_URL}/login?error=google`);
  if (!state || state !== req.query.state || !safeEqual(sig, hmac(env.JWT_ACCESS_SECRET, `${state}.${verifier}`)) || typeof req.query.code !== "string") return fail();
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ code: req.query.code, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri(), grant_type: "authorization_code", code_verifier: verifier }),
  });
  if (!r.ok) return fail();
  // The token came straight from Google over TLS, so its signature needn't be rechecked (OpenID Connect Core 3.1.3.7).
  const { id_token } = (await r.json()) as { id_token: string };
  const c = JSON.parse(Buffer.from(id_token.split(".")[1]!, "base64url").toString()) as { aud: string; iss: string; exp: number; sub: string; email: string; email_verified: boolean };
  if (c.aud !== env.GOOGLE_CLIENT_ID || !/^(https:\/\/)?accounts\.google\.com$/.test(c.iss) || c.exp * 1000 < Date.now() || !c.email_verified) return fail();
  const email = c.email.toLowerCase();
  let user = await db.user.findFirst({ where: { OR: [{ googleId: c.sub }, { email }] } });
  if (user && !user.googleId) {
    // An unconfirmed account at this address may have been planted by someone else, so its password is dropped.
    user = await db.user.update({ where: { id: user.id }, data: { googleId: c.sub, ...(user.emailVerifiedAt ? {} : { passwordHash: null, emailVerifiedAt: new Date() }) } });
  }
  user ??= await createUser({ email, googleId: c.sub, verified: true, username: `hello_${randomInt(1e8, 1e9)}` }, req.actor);
  await revokeByToken(req.cookies[REFRESH_COOKIE]);
  await issueTokens(res, `u_${user.id}`);
  res.redirect(`${env.APP_URL}/profile`);
}));
