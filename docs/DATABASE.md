# Database

PostgreSQL through Prisma. The source of truth is `apps/server/prisma/schema.prisma`.

| Table | Purpose |
|---|---|
| users, user_preferences, user_interests, interests | accounts and matching preferences |
| guest_sessions | anonymous identities |
| refresh_tokens, email_tokens | hashed tokens |
| consent_records | which policy version and age method was accepted, and when |
| matches, match_participants | minimal metadata; no content |
| reports, moderation_actions, bans, appeals | safety cases |
| blocks | who should not be matched again |
| friend_requests, friendships | mutual-consent connections |
| private_rooms | codes, expiry, hashed password |
| admin_users, audit_logs, platform_settings | administration |

A person is identified by an **actor id**: `u_<uuid>` or `g_<uuid>`. Bans can also target `n_<network hash>`. Reports,
blocks and bans refer to actors as text rather than by foreign key, so they outlive an expired guest session.

There is no table for recordings or messages.

## Redis keys

| Key | Type | Lifetime |
|---|---|---|
| `presence:online` | zset actor → last heartbeat | swept after 45 s |
| `session:{id}` | hash: state, socket, preferences | 1 h, refreshed |
| `queue:{mode}` | zset actor → joined at | removed on match, leave or disconnect |
| `match:{id}` | hash: participants, state, epoch | 3 h; 10 min after end |
| `user:active-match:{id}` | string | same as the match |
| `matches:active`, `matches:deadlines`, `disconnects` | zset | swept |
| `blocks:{id}`, `recent-matches:{id}` | set, zset | 24 h, 1 h |
| `match-log:{id}` | list, last 20 messages | 10 min after end |
| `typing:{matchId}:{id}`, `rate-limit:{id}:{action}` | string | seconds |
