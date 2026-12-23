import type { ClientToServerEvents, ServerToClientEvents, SocketError } from "@helloji/shared-types";
import { io, type Socket } from "socket.io-client";
import { API_ORIGIN, refresh } from "./api";

export const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(API_ORIGIN || undefined, {
  autoConnect: false, transports: ["websocket"], withCredentials: true, reconnectionDelay: 500, reconnectionDelayMax: 4000,
});

export class SocketFailure extends Error {
  code: string;
  constructor(e: SocketError) { super(e.message); this.code = e.code; }
}
type Payload<E extends keyof ClientToServerEvents> = Parameters<ClientToServerEvents[E]>[0];

export function send<E extends keyof ClientToServerEvents>(event: E, payload: Payload<E>): Promise<any> {
  if (!socket.connected) return Promise.reject(new SocketFailure({ code: "OFFLINE", message: "Reconnecting. Try again in a second." }));
  return new Promise((resolve, reject) => {
    (socket as any).timeout(10_000).emit(event, payload, (timeout: Error | null, r: { ok: true; data: unknown } | { ok: false; error: SocketError }) => {
      if (timeout) reject(new SocketFailure({ code: "TIMEOUT", message: "HelloJi took too long to answer. Try again." }));
      else if (r.ok) resolve(r.data);
      else reject(new SocketFailure(r.error));
    });
  });
}

/** Set when the server closes the connection for good: a ban, or another tab taking over. */
let final = false;
export const markFinal = () => { final = true; };
export const connectSocket = () => { final = false; if (!socket.connected) socket.connect(); };

socket.on("connect_error", async (err) => {
  // The short-lived access cookie ran out. Get a new one, then try again.
  if (err.message === "UNAUTHENTICATED" && (await refresh().catch(() => null))) socket.connect();
});
socket.on("disconnect", (reason) => {
  if (reason === "io server disconnect" && !final) setTimeout(() => socket.connect(), 800);
});

let beat: ReturnType<typeof setInterval> | undefined;
export function startHeartbeat(ms: number) {
  clearInterval(beat);
  beat = setInterval(() => { if (socket.connected) socket.emit("presence:heartbeat", {}); }, ms);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && socket.connected) socket.emit("presence:heartbeat", {}); });
