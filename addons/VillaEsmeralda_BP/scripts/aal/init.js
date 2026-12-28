/**
 * aal/init.js — Unified initializer for Advance Admin Log inside VillaEsmeralda_BP.
 * Keeps recovery_compass working as a quick shortcut AND exposes openAALMenu(player, onBack)
 * so the Clock Admin Hub can launch AAL directly.
 */

import { world, system } from "@minecraft/server";
import { TRIGGER_ITEM, INVENTORY_SCAN_TICKS }     from "./config.js";
import { hasAccess, maybeSetPrimary }              from "./access.js";
import { onPlayerJoin, onPlayerLeave,
         onPlayerDie, tickUpdatePlayer }           from "./playerTracker.js";
import { checkBlockPlace, scanInventoryForDanger } from "./dangerTracker.js";
import { onBlockBreak }                            from "./xrayTracker.js";
import { checkProtectedBlockBreak }                from "./blockTracker.js";
import { onBlockInteract }                         from "./containerTracker.js";
import { enforceBannedItems }                      from "./bannedEnforcer.js";
import { showMainMenu }                            from "./menus/mainMenu.js";

var pendingJoins = new Set();
var initialized = false;

function _valid(player) {
  try {
    return typeof player.isValid === "function" ? player.isValid() : !!player;
  } catch (_) { return false; }
}

export function openAALMenu(player, onBack = null) {
  try {
    maybeSetPrimary(player);
    if (!hasAccess(player)) {
      player.sendMessage("§c[AAL] No tienes permiso para abrir la auditoria de seguridad.");
      return;
    }
    showMainMenu(player, onBack);
  } catch (_) {}
}

export function initAAL() {
  if (initialized) return;
  initialized = true;

  try {
    world.afterEvents.playerJoin.subscribe(function(ev) {
      try { pendingJoins.add(ev.playerName); } catch (_) {}
    });
  } catch (_) {}

  try {
    world.afterEvents.playerLeave.subscribe(function(ev) {
      try { onPlayerLeave(ev.player); } catch (_) {}
    });
  } catch (_) {}

  try {
    world.afterEvents.entityDie.subscribe(function(ev) {
      try {
        if (ev.deadEntity && ev.deadEntity.typeId === "minecraft:player") {
          onPlayerDie(ev.deadEntity);
        }
      } catch (_) {}
    });
  } catch (_) {}

  try {
    world.afterEvents.playerPlaceBlock.subscribe(function(ev) {
      try { checkBlockPlace(ev.player, ev.block.typeId); } catch (_) {}
    });
  } catch (_) {}

  try {
    world.afterEvents.playerBreakBlock.subscribe(function(ev) {
      try {
        var typeId = ev.brokenBlockPermutation.type.id;
        onBlockBreak(ev.player, typeId, ev.block.location);
        checkProtectedBlockBreak(ev.player, typeId, ev.block.location, ev.block.dimension);
      } catch (_) {}
    });
  } catch (_) {}

  try {
    world.afterEvents.playerInteractWithBlock.subscribe(function(ev) {
      try { onBlockInteract(ev.player, ev.block); } catch (_) {}
    });
  } catch (_) {}

  // Quick shortcut: Recovery Compass still opens AAL directly
  try {
    world.afterEvents.itemUse.subscribe(function(ev) {
      try {
        if (!ev.itemStack || ev.itemStack.typeId !== TRIGGER_ITEM) return;
        openAALMenu(ev.source, null);
      } catch (_) {}
    });
  } catch (_) {}

  // Optimized single AAL loop (runs every 20 ticks = 1s instead of every tick!)
  var lastScanTick = 0;
  system.runInterval(function() {
    var tick = system.currentTick;
    var players = world.getPlayers();

    for (var i = 0; i < players.length; i++) {
      var pl = players[i];
      if (!_valid(pl)) continue;
      if (pendingJoins.has(pl.name)) {
        try { onPlayerJoin(pl); } catch (_) {}
        pendingJoins.delete(pl.name);
      }
      try { tickUpdatePlayer(pl); } catch (_) {}
    }

    if (tick - lastScanTick >= INVENTORY_SCAN_TICKS) {
      lastScanTick = tick;
      for (var k = 0; k < players.length; k++) {
        var p2 = players[k];
        if (!_valid(p2)) continue;
        try { scanInventoryForDanger(p2); } catch (_) {}
        try { enforceBannedItems(p2); } catch (_) {}
      }
    }
  }, 20);
}
