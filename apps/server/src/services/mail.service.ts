import nodemailer from "nodemailer";
import { env, isProd } from "../config/env";
import { logger } from "../config/logger";
import { randomToken, sha256 } from "../utils/crypto";
import { db } from "./db";

const transport = env.SMTP_HOST
  ? nodemailer.createTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_PORT === 465, auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined })
  : null;
export interface Mail { to: string; subject: string; text: string }

export async function deliver(mail: Mail) {
  if (transport) await transport.sendMail({ from: env.MAIL_FROM, ...mail });
  else if (isProd) logger.error({ subject: mail.subject }, "SMTP is not configured; email not sent");
  else logger.info({ subject: mail.subject, text: mail.text }, "email (SMTP not configured, printed for development)");
}

let enqueue: (m: Mail) => Promise<unknown> = deliver;
export const setMailQueue = (fn: typeof enqueue) => { enqueue = fn; };

const PURPOSES = {
  verify: { path: "verify-email", hours: 48, subject: "Confirm your HelloJi email", line: "Confirm your email address:" },
  reset: { path: "reset-password", hours: 1, subject: "Reset your HelloJi password", line: "Choose a new password. The link works for one hour:" },
} as const;

export async function sendToken(user: { id: string; email: string }, purpose: keyof typeof PURPOSES) {
  const p = PURPOSES[purpose], token = randomToken();
  await db.emailToken.deleteMany({ where: { userId: user.id, purpose } });
  await db.emailToken.create({ data: { userId: user.id, purpose, tokenHash: sha256(token), expiresAt: new Date(Date.now() + p.hours * 3600_000) } });
  await enqueue({ to: user.email, subject: p.subject, text: `${p.line}\n\n${env.APP_URL}/${p.path}?token=${token}\n\nIf you didn't ask for this, ignore this email.\n\nHelloJi` });
}
/** Single use: the update only succeeds for the first caller. */
export async function consumeToken(token: string, purpose: keyof typeof PURPOSES): Promise<string | null> {
  const row = await db.emailToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.purpose !== purpose || row.expiresAt < new Date()) return null;
  const used = await db.emailToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  return used.count ? row.userId : null;
}
