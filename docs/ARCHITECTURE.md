# Architecture

```
 Browser A ───────── HTTPS / WSS ─────────┐                  ┌───────── HTTPS / WSS ───────── Browser B
    │                                     ▼                  ▼                                    │
    │                              ┌─────────────────────────────┐                                │
    │                              │ Nginx: static files + proxy │                                │
    │                              └──────────────┬──────────────┘                                │
    │                              ┌──────────────▼──────────────┐                                │
    │                              │ Node: Express + Socket.IO   │  × N, Redis adapter            │
    │                              └───────┬──────────────┬──────┘                                │
    │                              ┌───────▼─────┐ ┌──────▼──────┐                                │
    │                              │ PostgreSQL  │ │ Redis + Lua │                                │
    │                              └─────────────┘ └─────────────┘                                │
    └──────── DTLS-SRTP ────────▶ Coturn (relays encrypted packets) ◀──────── DTLS-SRTP ──────────┘
```

**Signalling layer:** Node and Socket.IO handle sessions, matchmaking, negotiation, text, presence and disconnects.
**Media layer:** WebRTC between browsers, relayed by Coturn. The backend never sees audio or video.

## Match state machine

Held in Redis and changed only by the scripts in `apps/server/src/services/lua.ts`.

```
IDLE → QUEUED → RESERVED → CONNECTING → CONNECTED → (match ended) → IDLE or QUEUED
          └────────────── queue:leave ──────────────▶ IDLE
```

`MATCHED` and `DISCONNECTING` from the original brief are instants inside one atomic script (reserve and end), so they
are never stored. No client or server can observe a half-matched or half-ended pair.

- **Join**: the person is added to the queue *before* candidates are read, so of two simultaneous joiners at least one sees the other.
- **Pick**: Node scores the longest-waiting candidates with the pure function `scorePair`.
- **Reserve**: Lua rechecks that both are queued, online, free and not blocked, then moves both or neither. Losing a race just means trying the next candidate.
- **Accept**: both clients must acknowledge within `MATCH_RESERVATION_TIMEOUT_MS`. Otherwise the match is cancelled and whoever accepted goes back in the queue.
- **End**: the first call wins and later calls are no-ops, so two people pressing Next together is safe.

## Reconnection

A dropped socket gets `RECONNECT_GRACE_MS`. If the page still holds a live peer connection, the call continues
untouched. If the page was refreshed, the server raises the match **epoch** and both sides build a fresh peer
connection. Signalling from an older epoch is discarded.

## Scaling

API processes hold no conversation state. Run more of them behind Nginx: the Socket.IO Redis adapter carries events
between them. The client uses WebSocket only, so sticky sessions are not needed. Periodic sweeps take a short Redis
lock, so exactly one process does each sweep. Scripts touch several keys, so Redis must be a single primary (with
replicas), not Redis Cluster; sharding by region is the next step.
