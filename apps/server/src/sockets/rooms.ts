import { decideRoom, enterRoom, leaveRoom } from "../services/room.service";
import type { Registrar } from "./handler";
import { mayChat } from "./matchmaking";

export function rooms(on: Registrar) {
  on("room:enter", [20, 60_000], async (p, id) => {
    await mayChat(id);
    await enterRoom(id, p.code);
  });
  on("room:leave", [30, 60_000], (p, id) => leaveRoom(id, p.code));
  on("room:decide", [30, 60_000], (p, id) => decideRoom(id, p.code, p.approve));
}
