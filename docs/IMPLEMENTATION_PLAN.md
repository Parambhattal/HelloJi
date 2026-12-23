# Implementation plan

HelloJi is an adults-only, web-first platform for one-to-one conversations with strangers over video, voice or text.

| Phase | Scope | Exit check |
|---|---|---|
| 1 Foundation | npm-workspace monorepo, Express, Prisma, Redis, Docker | server boots, `/readyz` is green, migrations apply |
| 2 Auth and text | guest sessions, accounts, Socket.IO, atomic matchmaking, messages | integration tests on real Postgres and Redis |
| 3 Video and voice | WebRTC, signalling, Coturn, media controls | two browsers connect relay-only through Coturn |
| 4 Matching quality | interests, language, country, strict filters, gradual relaxation | scoring unit tests, contention tests |
| 5 Safety | age assurance, reports, blocks, bans, appeals, moderation, admin | integration tests and admin walkthrough |
| 6 Production readiness | hardening, metrics, graceful shutdown, deploy docs, load test | see `docs/TESTING.md` |
| 7 Selected extras | private rooms, friends, icebreakers, background blur, low-data mode | covered by the tests above |

## Outside this scope

Live translation, captions, group calls (SFU), subscriptions and payments, push notifications, games, virtual
background images and native apps. None has a button, flag or stub in the product.

## Key decisions

1. **One origin by default.** Nginx serves the web app at `/`, the admin app at `/admin`, and proxies `/api` and
   `/socket.io`. Cookies stay first-party. Split subdomains also work through `CORS_ORIGIN` and `COOKIE_DOMAIN`.
2. **Every match is one state machine.** Random matches and private rooms share it, so blocking, reporting, bans and
   cleanup apply to both.
3. **Lua owns every state change** that touches two people. Node only proposes a pair; Redis decides.
4. **The server moderates text.** Messages go through Socket.IO rather than the data channel, so checks can't be skipped
   by editing the client.
5. **Relay-only media by default**, and the server strips non-relay candidates as a second layer.
