// server/relay.js
// A small relay for playing across PCs on the same home network.
//
// Run it on ONE PC with:
//   cd server && npm install && npm start
//
// It also serves the whole project folder (so that same PC can be used to
// load the game in a browser too), and prints the LAN address other PCs
// should use.
//
// It does not simulate the game world itself — each PC's own browser still
// runs its own copy of the world (NPCs, shops, day/night, etc.). This relay
// only passes along: who's connected, where everyone's avatar is standing,
// what they're wearing, and chat messages.

const os = require("os");
const path = require("path");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");

const PORT = process.env.PORT || 3000;

const app = express();

// Home page: visiting the server's root address (e.g. http://192.168.1.42:3000/)
// opens the hub launcher (index.html at the project root).
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "index.html"));
});

app.use(express.static(path.join(__dirname, "..")));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

// socket.id -> { socketId, worldId, playerId, name, x, y, z, yaw, worn, anim }
const players = new Map();

function roomFor(worldId) {
  return "world:" + worldId;
}

io.on("connection", (socket) => {
  socket.on("join", (msg) => {
    const worldId = String((msg && msg.worldId) || "default").slice(0, 40);
    const playerId = String((msg && msg.playerId) || socket.id).slice(0, 60);
    const name = String((msg && msg.name) || "Visitor").slice(0, 24);

    socket.data.worldId = worldId;
    socket.data.playerId = playerId;
    socket.join(roomFor(worldId));
    socket.join("global");

    const record = { socketId: socket.id, worldId, playerId, name, x: 0, y: 0, z: 0, yaw: 0, worn: {}, anim: null };
    players.set(socket.id, record);

    // Tell the newcomer who's already here, and tell the room someone arrived.
    const others = [...players.values()].filter((p) => p.worldId === worldId && p.socketId !== socket.id);
    socket.emit("roster", others);
    socket.to(roomFor(worldId)).emit("playerJoined", record);
    console.log("[relay] " + name + " joined world \"" + worldId + "\" (" + players.size + " online)");
  });

  socket.on("transform", (t) => {
    const p = players.get(socket.id);
    if (!p || !t) return;
    p.x = Number(t.x) || 0;
    p.y = Number(t.y) || 0;
    p.z = Number(t.z) || 0;
    p.yaw = Number(t.yaw) || 0;
    p.anim = t.anim || null;
    socket.to(roomFor(p.worldId)).emit("playerTransform", { playerId: p.playerId, x: p.x, y: p.y, z: p.z, yaw: p.yaw, anim: p.anim });
  });

  socket.on("profile", (prof) => {
    const p = players.get(socket.id);
    if (!p) return;
    p.name = String((prof && prof.name) || p.name).slice(0, 24);
    p.worn = (prof && prof.worn && typeof prof.worn === "object") ? prof.worn : {};
    socket.to(roomFor(p.worldId)).emit("playerProfile", { playerId: p.playerId, name: p.name, worn: p.worn });
  });

  socket.on("chat", (msg) => {
    const p = players.get(socket.id);
    if (!p) return;
    const text = String((msg && msg.text) || "").slice(0, 160);
    if (!text) return;
    const scope = msg && msg.scope === "public" ? "public" : "private";
    const payload = { playerId: p.playerId, name: p.name, text, scope, worldId: p.worldId };
    if (scope === "public") io.to("global").emit("chat", payload);
    else io.to(roomFor(p.worldId)).emit("chat", payload);
  });

  socket.on("disconnect", () => {
    const p = players.get(socket.id);
    players.delete(socket.id);
    if (p) {
      io.to(roomFor(p.worldId)).emit("playerLeft", { playerId: p.playerId });
      console.log("[relay] " + p.name + " left (" + players.size + " online)");
    }
  });
});

function lanAddresses() {
  const nets = os.networkInterfaces();
  const out = [];
  for (const name in nets) {
    for (const net of nets[name]) {
      if (net.family === "IPv4" && !net.internal) out.push(net.address);
    }
  }
  return out;
}

server.listen(PORT, () => {
  console.log("Relay server running on port " + PORT);
  const addrs = lanAddresses();
  if (addrs.length) {
    console.log("On the OTHER PC, set window.RELAY_URL in index.html to one of:");
    addrs.forEach((a) => console.log("  http://" + a + ":" + PORT));
  } else {
    console.log("Could not detect a LAN address — check `ipconfig`/`ifconfig` for this PC's address.");
  }
});
