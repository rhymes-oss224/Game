# Glimmer Below

## Run locally

Install Node.js, then run:

```sh
npm install
npm start
```

Open `http://localhost:3000`. The game and multiplayer server are served from
the same process. Other players can join the public room or enter the same
letters-and-numbers code in the computer to meet in a private room. Codes are
case-insensitive and can be up to 24 characters. Private rooms are not listed;
anyone who knows the code can join.

The game uses an original, procedural 3D monkey avatar. Use the computer's RGB
values or enter a six-digit hex colour (for example, `#C47845`) to recolour its
fur. Your colour is saved in this browser and shown to other players in your
room. Tracked hand/controller poses are shared so other players can see your
arms move. In a private room, press **M** or use the
**Private Mods** button to adjust movement speed, jump height, gravity, glow,
trail, and colour. Mod settings are disabled in the public room; glow and trail
are visible to your private-room friends.

On a VR headset, enter VR mode and place a tracked hand or controller against
the floor or a wall, then push it away to move the player in the opposite
direction. The local monkey body stays under the headset view; its head is
hidden in first person so it cannot block your vision. Keyboard players can
use WASD or the arrow keys.

## Deploy

Deploy this Node.js app on a host that supports persistent WebSocket connections
and serves the app over HTTPS. The app listens on the port provided by the
`PORT` environment variable (or port 3000 locally). If the game page is hosted
separately, add `?server=wss://your-game-host.example` to its URL to point the
client at the multiplayer server.

Rooms live in server memory and disappear when the server restarts. Each room
supports up to 32 players. Private room codes are shared access codes, not
accounts or encrypted secrets; use a code only with people you intend to join.

Run the test suite with `npm test`.
