const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { WebSocket, WebSocketServer } = require("ws");

const ROOT = __dirname;
const MAX_PLAYERS_PER_ROOM = 32;
const MAX_MESSAGE_BYTES = 2048;
const COLOR_PATTERN = /^#[\da-f]{6}$/i;
const DEFAULT_HANDS = [
  { x: -1.22, y: 1.45, z: 0 },
  { x: 1.22, y: 1.45, z: 0 }
];

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function createGameServer() {
  const rooms = new Map();
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const files = {
      "/": ["index.html", "text/html; charset=utf-8"],
      "/index.html": ["index.html", "text/html; charset=utf-8"],
      "/assets/fangame-playermodel.glb": ["assets/fangame-playermodel.glb", "model/gltf-binary"]
    };
    const entry = files[pathname];
    if (request.method !== "GET" || !entry) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }

    fs.readFile(path.join(ROOT, entry[0]), (error, contents) => {
      if (error) {
        response.writeHead(500);
        response.end("Unable to read game file");
        return;
      }
      response.writeHead(200, {
        "Content-Type": entry[1],
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff"
      });
      response.end(contents);
    });
  });
  const webSockets = new WebSocketServer({
    server,
    maxPayload: MAX_MESSAGE_BYTES,
    perMessageDeflate: false
  });

  function getRoom(roomKey) {
    if (!rooms.has(roomKey)) rooms.set(roomKey, new Set());
    return rooms.get(roomKey);
  }

  function broadcast(roomKey, message, except) {
    for (const client of rooms.get(roomKey) || []) {
      if (client !== except) send(client, message);
    }
  }

  function leaveRoom(client) {
    if (!client.roomKey) return;
    const roomKey = client.roomKey;
    const room = rooms.get(roomKey);
    room?.delete(client);
    client.roomKey = null;
    if (room?.size === 0) rooms.delete(roomKey);
    else broadcast(roomKey, { type: "playerLeft", id: client.id });
  }

  function joinRoom(client, message) {
    let roomKey;
    let room;
    if (message.roomType === "public") {
      roomKey = "public";
      room = { type: "public", code: "" };
    } else if (message.roomType === "private" &&
               typeof message.code === "string" &&
               /^[a-z0-9]{1,24}$/i.test(message.code)) {
      room = { type: "private", code: message.code.toUpperCase() };
      roomKey = `private:${room.code}`;
    } else {
      send(client, { type: "error", message: "Enter a private code with 1–24 letters or numbers." });
      return;
    }

    const destination = getRoom(roomKey);
    if (destination.size >= MAX_PLAYERS_PER_ROOM && !destination.has(client)) {
      send(client, { type: "error", message: "That server is full. Try another code." });
      return;
    }

    leaveRoom(client);
    const players = getRoom(roomKey);
    client.roomKey = roomKey;
    client.player = {
      id: client.id,
      position: { x: 0, y: 0, z: 2 },
      yaw: 0,
      color: client.color,
      hands: DEFAULT_HANDS,
      glow: false,
      trail: false
    };
    const peers = [...players].map((player) => player.player);
    players.add(client);
    send(client, { type: "roomJoined", id: client.id, room, peers });
    broadcast(roomKey, { type: "playerJoined", player: client.player }, client);
  }

  function updatePlayer(client, message) {
    if (!client.roomKey) return;
    const { position, yaw, color } = message;
    if (!position || typeof color !== "string" ||
        !["x", "y", "z"].every((key) =>
          Number.isFinite(position[key])
        ) || !Number.isFinite(yaw) || !COLOR_PATTERN.test(color)) {
      send(client, { type: "error", message: "Invalid player update." });
      return;
    }

    const privateRoom = client.roomKey.startsWith("private:");
    const hands = Array.isArray(message.hands) && message.hands.length === 2
      ? message.hands.map((hand, index) => {
        if (!hand || !["x", "y", "z"].every((key) => Number.isFinite(hand[key]))) {
          return DEFAULT_HANDS[index];
        }
        return {
          x: clamp(hand.x, -2.5, 2.5),
          y: clamp(hand.y, -1, 3),
          z: clamp(hand.z, -2.5, 2.5)
        };
      })
      : DEFAULT_HANDS;
    client.player = {
      id: client.id,
      position: {
        x: clamp(position.x, -8.65, 8.65),
        y: clamp(position.y, 0, 5),
        z: clamp(position.z, -30.65, 6.65)
      },
      yaw: clamp(yaw, -Math.PI * 2, Math.PI * 2),
      color: color.toLowerCase(),
      hands,
      glow: privateRoom && message.glow === true,
      trail: privateRoom && message.trail === true
    };
    client.color = client.player.color;
    broadcast(client.roomKey, { type: "playerState", player: client.player }, client);
  }

  webSockets.on("connection", (client) => {
    client.id = randomUUID();
    client.roomKey = null;
    client.color = "#c47845";
    client.lastUpdate = 0;
    client.on("message", (raw, isBinary) => {
      if (isBinary) {
        send(client, { type: "error", message: "Only text messages are supported." });
        return;
      }
      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        send(client, { type: "error", message: "Invalid message format." });
        return;
      }
      if (!message || typeof message !== "object" || Array.isArray(message)) {
        send(client, { type: "error", message: "Invalid message format." });
        return;
      }
      if (message.type === "join") {
        joinRoom(client, message);
      } else if (message.type === "state") {
        const now = Date.now();
        if (now - client.lastUpdate < 40) return;
        client.lastUpdate = now;
        updatePlayer(client, message);
      }
    });
    client.on("close", () => leaveRoom(client));
  });

  return { server, webSockets };
}

if (require.main === module) {
  const { server } = createGameServer();
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, "0.0.0.0", () => {
    console.log(`Glimmer Below server listening on port ${port}`);
  });
}

module.exports = { createGameServer };
