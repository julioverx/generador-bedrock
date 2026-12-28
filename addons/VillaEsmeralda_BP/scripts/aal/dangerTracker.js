/**
 * dangerTracker.js - Dangerous activity detection.
 *
 * Detected events:
 *   - TNT placed / TNT Minecart placed (playerPlaceBlock) -> Discord Staff (5m cooldown)
 *   - TNT / TNT Minecart / Bundle in inventory (scan)     -> internal AAL log only (30m cooldown)
 */

import { world } from "@minecraft/server";
import { pushDangerLog } from "./storage.js";
import { DANGER_ITEMS } from "./config.js";
import { getDateTime, isBundle } from "./utils.js";
import { sendDiscordEvent } from "../discordBridge.js";

const DISCORD_DANGER_PROP = "aal_discord_danger_enabled";

// Deduplicate: "playerId:activity" -> last log timestamp (ms)
var _cooldowns = new Map();

export function isDangerDiscordEnabled() {
  try {
    return world.getDynamicProperty(DISCORD_DANGER_PROP) !== false;
  } catch (_) {
    return true;
  }
}

export function setDangerDiscordEnabled(enabled) {
  try {
    world.setDynamicProperty(DISCORD_DANGER_PROP, Boolean(enabled));
  } catch (_) {}
}

export function isPlayerTntAuthorized(player) {
  try {
    if (!player) return false;
    return player.hasTag("tnt_autorizado") || player.hasTag("aal_ignorar_peligro");
  } catch (_) {
    return false;
  }
}

function stripColors(text) {
  return String(text || "").replace(/§./g, "");
}

export function logDangerActivity(player, activity, threat, coords, sendToDiscord = false, cooldownMs = 300000) {
  if (isPlayerTntAuthorized(player)) return;

  var key  = player.id + ":" + activity;
  var now  = Date.now();
  var last = _cooldowns.get(key) || 0;
  if (now - last < cooldownMs) return;
  _cooldowns.set(key, now);

  var dt = getDateTime();
  var loc = coords || null;
  try {
    if (!loc) loc = { x: player.location.x, y: player.location.y, z: player.location.z };
  } catch (_) {}

  pushDangerLog({
    player:   player.name,
    activity: activity,
    threat:   threat,
    coords:   loc,
    date:     dt.date,
    time:     dt.time,
  });

  if (sendToDiscord && isDangerDiscordEnabled()) {
    var cx = loc ? Math.floor(loc.x) : 0;
    var cy = loc ? Math.floor(loc.y) : 0;
    var cz = loc ? Math.floor(loc.z) : 0;
    sendDiscordEvent(
      "staff",
      "Actividad Peligrosa (AAL)",
      "Jugador: **" + player.name + "**\nEvento: " + stripColors(activity) + "\nRiesgo: " + stripColors(threat) + "\nCoords: `X:" + cx + " Y:" + cy + " Z:" + cz + "`",
      15105570
    );
  }
}

// Called from the playerPlaceBlock event (real placement -> notify Discord with 5-min cooldown).
export function checkBlockPlace(player, blockTypeId) {
  if (blockTypeId === "minecraft:tnt") {
    logDangerActivity(player, "Placed TNT", "§cHigh", null, true, 300000);
  }
  if (blockTypeId === "minecraft:tnt_minecart") {
    logDangerActivity(player, "Placed TNT Minecart", "§cHigh", null, true, 300000);
  }
}

// Called every INVENTORY_SCAN_TICKS from the tick loop (inventory only -> NO Discord spam, 30-min cooldown).
export function scanInventoryForDanger(player) {
  if (isPlayerTntAuthorized(player)) return;
  try {
    var inv = player.getComponent("minecraft:inventory");
    if (!inv || !inv.container) return;
    var container = inv.container;
    for (var i = 0; i < container.size; i++) {
      try {
        var item = container.getItem(i);
        if (!item) continue;
        var tid = item.typeId;
        for (var j = 0; j < DANGER_ITEMS.length; j++) {
          var def = DANGER_ITEMS[j];
          var matches = def.fragment === "bundle"
            ? isBundle(tid)
            : tid === def.fragment || tid.indexOf(def.fragment) !== -1;
          if (matches) {
            logDangerActivity(player, "Has §e" + def.label + "§r in inventory", def.threat, null, false, 1800000);
          }
        }
      } catch (_) {}
    }
  } catch (_) {}
}
