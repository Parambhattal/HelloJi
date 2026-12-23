import type { SocketError } from "@helloji/shared-types";
import { socketSchemas } from "@helloji/validation";
import type { Socket } from "socket.io";
import type { z } from "zod";
import { logger } from "../config/logger";
import { AppError, unavailable } from "../utils/errors";
import { rateLimit, redisReady } from "../services/redis.service";
import type { SocketData } from "../services/realtime";
import { isCurrentSocket } from "../services/presence.service";

type Schemas = typeof socketSchemas;
export type EventName = keyof Schemas;
export type AppSocket = Socket<any, any, any, SocketData>;
export type Registrar = <E extends EventName>(event: E, limit: [max: number, perMs: number], fn: (payload: z.output<Schemas[E]>, actorId: string) => Promise<unknown>) => void;

export function toSocketError(err: unknown, event?: string): SocketError {
  if (err instanceof AppError) return { code: err.code, message: err.message, event, retryAfterMs: err.retryAfterMs };
  const e = redisReady() ? new AppError("INTERNAL", "Something went wrong on our side. Try again.") : unavailable();
  if (e.code === "INTERNAL") logger.error({ err, event }, "socket handler failed");
  return { code: e.code, message: e.message, event };
}

/** Every event goes through here: rate limit, schema, then "is this still the actor's current socket?". */
export function registrar(socket: AppSocket): Registrar {
  const { actorId } = socket.data;
  return (event, [max, per], fn) => {
    socket.on(event as string, async (payload: unknown, ack?: unknown) => {
      const reply = typeof ack === "function" ? (ack as (r: unknown) => void) : null;
      try {
        await rateLimit(actorId, event, max, per);
        const parsed = socketSchemas[event].safeParse(payload);
        if (!parsed.success) throw new AppError("INVALID_PAYLOAD", "That request wasn't valid.");
        if (event !== "session:init" && event !== "presence:heartbeat" && !(await isCurrentSocket(actorId, socket.id))) throw new AppError("SESSION_NOT_READY", "Reconnecting. Try again in a second.", 409);
        const data = await fn(parsed.data as z.output<Schemas[typeof event]>, actorId);
        reply?.({ ok: true, data });
      } catch (err) {
        const error = toSocketError(err, event);
        if (reply) reply({ ok: false, error });
        else socket.emit("error", error);
      }
    });
  };
}
