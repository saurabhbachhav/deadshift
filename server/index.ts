import { randomInt, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import next from "next";
import { WebSocket, WebSocketServer } from "ws";
import { ClientMsg, MAX_PLAYERS, ServerMsg } from "../shared/game";
import { lanAddress } from "./lan";
import { Room } from "./room";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT ?? 3000);
const rooms = new Map<string, Room>();
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ";

function newCode(): string {
  let code: string;
  do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  while (rooms.has(code));
  return code;
}

/** Returns null for anything malformed, so bad input never reaches the game. */
function parse(raw: string): ClientMsg | null {
  let m: any;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  const num = Number.isFinite;
  switch (m?.t) {
    case "join":
      return typeof m.name === "string" && (m.code === null || typeof m.code === "string") ? m : null;
    case "reload":
      return m;
    case "start":
      return m?.t === "start" ? m : null;
    case "opts":
      return m?.t === "opts" ? m : null;
    case "move":
      return num(m.f) && num(m.x) && num(m.z) && num(m.yaw) ? m : null;
    case "shoot":
      return num(m.yaw) && num(m.pitch) && Array.isArray(m.hits) && m.hits.every((h: any) => num(h?.id)) ? m : null;
    case "use":
      return typeof m.on === "boolean" ? m : null;
    default:
      return null;
  }
}

async function main() {
  const app = next({ dev, port });
  await app.prepare();
  const handle = app.getRequestHandler();
  const upgradeNext = app.getUpgradeHandler();
  const server = createServer((req, res) => void handle(req, res));
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });

  server.on("upgrade", (req, socket, head) => {
    if (req.url === "/ws") wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws));
    else void upgradeNext(req, socket, head);
  });

  wss.on("connection", (ws: WebSocket) => {
    const id = randomUUID().slice(0, 8);
    let room: Room | null = null;
    const send = (m: ServerMsg) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    };
    // Drops players whose laptop slept or left the Wi-Fi, so they don't linger as standing targets.
    let alive = true;
    ws.on("pong", () => (alive = true));
    const heartbeat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 8000);
    ws.on("error", (e) => console.error("socket error", e));
    ws.on("message", (data) => {
      const m = parse(data.toString());
      if (!m) return;
      if (m.t !== "join") {
        room?.handle(id, m);
        return;
      }
      if (room) return;
      const name = m.name.trim().slice(0, 14);
      if (!name) return send({ t: "error", message: "Please enter your name." });
      let target: Room | undefined;
      if (m.code === null) {
        target = new Room(newCode());
        rooms.set(target.code, target);
      } else {
        target = rooms.get(m.code.trim().toUpperCase());
        if (!target) return send({ t: "error", message: "Room not found. Check the code and try again." });
        if (target.players.size >= MAX_PLAYERS) return send({ t: "error", message: "This room is full." });
      }
      room = target;
      room.join(id, name, send);
    });
    ws.on("close", () => {
      clearInterval(heartbeat);
      if (!room) return;
      room.leave(id);
      if (!room.players.size) rooms.delete(room.code);
    });
  });

  let last = Date.now();
  setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (const room of rooms.values()) {
      room.tick(dt);
      room.sendSnapshot();
    }
  }, 50);

  server.listen(port, () => {
    const lan = lanAddress();
    console.log(`Deadshift is open on http://localhost:${port}`);
    if (lan) console.log(`Colleagues on the same Wi-Fi: http://${lan}:${port}`);
  });
}

void main();
