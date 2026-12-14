// shared/inventory.js
// The player's persistent identity: coins, wardrobe (closet/worn) and squishie
// collection. This is the data that should follow a visiting player from one
// world to the next, so it lives under its own storage key, separate from any
// single world's save file.
//
// A world's own code still owns the *catalogue* of items it sells (CATALOG,
// SQUISHIES, FURN, ...) and the meshes/UI used to put things on or display
// them — only the player's *ownership data* (what they have, what they're
// wearing, how many Girlblox they've got) is shared here.
(function (global) {
  "use strict";

  const PROFILE_KEY = "sharedPlayerProfile_v1";
  const ID_KEY = "sharedPlayerId_v1";

  function ensurePlayerId() {
    try {
      let id = localStorage.getItem(ID_KEY);
      if (!id) {
        id = "p-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        localStorage.setItem(ID_KEY, id);
      }
      return id;
    } catch (e) {
      // localStorage blocked: still give every player of this tab a stable id
      return "p-" + Math.random().toString(36).slice(2, 10);
    }
  }

  const Profile = {
    playerId: ensurePlayerId(),
    name: "Margot",
    coins: 2000,
    closet: {},
    worn: {},
    squishieBag: {},
    visitedWorlds: {},

    // Reads the shared profile from storage (if any) and merges it into the
    // live objects above *in place*, so anything already holding a reference
    // to Profile.closet/.worn/.squishieBag keeps seeing updates.
    load() {
      try {
        const raw = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
        if (raw && typeof raw === "object") {
          if (typeof raw.coins === "number" && isFinite(raw.coins)) Profile.coins = raw.coins;
          if (typeof raw.name === "string" && raw.name) Profile.name = raw.name.slice(0, 24);
          if (raw.closet && typeof raw.closet === "object") Object.assign(Profile.closet, raw.closet);
          if (raw.worn && typeof raw.worn === "object") Object.assign(Profile.worn, raw.worn);
          if (raw.squishieBag && typeof raw.squishieBag === "object") Object.assign(Profile.squishieBag, raw.squishieBag);
          if (raw.visitedWorlds && typeof raw.visitedWorlds === "object") Object.assign(Profile.visitedWorlds, raw.visitedWorlds);
        }
      } catch (e) {}
      return Profile;
    },

    save() {
      try {
        localStorage.setItem(
          PROFILE_KEY,
          JSON.stringify({
            coins: Profile.coins,
            name: Profile.name,
            closet: Profile.closet,
            worn: Profile.worn,
            squishieBag: Profile.squishieBag,
            visitedWorlds: Profile.visitedWorlds
          })
        );
      } catch (e) {}
    },

    markVisited(worldId) {
      Profile.visitedWorlds[worldId] = Date.now();
      Profile.save();
    },

    // A small snapshot safe to send to other players over the network —
    // never the whole bag contents, just what other people should see.
    serialize() {
      return {
        playerId: Profile.playerId,
        name: Profile.name,
        worn: Profile.worn
      };
    }
  };

  global.SharedInventory = Profile;
})(window);
