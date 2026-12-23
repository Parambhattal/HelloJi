import type { Server as HttpServer } from "node:http";
import { createAdapter } from "@socket.io/redis-adapter";
import { parseCookie } from "cookie";
import type { Redis } from "ioredis";
import { Server } from "socket.io";
import { env } from "../config/env";
import { room, setIO, type IO } from "../services/realtime";
import { ACCESS_COOKIE, verifyAccess } from "../services/token.service";
import { registrar } from "./handler";
import { matchmaking } from "./matchmaking";
import { messaging } from "./messaging";
import { presence } from "./presence";
import { rooms } from "./rooms";
import { safety } from "./safety";
import { signaling } from "./signaling";

export function createSockets(http: HttpServer, pub: Redis, sub: Redis): IO {
  const io: IO = new Server(http, {
    adapter: createAdapter(pub, sub),
    transports: ["websocket"],
    maxHttpBufferSize: 100_000,
    pingInterval: 10_000, pingTimeout: 8000,
    // CORS doesn't apply to WebSockets, so the origin is checked here. This also stops cross-site socket hijacking.
    allowRequest: (req, cb) => cb(null, !!req.headers.origin && (env.CORS_ORIGIN.includes(req.headers.origin) || req.headers.origin === new URL(env.APP_URL).origin)),
  });
  io.use((socket, next) => {
    const actorId = verifyAccess(parseCookie(socket.handshake.headers.cookie ?? "")[ACCESS_COOKIE]);
    if (!actorId) return next(new Error("UNAUTHENTICATED"));
    socket.data.actorId = actorId;
    next();
  });
  io.on("connection", (socket) => {
    void socket.join(room(socket.data.actorId));
    const on = registrar(socket);
    presence(socket, on);
    matchmaking(on);
    signaling(on);
    messaging(on);
    safety(on);
    rooms(on);
  });
  setIO(io);
  return io;
}
