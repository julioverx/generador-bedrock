import { world, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - PASAPORTE DEL EXPLORADOR (16 SELLOS)
// Uses stable dimension, altitude, distance and nearby-block checks.
// Rewards every stamp + milestones at 6, 12 and 16/16 [Explorador Real].
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const PASSPORT_KEY = "villa_passport_stamps";
const HOME_X = 1550;
const HOME_Z = -965;

export const PASSPORT_STAMPS = [
  { id: "overworld", name: "Tierra Natal", hint: "Visita el Overworld" },
  { id: "nether", name: "Portal del Infierno", hint: "Entra al Nether" },
  { id: "the_end", name: "Mas Alla del Vacio", hint: "Entra al End" },
  { id: "high_peak", name: "Cumbres del Cielo", hint: "Sube a Y >= 170" },
  { id: "deep_abyss", name: "Abismo Profundo", hint: "Baja a Y <= -45" },
  { id: "far_1500", name: "Viajero de la Frontera", hint: "1,500+ bloques de la Villa" },
  { id: "far_3500", name: "Horizonte Lejano", hint: "3,500+ bloques de la Villa" },
  { id: "desert", name: "Dunas del Desierto", hint: "Cactus o arena roja" },
  { id: "snow", name: "Tierras Heladas", hint: "Nieve o hielo compacto" },
  { id: "jungle", name: "Corazon de la Jungla", hint: "Bambu, cacao o jungla" },
  { id: "mangrove", name: "Manglar y Pantano", hint: "Lodo, manglar o nenufares" },
  { id: "cherry", name: "Bosque de Cerezos", hint: "Tronco u hojas de cerezo" },
  { id: "ocean", name: "Arrecife y Oceano", hint: "Coral, kelp o prismarina" },
  { id: "lush", name: "Cuevas Frondosas", hint: "Musgo/azalea bajo tierra (Y <= 48)" },
  { id: "deep_dark", name: "Ciudad Antigua", hint: "Sculk en profundidad (Y <= 0)" },
  { id: "end_city", name: "Ciudad del End", hint: "Purpur o vara del End" }
];

let passportCtx = null;

function getPlayerStamps(player) {
  try {
    const raw = player.getDynamicProperty(PASSPORT_KEY);
    if (!raw || typeof raw !== "string") return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

export function getPassportCount(player) {
  return getPlayerStamps(player).length;
}

function savePlayerStamps(player, list) {
  try {
    player.setDynamicProperty(PASSPORT_KEY, JSON.stringify(list));
  } catch (e) {}
}

export function removePlayerStamp(playerName, stampId) {
  try {
    const targetName = String(playerName || "").trim().toLowerCase();
    const targetId = String(stampId || "").trim().toLowerCase();
    const player = world.getAllPlayers().find((p) => p && p.isValid() && p.name.toLowerCase() === targetName);
    if (!player) {
      console.warn(`[PASAPORTE] Jugador '${playerName}' no esta conectado.`);
      return false;
    }
    const stamps = getPlayerStamps(player);
    const next = stamps.filter((id) => id !== targetId);
    if (next.length === stamps.length) {
      console.warn(`[PASAPORTE] ${player.name} no tenia el sello '${targetId}'.`);
      return false;
    }
    savePlayerStamps(player, next);
    player.sendMessage(`§e[PASAPORTE] Se retiro el sello '${targetId}' para que lo desbloquees legalmente. (${next.length}/${PASSPORT_STAMPS.length})`);
    console.warn(`[PASAPORTE] Sello '${targetId}' retirado de ${player.name} (${next.length}/${PASSPORT_STAMPS.length}).`);
    return true;
  } catch (e) {
    return false;
  }
}

function makeBar(current, target, width = 12) {
  const ratio = Math.max(0, Math.min(1, current / (target || 1)));
  const filled = Math.round(ratio * width);
  return `§b[${"|".repeat(filled)}§8${"-".repeat(width - filled)}§b]§r`;
}

function awardStamp(player, stamp, stamps) {
  stamps.push(stamp.id);
  savePlayerStamps(player, stamps);

  try {
    player.runCommandAsync("give @s emerald 2").catch(() => {});
    player.runCommandAsync("xp 5L @s").catch(() => {});
    player.playSound("random.levelup", { volume: 0.85, pitch: 1.4 });
    player.dimension.spawnParticle("minecraft:totem_particle", {
      x: player.location.x,
      y: player.location.y + 1.6,
      z: player.location.z
    });
  } catch (e) {}

  player.sendMessage(`§b[PASAPORTE] §fSello desbloqueado: §e${stamp.name} §7(${stamps.length}/${PASSPORT_STAMPS.length}) §a+2 Em / +5L XP`);

  const count = stamps.length;
  if (count >= 6 && !player.getDynamicProperty("villa_passport_m6")) {
    player.setDynamicProperty("villa_passport_m6", true);
    player.runCommandAsync("give @s emerald 16").catch(() => {});
    player.runCommandAsync("xp 15L @s").catch(() => {});
    player.sendMessage("§a[PASAPORTE - META 6/16] §fRecibiste §e16 Esmeraldas + 15L XP§f!");
  }
  if (count >= 12 && !player.getDynamicProperty("villa_passport_m12")) {
    player.setDynamicProperty("villa_passport_m12", true);
    player.runCommandAsync("give @s emerald 32").catch(() => {});
    player.runCommandAsync("xp 30L @s").catch(() => {});
    player.runCommandAsync("give @s compass 1").catch(() => {});
    player.sendMessage("§a[PASAPORTE - META 12/16] §fRecibiste §e32 Esmeraldas + 30L XP + 1 Brujula§f!");
  }
  if (count >= PASSPORT_STAMPS.length && !player.getDynamicProperty("villa_passport_m16")) {
    player.setDynamicProperty("villa_passport_m16", true);
    player.addTag("tag_explorador_real");
    if (passportCtx && typeof passportCtx.recordServerFirst === "function") {
      passportCtx.recordServerFirst("first_passport", player.name);
    }
    player.runCommandAsync("give @s emerald_block 64").catch(() => {});
    player.runCommandAsync("xp 100L @s").catch(() => {});
    world.sendMessage(
      `\n§6§l===========================================§r\n` +
      `§b§l[EXPLORADOR REAL - 16/16 SELLOS!]§r\n` +
      `§f${player.name} §7ha completado todo el Pasaporte de Villa Esmeralda!\n` +
      `§aRecompensa: 64 Bloques de Esmeralda + 100L XP + Titulo [Explorador Real]!\n` +
      `§6===========================================§r\n`
    );
    for (const p of world.getAllPlayers()) {
      try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.05 }); } catch (e) {}
    }
    if (passportCtx && typeof passportCtx.sendDiscordEvent === "function") {
      passportCtx.sendDiscordEvent(
        "avisos",
        "Pasaporte Completado: Explorador Real!",
        `**${player.name}** consiguio los **16/16 sellos** del Pasaporte del Explorador y desbloqueo el titulo **[Explorador Real]**!`,
        3447003
      );
    }
  }
}

