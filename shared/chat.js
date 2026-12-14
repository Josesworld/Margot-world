// shared/chat.js
// Adds a Private / Public toggle on top of a world's existing chat box.
//   Private — exactly what the game already does: talk to whoever's nearby.
//   Public  — broadcast to every player connected to the relay, in any world.
// The actual talking-to-NPCs logic (speech bubbles, personas, voices) stays
// in the world's own code; this module only decides where a typed line goes
// and shows incoming network messages in the world's own chat log.
(function (global) {
  "use strict";

  const Chat = {
    mode: "private", // "private" | "public"
    localSend: function () {}, // (text) => talk to whoever's nearby, as before
    displayIncoming: function () {}, // (who, text) => show a line in the chat log
    toggleEl: null,

    init(options) {
      options = options || {};
      Chat.localSend = options.localSend || Chat.localSend;
      Chat.displayIncoming = options.displayIncoming || Chat.displayIncoming;
      Chat.mountToggle(options.anchorEl);
      if (global.SharedNetwork) {
        global.SharedNetwork.onChat = (msg) => {
          if (!msg || !msg.text) return;
          const from = msg.scope === "public" ? msg.name + " (public)" : msg.name;
          Chat.displayIncoming(from, msg.text);
        };
      }
    },

    mountToggle(anchorEl) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "chatScopeToggle";
      btn.className = (anchorEl && anchorEl.className) || "btn";
      btn.title = "Private: chat to people near you. Public: broadcast to everyone online, in any world.";
      Chat.paintToggle(btn);
      btn.addEventListener("click", () => {
        Chat.mode = Chat.mode === "private" ? "public" : "private";
        Chat.paintToggle(btn);
      });
      Chat.toggleEl = btn;
      if (anchorEl && anchorEl.parentNode) anchorEl.parentNode.insertBefore(btn, anchorEl.nextSibling);
      else document.body.appendChild(btn);
    },

    paintToggle(btn) {
      const online = !global.SharedNetwork || global.SharedNetwork.connected;
      btn.textContent = Chat.mode === "public" ? "🌍 Public" : "💬 Private";
      btn.disabled = Chat.mode === "public" && !online;
      btn.title =
        Chat.mode === "public"
          ? online
            ? "Broadcasting to everyone online. Click for Private."
            : "Not connected to a relay server — click for Private."
          : "Chatting to people near you. Click for Public.";
    },

    // Call this wherever the player submits a line of chat.
    send(text) {
      text = String(text || "").trim();
      if (!text) return;
      if (Chat.mode === "public" && global.SharedNetwork && global.SharedNetwork.connected) {
        global.SharedNetwork.sendChat(text, "public");
        Chat.displayIncoming("You (public)", text);
      } else {
        Chat.localSend(text);
      }
    }
  };

  global.SharedChat = Chat;
})(window);
