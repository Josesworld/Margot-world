// shared/player-movement.js
// Turns keyboard/gamepad input into a camera-relative move vector and speed.
// Gravity, ground height and collision stay in each world's own code (they
// depend on that world's geometry), but "which way and how fast is the
// player trying to go" is the same question in every world, so it lives here.
(function (global) {
  "use strict";

  function readKeyboardAxes(keys) {
    keys = keys || {};
    let forward = 0;
    let right = 0;
    if (keys["KeyW"] || keys["ArrowUp"]) forward += 1;
    if (keys["KeyS"] || keys["ArrowDown"]) forward -= 1;
    if (keys["KeyD"]) right += 1;
    if (keys["KeyA"]) right -= 1;
    return { forward, right };
  }

  // input: { keys, padMoveX, padMoveY }
  // camYaw: the camera's current yaw, in radians
  // speedOptions: { base, boosted, scooter, useBoost, useScooter }
  // locked: true when the player can't move right now (driving/sitting/etc.)
  // Returns a world-space step already scaled by speed, ready to add to dt.
  function step(input, camYaw, speedOptions, locked) {
    const kb = readKeyboardAxes(input && input.keys);
    let moveForward = kb.forward - (input.padMoveY || 0);
    let moveRight = kb.right + (input.padMoveX || 0);

    const moveSpeed = speedOptions.useScooter
      ? speedOptions.scooter
      : speedOptions.useBoost
      ? speedOptions.boosted
      : speedOptions.base;

    if (locked) {
      return { dx: 0, dz: 0, isMoving: false, moveAmount: 0, targetYaw: null, moveSpeed };
    }

    const fx = -Math.sin(camYaw);
    const fz = -Math.cos(camYaw);
    const rx = Math.cos(camYaw);
    const rz = -Math.sin(camYaw);
    let dx = fx * moveForward + rx * moveRight;
    let dz = fz * moveForward + rz * moveRight;
    const len = Math.hypot(dx, dz);

    if (len <= 0.001) {
      return { dx: 0, dz: 0, isMoving: false, moveAmount: 0, targetYaw: null, moveSpeed };
    }

    const moveAmount = Math.min(1, len);
    dx /= len;
    dz /= len;
    return {
      dx: dx * moveSpeed * moveAmount,
      dz: dz * moveSpeed * moveAmount,
      isMoving: true,
      moveAmount,
      targetYaw: Math.atan2(dx, dz),
      moveSpeed
    };
  }

  // Smoothly rotates currentYaw toward targetYaw at the given turn rate.
  function turnToward(currentYaw, targetYaw, dt, rate) {
    let diff = targetYaw - currentYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return currentYaw + diff * Math.min(1, dt * (rate || 14));
  }

  global.SharedMovement = { step, turnToward, readKeyboardAxes };
})(window);