function getNearbyBlockIds(dim, loc) {
  const bx = Math.floor(loc.x);
  const by = Math.floor(loc.y);
  const bz = Math.floor(loc.z);
  const offsets = [
    [0, -1, 0],
    [0, 0, 0],
    [0, 1, 0],
    [2, -1, 0],
    [-2, -1, 0],
    [0, -1, 2],
    [0, -1, -2],
    [2, 0, 0],
    [-2, 0, 0],
    [0, 0, 2]
  ];
  const ids = [];
  for (const [ox, oy, oz] of offsets) {
    try {
      const b = dim.getBlock({ x: bx + ox, y: by + oy, z: bz + oz });
      if (b && b.typeId && b.typeId !== "minecraft:air") {
        ids.push(b.typeId);
      }
    } catch (e) {}
  }
  return ids;
}

function hasAny(ids, list) {
  return ids.some((id) => list.some((match) => id === match));
}

function countMatching(ids, list) {
  let n = 0;
  for (const id of ids) {
    if (list.includes(id)) n++;
  }
  return n;
}

export function initPassport(ctx) {
  passportCtx = ctx;

  // Lightweight 80-tick (4s) scan for players who still have stamps left
  system.runInterval(() => {
    try {
      for (const player of world.getAllPlayers()) {
        if (!player || !player.isValid()) continue;
        if (passportCtx && typeof passportCtx.isPlayerIgnored === "function" && passportCtx.isPlayerIgnored(player)) {
          continue;
        }
        const stamps = getPlayerStamps(player);
        if (stamps.length >= PASSPORT_STAMPS.length) continue;

        const dimId = player.dimension.id;
        const loc = player.location;
        const unlock = (id) => {
          if (stamps.includes(id)) return;
          const st = PASSPORT_STAMPS.find((s) => s.id === id);
          if (st) awardStamp(player, st, stamps);
        };

        if (dimId === "minecraft:overworld") {
          unlock("overworld");
          if (loc.y >= 170) unlock("high_peak");
          if (loc.y <= -45) unlock("deep_abyss");
          const dx = loc.x - HOME_X;
          const dz = loc.z - HOME_Z;
          const dist = Math.sqrt(dx * dx + dz * dz);
          if (dist >= 1500) unlock("far_1500");
          if (dist >= 3500) unlock("far_3500");

          const inClaim = Boolean(
            passportCtx &&
            typeof passportCtx.getClaimAt === "function" &&
            passportCtx.getClaimAt("minecraft:overworld", Math.floor(loc.x), Math.floor(loc.z))
          );
          if (!inClaim) {
            const ids = getNearbyBlockIds(player.dimension, loc);
            if (ids.length > 0) {
              if (countMatching(ids, ["minecraft:sand", "minecraft:sandstone", "minecraft:red_sand", "minecraft:cactus", "minecraft:deadbush"]) >= 2 &&
                  hasAny(ids, ["minecraft:cactus", "minecraft:deadbush", "minecraft:red_sand", "minecraft:sandstone"])) {
                unlock("desert");
              }
              if (countMatching(ids, ["minecraft:snow", "minecraft:snow_layer", "minecraft:powder_snow", "minecraft:packed_ice", "minecraft:blue_ice"]) >= 2) {
                unlock("snow");
              }
              if (countMatching(ids, ["minecraft:jungle_log", "minecraft:jungle_leaves", "minecraft:bamboo", "minecraft:cocoa", "minecraft:melon_block"]) >= 2) {
                unlock("jungle");
              }
              if (countMatching(ids, ["minecraft:mangrove_log", "minecraft:mangrove_roots", "minecraft:muddy_mangrove_roots", "minecraft:mud", "minecraft:lily_pad"]) >= 2) {
                unlock("mangrove");
              }
              if (countMatching(ids, ["minecraft:cherry_log", "minecraft:cherry_leaves", "minecraft:pink_petals"]) >= 2) {
                unlock("cherry");
              }
              if (countMatching(ids, ["minecraft:prismarine", "minecraft:sea_lantern", "minecraft:kelp"]) +
                  ids.filter((id) => id.endsWith("coral_block")).length >= 2) {
                unlock("ocean");
              }
              if (loc.y <= 48 &&
                  countMatching(ids, ["minecraft:moss_block", "minecraft:moss_carpet", "minecraft:azalea", "minecraft:flowering_azalea", "minecraft:spore_blossom", "minecraft:big_dripleaf", "minecraft:small_dripleaf", "minecraft:cave_vines", "minecraft:cave_vines_body_with_berries"]) >= 2) {
                unlock("lush");
              }
              if (loc.y <= 0 &&
                  countMatching(ids, ["minecraft:sculk", "minecraft:sculk_vein", "minecraft:sculk_sensor", "minecraft:sculk_catalyst", "minecraft:sculk_shrieker"]) >= 2) {
                unlock("deep_dark");
              }
            }
          }
        } else if (dimId === "minecraft:nether") {
          unlock("nether");
        } else if (dimId === "minecraft:the_end") {
          unlock("the_end");
          const ids = getNearbyBlockIds(player.dimension, loc);
          if (hasAny(ids, ["minecraft:purpur_block", "minecraft:purpur_pillar", "minecraft:end_rod"]) ||
              ids.some((id) => id.endsWith("shulker_box"))) {
            unlock("end_city");
          }
        }
      }
    } catch (e) {}
  }, 80);
}

export function openPassportMenu(player, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const stamps = getPlayerStamps(player);
    const total = PASSPORT_STAMPS.length;

    let body = `§fProgreso: ${makeBar(stamps.length, total)} §e${stamps.length}/${total}\n`;
    body += `§7Metas: 6 (+16 Em) | 12 (+32 Em) | 16 (64 Bloq Em + [Explorador Real])\n\n`;
    for (const s of PASSPORT_STAMPS) {
      const done = stamps.includes(s.id);
      body += done
        ? `§a[OK] §f${s.name}\n`
        : `§8[  ] §7${s.name} §8(${s.hint})\n`;
    }

    const form = new ActionFormData();
    form.title("§b[PASAPORTE DEL EXPLORADOR]§r");
    form.body(body);
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
    showFormSafely(player, form).then(() => {
      if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}
