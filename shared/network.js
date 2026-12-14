// shared/network.js
// A thin wrapper around Socket.IO for talking to the local relay server
// (see server/relay.js). Entirely optional: if window.RELAY_URL isn't set,
// or the relay can't be reached, every world just plays single-player as
// before — nothing here is allowed to block or crash the game.
(function (global) {
  "use strict";

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("could not load " + src));
      document.head.appendChild(s);
    });
  }

  const Network = {
    connected: false,
    socket: null,
    worldId: null,
    // playerId -> { playerId, name, x, y, z, yaw, worn, anim }
    remotePlayers: {},

    // Set these from the world's own code before or after calling connect().
    onPlayerJoined: null, // (player) => void
    onPlayerUpdated: null, // (player) => void
    onPlayerLeft: null, // (playerId) => void
    onChat: null, // ({ playerId, name, text, scope, worldId }) => void

    // Returns true once actually connected, false if playing offline.
    async connect(worldId, profile) {
      Network.worldId = worldId;
      const relayUrl = global.RELAY_URL;
      if (!relayUrl) {
        console.log("[network] no RELAY_URL set — playing offline");
        return false;
      }
      if (!global.io) {
        try {
          await loadScript(relayUrl.replace(/\/+$/, "") + "/socket.io/socket.io.js");
        } catch (e) {
          console.log("[network] could not reach the relay server at " + relayUrl + " — playing offline");
          return false;
        }
      }
      try {
        const socket = global.io(relayUrl, { transports: ["websocket", "polling"], timeout: 4000 });
        Network.socket = socket;
        return await new Promise((resolve) => {
          const timer = setTimeout(() => resolve(false), 4500);
          socket.on("connect", () => {
            clearTimeout(timer);
            Network.connected = true;
            socket.emit("join", { worldId, playerId: profile.playerId, name: profile.name });
            socket.emit("profile", { name: profile.name, worn: profile.worn });
            resolve(true);
          });
          socket.on("connect_error", () => {
            clearTimeout(timer);
            resolve(false);
          });
          socket.on("roster", (others) => {
            (others || []).forEach((p) => {
              Network.remotePlayers[p.playerId] = p;
              if (Network.onPlayerJoined) Network.onPlayerJoined(p);
            });
          });
          socket.on("playerJoined", (p) => {
            Network.remotePlayers[p.playerId] = p;
            if (Network.onPlayerJoined) Network.onPlayerJoined(p);
          });
          socket.on("playerTransform", (t) => {
            const p = Network.remotePlayers[t.playerId];
            if (p) Object.assign(p, t);
            if (Network.onPlayerUpdated) Network.onPlayerUpdated(t);
          });
          socket.on("playerProfile", (prof) => {
            const p = Network.remotePlayers[prof.playerId];
            if (p) Object.assign(p, prof);
            if (Network.onPlayerUpdated) Network.onPlayerUpdated(prof);
          });
          socket.on("playerLeft", (msg) => {
            delete Network.remotePlayers[msg.playerId];
            if (Network.onPlayerLeft) Network.onPlayerLeft(msg.playerId);
          });
          socket.on("chat", (msg) => {
            if (Network.onChat) Network.onChat(msg);
          });
          socket.on("disconnect", () => {
            Network.connected = false;
          });
        });
      } catch (e) {
        console.log("[network] connection failed — playing offline", e);
        return false;
      }
    },

    sendTransform(x, y, z, yaw, anim) {
      if (Network.connected && Network.socket) Network.socket.emit("transform", { x, y, z, yaw, anim });
    },
    sendProfile(name, worn) {
      if (Network.connected && Network.socket) Network.socket.emit("profile", { name, worn });
    },
    sendChat(text, scope) {
      if (Network.connected && Network.socket) {
        Network.socket.emit("chat", { text, scope: scope === "public" ? "public" : "private" });
      }
    }
  };

  global.SharedNetwork = Network;
})(window);
