# Security, privacy and safety model

## Trust boundaries

| Actor | Trusted for | Never trusted for |
|---|---|---|
| Browser | its own preferences | match state, partner identity, moderation outcome, age result |
| Stranger | nothing | learning any id, IP address, email or account name |
| Moderator | their role's actions | watching or joining live conversations (no such feature exists) |

## Controls

| Area | How it works |
|---|---|
| Access tokens | 15-minute JWT in an HttpOnly, SameSite=Lax cookie (Secure in production) |
| Refresh tokens | random 256-bit, stored as SHA-256, rotated on use; reuse revokes the whole family |
| Passwords | Argon2id |
| CSRF | SameSite cookies, required `X-HelloJi-Client` header, and an Origin allow-list |
| WebSocket | origin check, cookie auth, Zod validation, per-event rate limits; the target is always derived from the active match |
| XSS | React escaping, no HTML rendering of messages, strict CSP |
| IP privacy | relay-only ICE; server drops host and reflexive candidates and blanks `raddr` |
| TURN | 1-hour HMAC credentials with a random label, issued only to age-checked sessions that aren't banned |
| Bots | self-hosted proof-of-work challenge, single use, plus rate limits |
| Admin | separate opaque session, mandatory TOTP, four roles, audit log on every change and evidence view |
| Startup | production refuses to boot with missing, short or example secrets |

## Data retention

| Data | Kept |
|---|---|
| Audio and video | never received or stored |
| Text messages | last 20 per conversation in Redis, deleted 10 minutes after it ends |
| Report evidence (text chats only) | AES-256-GCM encrypted, 30 days |
| Match metadata (mode, times, end reason) | 30 days |
| Guest sessions | 24 hours after last use, unless a ban or an open report refers to them |
| IP address | never stored; a keyed hash is kept on guest sessions and bans |

## Moderation

Text is scored on the server by a rule engine (threats, hate, sexual solicitation, minors, scams, links, spam). Images
are scored **in the viewer's browser** by an NSFW model, which blurs the video and signals the server. Both make
mistakes, and a modified client can skip the image check. Neither can issue a permanent ban. Reports from several
different people cause a temporary restriction and a human review.

## Age assurance

Two methods, chosen with `AGE_ASSURANCE_MODE`:

- `attestation`: an outside provider signs a token saying only "over 18". HelloJi verifies the signature, audience and a
  one-time nonce, and stores only the result.
- `declared`: a neutral date-of-birth question with a lockout after an under-18 answer. The date is not stored. **This is
  self-declaration, not verification.** Production refuses to start in this mode unless `ALLOW_DECLARED_AGE_IN_PRODUCTION=true`.

## Known limits

- Anonymous to strangers is not anonymous to the operator: servers process network and session metadata.
- Someone can still record their own screen. The product says so.
- Reports of suspected minors or illegal content need a staffed process and legal reporting routes (for example
  NCMEC in the US). Software alone does not meet that duty.
