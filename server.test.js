const assert = require("node:assert/strict");
const { once } = require("node:events");
const { after, before, test } = require("node:test");
const { WebSocket } = require("ws");
const { createGameServer } = require("./server");

let server;
let webSockets;
let address;
const clients = [];

before(async () => {
  ({ server, webSockets } = createGameServer());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  address = `ws://127.0.0.1:${server.address().port}`;
});

after(async () => {
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) client.close();
  }
  await Promise.all(clients.map((client) =>
    client.readyState === WebSocket.CLOSED
      ? Promise.resolve()
      : once(client, "close")
  ));
  await new Promise((resolve) => webSockets.close(resolve));
  await new Promise((resolve) => server.close(resolve));
});

function connect() {
  const client = new WebSocket(address);
  clients.push(client);
  return once(client, "open").then(() => client);
}

function nextMessage(client, type) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      client.off("message", onMessage);
      reject(new Error(`Timed out waiting for ${type}`));
    }, 2000);
    function onMessage(raw) {
      const message = JSON.parse(raw.toString());
      if (message.type !== type) return;
      clearTimeout(timeout);
      client.off("message", onMessage);
      resolve(message);
    }
    client.on("message", onMessage);
  });
}

function join(client, roomType, code) {
  const response = nextMessage(client, "roomJoined");
  client.send(JSON.stringify({ type: "join", roomType, code }));
  return response;
}

test("public clients share a room while private codes isolate and reunite players", async () => {
  const publicOne = await connect();
  const publicOneJoined = await join(publicOne, "public");
  assert.equal(publicOneJoined.room.type, "public");
  assert.deepEqual(publicOneJoined.peers, []);

  const publicPeerArrived = nextMessage(publicOne, "playerJoined");
  const publicTwo = await connect();
  const publicTwoJoined = await join(publicTwo, "public");
  assert.equal(publicTwoJoined.peers.length, 1);
  assert.equal((await publicPeerArrived).player.id, publicTwoJoined.id);
  const publicState = nextMessage(publicTwo, "playerState");
  publicOne.send(JSON.stringify({
    type: "state",
    position: { x: 0, y: 0, z: 2 },
    yaw: 0,
    color: "#c47845",
    glow: true,
    trail: true
  }));
  const publicPlayer = (await publicState).player;
  assert.equal(publicPlayer.glow, false);
  assert.equal(publicPlayer.trail, false);

  const privateOne = await connect();
  const privateOneJoined = await join(privateOne, "private", "A7b2");
  assert.equal(privateOneJoined.room.code, "A7B2");
  assert.deepEqual(privateOneJoined.peers, []);

  const otherPrivate = await connect();
  const otherPrivateJoined = await join(otherPrivate, "private", "Different9");
  assert.deepEqual(otherPrivateJoined.peers, []);

  const privatePeerArrived = nextMessage(privateOne, "playerJoined");
  const privateTwo = await connect();
  const privateTwoJoined = await join(privateTwo, "private", "a7B2");
  assert.equal(privateTwoJoined.peers.length, 1);
  assert.equal((await privatePeerArrived).player.id, privateTwoJoined.id);
});

test("the server serves the game with its rigged, attributed monkey avatar", async () => {
  const origin = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(origin);
  const model = await fetch(`${origin}/assets/fangame-playermodel.glb`);
  const missing = await fetch(`${origin}/server.js`);

  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /text\/html/);
  const html = await page.text();
  assert.match(html, /GillaOS/);
  assert.match(html, /gltf-model/);
  assert.match(html, /groundednewb/);
  assert.equal(model.status, 200);
  assert.match(model.headers.get("content-type"), /model\/gltf-binary/);
  const modelBytes = new Uint8Array(await model.arrayBuffer());
  assert.deepEqual([...modelBytes.slice(0, 4)], [0x67, 0x6c, 0x54, 0x46]);
  const jsonLength = new DataView(modelBytes.buffer).getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(modelBytes.slice(20, 20 + jsonLength)));
  const boneNames = new Set(gltf.skins.flatMap((skin) =>
    skin.joints.map((joint) => gltf.nodes[joint].name)
  ));
  assert.ok(boneNames.has("L_UpArm"));
  assert.ok(boneNames.has("R_UpArm"));
  assert.ok(gltf.images.every((image) => Number.isInteger(image.bufferView)));
  assert.equal(missing.status, 404);
});

test("room state shares sanitized positions and colour only with room members", async () => {
  const first = await connect();
  await join(first, "private", "color4");
  const second = await connect();
  await join(second, "private", "COLOR4");
  const isolated = await connect();
  await join(isolated, "private", "elsewhere");

  const update = nextMessage(second, "playerState");
  first.send(JSON.stringify({
    type: "state",
    position: { x: 100, y: -3, z: -100 },
    yaw: 0,
    color: "#abcdef",
    hands: [
      { x: -9, y: 1, z: .2 },
      { x: .6, y: .7, z: -.1 }
    ],
    glow: true,
    trail: true
  }));
  const state = (await update).player;
  assert.deepEqual(state.position, { x: 8.65, y: 0, z: -30.65 });
  assert.deepEqual(state.hands, [
    { x: -2.5, y: 1, z: .2 },
    { x: .6, y: .7, z: -.1 }
  ]);
  assert.equal(state.color, "#abcdef");
  assert.equal(state.glow, true);
  assert.equal(state.trail, true);
});
