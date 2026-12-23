import type { ClientToServerEvents, ServerToClientEvents } from "@helloji/shared-types";
import type { Server } from "socket.io";

export interface SocketData {
  actorId: string;
}
export type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

let io: IO | null = null;
export const setIO = (server: IO | null) => { io = server; };
export const room = (actorId: string) => `actor:${actorId}`;

/** Clients never name a recipient: callers always derive it from server-side match state. */
export function emitTo<E extends keyof ServerToClientEvents>(actorId: string, event: E, ...args: Parameters<ServerToClientEvents[E]>) {
  io?.to(room(actorId)).emit(event, ...args);
}
export const broadcastCount = (online: number) => io?.emit("presence:count", { online });
export const kick = (actorId: string) => io?.in(room(actorId)).disconnectSockets(true);
