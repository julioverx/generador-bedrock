import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";
import { suppressClockMenu } from "./music.js";

// ============================================================
// VILLA ESMERALDA - TRILOGIA DE JEFES CUSTOM DEL ALTAR
// Permanent lodestone altar + 4 pedestals (3 blocks N/S/E/W).
// Tier 1: El Caballero Carmesi (wither_skeleton, leaf + flint)
// Tier 2: El Guardian del Abismo (ravager, crying obsidian + amethyst)
// Tier 3: El Emperador Esmeralda (evoker, diamond/gold + netherite + water)
// Zero block destruction (Mace ground shockwave VFX + knockback).
// 7-day real cooldown on victory (1h retry on defeat/timeout).
// Fair damage-% loot + exclusive Mythic Relics for #1 MVP.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const ALTAR_PROP = "villa_boss_altar";
const COOLDOWN_TS_PROP = "villa_boss_next_ts";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000; // 1 hour on defeat/timeout
const ARENA_TETHER_RADIUS_SQ = 40 * 40;
const ACTIONBAR_RADIUS_SQ = 50 * 50;
const EMPTY_CHECK_RADIUS_SQ = 60 * 60;
const EMPTY_TIMEOUT_SEC = 90;
const BATTLE_CAP_SEC = 900; // 15 min max

let bossesCtx = null;
// activeBoss: { tier, cfg, entityId, dimId, altar, hp, maxHp, phase, damageByPlayer: Map<id,{name,dmg}>, startedAt, emptySec, nextAbilityAt, spawnedMinions: Set<string> }
let activeBoss = null;
let summoningLock = false;
const altarInteractCooldown = new Map();

export const BOSS_TIERS = {
  1: {
    tier: 1,
    name: "El Caballero Carmesi",
    shortName: "CABALLERO CARMESI",
    chatColor: "§4",
    entityType: "minecraft:wither_skeleton",
    maxHp: 600,
    emeraldBlocks: 16,
    titleTag: "tag_cazador_carmesi",
    titleLabel: "§4[Cazador Carmesi]§r",
    discordColor: 15158332,
    abilityIntervalSec: 10,
    shockRadius: 6,
    shockPower: 2.0,
    shockDmg: 4,
    strengthAmp: 1,
    speedAmp: 0,
    minionsType: "minecraft:wither_skeleton",
    minionsCount: 2,
    ritualDesc:
      "Pedestales (3 bloques N/S/E/O): 4 Bloques de Hierro.\n" +
      "Encima del Altar (Lodestone): 1 bloque de Hojas.\n" +
      "Inventario: 16 Bloques de Esmeralda (se consumen).\n" +
      "Llave: Encender la hoja con Mechero (se quema la hoja).",
    lootSummary:
      "Base (>=5% dano): 16-32 Bl. Esmeralda, 40-80L XP, 2 Manzanas Doradas, 1 Fragmento Netherite.\n" +
      "MVP (#1 dano): [Espada Mitica Carmesi] (Filo V, Aspecto Igneo II, Botin III, Irromp III, Reparacion + pasiva Fuerza II + Res Fuego) + 16 Bl. Esmeralda + 2 Lingotes Netherite.\n" +
      "Titulo permanente: [Cazador Carmesi]",
    relicSummary: "Espada Mitica Carmesi"
  },
  2: {
    tier: 2,
    name: "El Guardian del Abismo",
    shortName: "GUARDIAN DEL ABISMO",
    chatColor: "§5",
    entityType: "minecraft:ravager",
    maxHp: 1000,
    emeraldBlocks: 32,
    titleTag: "tag_verdugo_abismo",
    titleLabel: "§5[Verdugo del Abismo]§r",
    discordColor: 10181046,
    abilityIntervalSec: 9,
    shockRadius: 7,
    shockPower: 2.4,
    shockDmg: 6,
    strengthAmp: 1,
    speedAmp: 0,
    minionsType: "minecraft:vex",
    minionsCount: 2,
    ritualDesc:
      "Pedestales (3 bloques N/S/E/O): 4 Bloques de Obsidiana Llorosa.\n" +
      "Encima del Altar: Vacio (no requiere bloque).\n" +
      "Inventario: 32 Bloques de Esmeralda (se consumen).\n" +
      "Llave: Tocar el Altar con 1 Fragmento de Amatista (se consume).",
    lootSummary:
      "Base (>=5% dano): 24-48 Bl. Esmeralda, 80-140L XP, 2 Manzanas de Notch, 2 Lingotes Netherite.\n" +
      "MVP (#1 dano): [Polainas Miticas del Abismo] (Proteccion IV, Sigilo Veloz III, Espinas III, Irromp III, Reparacion + pasiva Vel I + Res I + Inmune a Oscuridad) + 32 Bl. Esmeralda + 3 Lingotes Netherite.\n" +
      "Titulo permanente: [Verdugo del Abismo]",
    relicSummary: "Polainas Miticas del Abismo"
  },
  3: {
    tier: 3,
    name: "El Emperador Esmeralda",
    shortName: "EMPERADOR ESMERALDA",
    chatColor: "§a",
    entityType: "minecraft:evoker",
    maxHp: 1500,
    emeraldBlocks: 64,
    titleTag: "tag_verdugo_imperial",
    titleLabel: "§a[Verdugo Imperial]§r",
    discordColor: 3066993,
    abilityIntervalSec: 8,
    shockRadius: 8,
    shockPower: 2.6,
    shockDmg: 7,
    strengthAmp: 2,
    speedAmp: 1,
    minionsType: "minecraft:vex",
    minionsCount: 3,
    ritualDesc:
      "Pedestales (3 bloques N/S/E/O): 2 Bloques de Diamante (N/S) y 2 de Oro (E/O).\n" +
      "Encima del Altar (Lodestone): 1 Bloque de Netherite (NO se consume).\n" +
      "Inventario: 64 Bloques de Esmeralda (se consumen).\n" +
      "Llave: Tocar el Altar/Netherite con Cubo de Agua (se absorbe sin mojar).",
    lootSummary:
      "Base (>=5% dano): 48-96 Bl. Esmeralda, 150-250L XP, 4 Manzanas de Notch, 4 Lingotes Netherite, 1 Totem.\n" +
      "MVP (#1 dano): [Mazo Mitico del Emperador] (Densidad V, Brecha IV, Irromp III, Reparacion + Fuerza II + Salto II) + [Pechera Mitica Imperial] (Prot IV, Espinas III, Irromp III, Reparacion + Res II + Regen I) + 64 Bl. Esmeralda + 6 Lingotes Netherite.\n" +
      "Titulo permanente: [Verdugo Imperial]",
    relicSummary: "Mazo Mitico del Emperador + Pechera Mitica Imperial"
  }
};

function makeBar(current, target, width = 12) {
  const safeTarget = target > 0 ? target : 1;
  const ratio = Math.max(0, Math.min(1, current / safeTarget));
  const filled = Math.round(ratio * width);
  return `§a[${"|".repeat(filled)}§8${"-".repeat(width - filled)}§a]§r`;
}

function formatRemaining(ms) {
  if (ms <= 0) return "Listo ahora";
  const totalSec = Math.ceil(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0 || parts.length === 0) parts.push(`${mins}m`);
  return parts.join(" ");
}

function distSq3D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

export function getSavedAltar() {
  try {
    const raw = world.getDynamicProperty(ALTAR_PROP);
    if (!raw || typeof raw !== "string") return null;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj.x !== "number" || typeof obj.y !== "number" || typeof obj.z !== "number") return null;
    return obj;
  } catch (e) {
    return null;
  }
}

export function isBossActive() {
  return Boolean(activeBoss) || summoningLock;
}

function getCooldownRemainingMs() {
  const nextTs = Number(world.getDynamicProperty(COOLDOWN_TS_PROP) || 0);
  return Math.max(0, nextTs - Date.now());
}

function isPlainItem(item, typeId) {
  if (!item || item.typeId !== typeId) return false;
  if (item.nameTag) return false;
  try {
    const lore = item.getLore?.();
    if (Array.isArray(lore) && lore.length > 0) return false;
  } catch (e) {}
  return true;
}

function countPlainItem(player, typeId) {
  let total = 0;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return 0;
    for (let i = 0; i < inv.size; i++) {
      const item = inv.getItem(i);
      if (isPlainItem(item, typeId)) total += item.amount;
    }
  } catch (e) {}
  return total;
}

function removePlainItem(player, typeId, amount) {
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv || countPlainItem(player, typeId) < amount) return false;
    let remaining = amount;
    for (let i = 0; i < inv.size && remaining > 0; i++) {
      const item = inv.getItem(i);
      if (!isPlainItem(item, typeId)) continue;
      if (item.amount <= remaining) {
        remaining -= item.amount;
        inv.setItem(i, undefined);
      } else {
        item.amount -= remaining;
        inv.setItem(i, item);
        remaining = 0;
      }
    }
    return remaining === 0;
  } catch (e) {
    return false;
  }
}

function getPedestalPositions(altar) {
  return [
    { label: "Norte", x: altar.x, y: altar.y, z: altar.z - 3 },
    { label: "Sur", x: altar.x, y: altar.y, z: altar.z + 3 },
    { label: "Este", x: altar.x + 3, y: altar.y, z: altar.z },
    { label: "Oeste", x: altar.x - 3, y: altar.y, z: altar.z }
  ];
}

function pedestalMatches(dim, p, typeId) {
  try {
    const b0 = dim.getBlock({ x: p.x, y: p.y, z: p.z });
    if (b0 && b0.typeId === typeId) return true;
    const b1 = dim.getBlock({ x: p.x, y: p.y + 1, z: p.z });
    if (b1 && b1.typeId === typeId) return true;
  } catch (e) {}
  return false;
}

function validateRitualStructure(dim, altar, tier) {
  const [north, south, east, west] = getPedestalPositions(altar);
  const topBlock = dim.getBlock({ x: altar.x, y: altar.y + 1, z: altar.z });
  const topId = topBlock?.typeId || "";

  if (tier === 1) {
    if (!topId.includes("leaves")) {
      return { ok: false, reason: "Coloca 1 bloque de Hojas encima del Lodestone." };
    }
    const missing = [north, south, east, west].filter((p) => !pedestalMatches(dim, p, "minecraft:iron_block"));
    if (missing.length > 0) {
      return { ok: false, reason: `Faltan Bloques de Hierro en los pedestales (${missing.map((m) => m.label).join(", ")}).` };
    }
    return { ok: true };
  }

  if (tier === 2) {
    const missing = [north, south, east, west].filter((p) => !pedestalMatches(dim, p, "minecraft:crying_obsidian"));
    if (missing.length > 0) {
      return { ok: false, reason: `Faltan Bloques de Obsidiana Llorosa en los pedestales (${missing.map((m) => m.label).join(", ")}).` };
    }
    return { ok: true };
  }

  if (tier === 3) {
    if (topId !== "minecraft:netherite_block") {
      return { ok: false, reason: "Coloca 1 Bloque de Netherite encima del Lodestone." };
    }
    const patternA =
      pedestalMatches(dim, north, "minecraft:diamond_block") &&
      pedestalMatches(dim, south, "minecraft:diamond_block") &&
      pedestalMatches(dim, east, "minecraft:gold_block") &&
      pedestalMatches(dim, west, "minecraft:gold_block");
    const patternB =
      pedestalMatches(dim, north, "minecraft:gold_block") &&
      pedestalMatches(dim, south, "minecraft:gold_block") &&
      pedestalMatches(dim, east, "minecraft:diamond_block") &&
      pedestalMatches(dim, west, "minecraft:diamond_block");
    if (!patternA && !patternB) {
      return { ok: false, reason: "Coloca 2 Bloques de Diamante (N/S) y 2 de Oro (E/O) en los pedestales." };
    }
    return { ok: true };
  }

  return { ok: false, reason: "Nivel invalido." };
}

function consumeKeyItem(player, dim, altar, tier) {
  try {
    if (tier === 1) {
      const top = dim.getBlock({ x: altar.x, y: altar.y + 1, z: altar.z });
      if (top && top.typeId.includes("leaves")) {
        top.setType("minecraft:air");
      }
      return true;
    }
    if (tier === 2) {
      return removePlainItem(player, "minecraft:amethyst_shard", 1);
    }
    if (tier === 3) {
      const eq = player.getComponent("equippable");
      const main = eq?.getEquipment("Mainhand");
      if (main && main.typeId === "minecraft:water_bucket") {
        eq.setEquipment("Mainhand", new ItemStack("minecraft:bucket", 1));
        return true;
      }
      return false;
    }
  } catch (e) {}
  return false;
}

function applyBossGearAndBuffs(entity, cfg, phase) {
  try {
    if (!entity || !entity.isValid()) return;
    entity.nameTag = `${cfg.chatColor}§l${cfg.shortName} §7(Fase ${phase})§r`;
    entity.addEffect("fire_resistance", 200, { amplifier: 0, showParticles: false });
    entity.addEffect("health_boost", 200, { amplifier: 4, showParticles: false });
    entity.addEffect("absorption", 200, { amplifier: 4, showParticles: false });
    entity.addEffect("resistance", 200, { amplifier: 2, showParticles: false });
    entity.addEffect("strength", 200, { amplifier: cfg.strengthAmp + (phase >= 2 ? 1 : 0), showParticles: false });
    entity.addEffect("speed", 200, { amplifier: cfg.speedAmp + (phase >= 3 ? 1 : 0), showParticles: false });
  } catch (e) {}
}

function equipTier1Armor(entity) {
  try {
    if (!entity || !entity.isValid()) return;
    entity.runCommandAsync("replaceitem entity @s slot.armor.head 0 netherite_helmet 1").catch(() => {});
    entity.runCommandAsync("replaceitem entity @s slot.armor.chest 0 netherite_chestplate 1").catch(() => {});
    entity.runCommandAsync("replaceitem entity @s slot.armor.legs 0 netherite_leggings 1").catch(() => {});
    entity.runCommandAsync("replaceitem entity @s slot.armor.feet 0 netherite_boots 1").catch(() => {});
    entity.runCommandAsync("replaceitem entity @s slot.weapon.mainhand 0 netherite_sword 1").catch(() => {});
  } catch (e) {}
}

function spawnShockwaveVfx(dim, loc) {
  try {
    dim.playSound("mace.heavy_smash_ground", loc, { volume: 1.8, pitch: 0.85 });
  } catch (e) {
    try { dim.playSound("random.explode", loc, { volume: 1.1, pitch: 0.7 }); } catch (_) {}
  }
  try { dim.spawnParticle("minecraft:wind_explosion_emitter", loc); } catch (e) {}
  try { dim.spawnParticle("minecraft:smash_ground_particle_center", loc); } catch (e) {}
  for (let i = 0; i < 12; i++) {
    const ang = (Math.PI * 2 * i) / 12;
    try {
      dim.spawnParticle("minecraft:basic_smoke_particle", {
        x: loc.x + Math.cos(ang) * 3.0,
        y: loc.y + 0.3,
        z: loc.z + Math.sin(ang) * 3.0
      });
    } catch (e) {}
  }
}

function spawnLightningVisual(dim, x, y, z) {
  try {
    dim.runCommandAsync(`summon lightning_bolt ${Math.floor(x)} ${Math.floor(y)} ${Math.floor(z)}`).catch(() => {});
  } catch (e) {}
}

function triggerBossAbility(dim, bossEntity, bossState) {
  const { cfg, phase, altar } = bossState;
  const loc = bossEntity.location;
  spawnShockwaveVfx(dim, loc);

  const rSq = cfg.shockRadius * cfg.shockRadius;
  for (const p of world.getAllPlayers()) {
    if (!p || !p.isValid() || p.dimension.id !== bossState.dimId) continue;
    if (distSq3D(p.location, loc) > rSq) continue;

    const dx = p.location.x - loc.x;
    const dz = p.location.z - loc.z;
    const len = Math.max(0.1, Math.sqrt(dx * dx + dz * dz));
    try {
      p.applyKnockback(dx / len, dz / len, cfg.shockPower, 0.55);
    } catch (e) {}
    try {
      p.applyDamage(cfg.shockDmg + (phase - 1));
    } catch (e) {}

    if (cfg.tier === 2) {
      try { p.addEffect("darkness", 80, { amplifier: 0, showParticles: false }); } catch (e) {}
      try { p.playSound("mob.warden.heartbeat", { volume: 1.0, pitch: 0.9 }); } catch (e) {}
    } else if (cfg.tier === 3) {
      try { p.playSound("ambient.weather.thunder", { volume: 0.85, pitch: 1.1 }); } catch (e) {}
    }
  }

  if (cfg.tier === 3) {
    try {
      dim.spawnParticle("minecraft:totem_particle", { x: loc.x, y: loc.y + 2.0, z: loc.z });
    } catch (e) {}
  }

  // Phase 2+ minion summon (capped at 4 alive)
  if (phase >= 2) {
    for (const mid of [...bossState.spawnedMinions]) {
      const m = world.getEntity(mid);
      if (!m || !m.isValid()) bossState.spawnedMinions.delete(mid);
    }
    const maxMinions = cfg.tier === 3 ? 4 : 3;
    if (bossState.spawnedMinions.size < maxMinions) {
      const toSpawn = Math.min(cfg.minionsCount, maxMinions - bossState.spawnedMinions.size);
      for (let i = 0; i < toSpawn; i++) {
        try {
          const ang = Math.random() * Math.PI * 2;
          const m = dim.spawnEntity(cfg.minionsType, {
            x: altar.x + 0.5 + Math.cos(ang) * 4,
            y: altar.y + 1.5,
            z: altar.z + 0.5 + Math.sin(ang) * 4
          });
          bossState.spawnedMinions.add(m.id);
        } catch (e) {}
      }
    }
  }
}

function clearBossMinions(bossState) {
  if (!bossState) return;
  for (const mid of bossState.spawnedMinions) {
    try {
      const m = world.getEntity(mid);
      if (m && m.isValid()) m.kill();
    } catch (e) {}
  }
  bossState.spawnedMinions.clear();
}

function spawnBossEntity(dim, altar, cfg, phase, hpOverride = null) {
  const spawnLoc = { x: altar.x + 0.5, y: altar.y + 1.5, z: altar.z + 0.5 };
  const entity = dim.spawnEntity(cfg.entityType, spawnLoc);
  applyBossGearAndBuffs(entity, cfg, phase);
  if (cfg.tier === 1) {
    system.runTimeout(() => equipTier1Armor(entity), 2);
  }
  system.runTimeout(() => {
    try {
      const hc = entity.getComponent("minecraft:health");
      if (hc) hc.resetToMaxValue();
    } catch (e) {}
  }, 4);
  return entity;
}

function beginSummonCeremony(dim, altar, tier, summonerName) {
  const cfg = BOSS_TIERS[tier];
  summoningLock = true;
  const center = { x: altar.x + 0.5, y: altar.y + 1.2, z: altar.z + 0.5 };
  const pedestals = getPedestalPositions(altar);

  world.sendMessage(
    `\n${cfg.chatColor}§l===========================================§r\n` +
    `${cfg.chatColor}§l[RITUAL DEL ALTAR INICIADO]§r\n` +
    `§e${summonerName} §festa invocando a ${cfg.chatColor}§l${cfg.name}§r §7(Nivel ${tier}/3)!\n` +
    `§7Ubicacion: X:${altar.x}, Y:${altar.y}, Z:${altar.z}\n` +
    `${cfg.chatColor}===========================================§r\n`
  );

  for (const p of world.getAllPlayers()) {
    if (!p || !p.isValid() || p.dimension.id !== altar.dimId) continue;
    if (distSq3D(p.location, center) <= ACTIONBAR_RADIUS_SQ) {
      try { p.playSound("mob.wither.spawn", { volume: 0.9, pitch: 0.85 }); } catch (e) {}
      p.onScreenDisplay.setTitle(`${cfg.chatColor}§l${cfg.shortName}§r`, {
        subtitle: "§7Invocando en el Altar...",
        fadeInDuration: 8,
        stayDuration: 60,
        fadeOutDuration: 15
      });
    }
  }

  for (let sec = 0; sec < 5; sec++) {
    system.runTimeout(() => {
      try {
        if (sec < 4) {
          const ped = pedestals[sec];
          try { dim.spawnParticle("minecraft:totem_particle", { x: ped.x + 0.5, y: ped.y + 1.5, z: ped.z + 0.5 }); } catch (e) {}
          try { dim.playSound("mob.warden.heartbeat", { x: center.x, y: center.y, z: center.z }, { volume: 1.4, pitch: 0.8 + sec * 0.1 }); } catch (e) {}
          if (tier === 1 || tier === 3) {
            spawnLightningVisual(dim, ped.x + 0.5, ped.y + 1.0, ped.z + 0.5);
          }
          return;
        }

        // Second 5: spawn boss!
        summoningLock = false;
        spawnShockwaveVfx(dim, center);
        const entity = spawnBossEntity(dim, altar, cfg, 1);
        activeBoss = {
          tier,
          cfg,
          entityId: entity.id,
          dimId: altar.dimId,
          altar,
          hp: cfg.maxHp,
          maxHp: cfg.maxHp,
          phase: 1,
          damageByPlayer: new Map(),
          startedAt: Date.now(),
          emptySec: 0,
          nextAbilityAt: Date.now() + cfg.abilityIntervalSec * 1000,
          spawnedMinions: new Set()
        };

        if (bossesCtx && typeof bossesCtx.sendDiscordEvent === "function") {
          bossesCtx.sendDiscordEvent(
            "avisos",
            `Invasion en el Altar: ${cfg.name}`,
            `**${summonerName}** ha invocado a **${cfg.name}** (Nivel ${tier}/3, ${cfg.maxHp} HP) en \`X:${altar.x}, Y:${altar.y}, Z:${altar.z}\`!`,
            cfg.discordColor
          );
        }
      } catch (e) {
        summoningLock = false;
      }
    }, sec * 20);
  }
}

function attemptRitualSummon(player, tier, isAdmin) {
  try {
    if (!player || !player.isValid()) return;
    const altar = getSavedAltar();
    if (!altar) return;
    const cfg = BOSS_TIERS[tier];

    if (isBossActive()) {
      player.sendMessage("§c[ALTAR] Ya hay un Jefe activo o invocandose ahora mismo.");
      return;
    }
    if (bossesCtx && typeof bossesCtx.isBoxingActive === "function" && bossesCtx.isBoxingActive()) {
      player.sendMessage("§c[ALTAR] Hay un combate de Boxeo activo. Espera a que termine.");
      return;
    }

    const remMs = getCooldownRemainingMs();
    if (remMs > 0 && !isAdmin) {
      player.sendMessage(`§e[ALTAR] El Altar esta recargando energia. Proxima invocacion en: §f${formatRemaining(remMs)}`);
      return;
    }

    let dim;
    try {
      dim = world.getDimension(altar.dimId);
    } catch (e) {
      return;
    }

    const struct = validateRitualStructure(dim, altar, tier);
    if (!struct.ok) {
      player.sendMessage(`§c[ALTAR] Ritual incompleto (Nivel ${tier}): §f${struct.reason}`);
      return;
    }

    const haveEm = countPlainItem(player, "minecraft:emerald_block");
    if (haveEm < cfg.emeraldBlocks) {
      player.sendMessage(
        `§c[ALTAR] Necesitas §a${cfg.emeraldBlocks} Bloques de Esmeralda §cen tu inventario (tienes ${haveEm}).`
      );
      return;
    }

    if (tier === 2 && countPlainItem(player, "minecraft:amethyst_shard") < 1) {
      player.sendMessage("§c[ALTAR] Necesitas 1 Fragmento de Amatista en tu inventario.");
      return;
    }

    if (!removePlainItem(player, "minecraft:emerald_block", cfg.emeraldBlocks)) {
      player.sendMessage("§c[ALTAR] No se pudieron descontar los Bloques de Esmeralda.");
      return;
    }

    if (!consumeKeyItem(player, dim, altar, tier)) {
      // Refund emerald blocks if key consumption failed
      player.runCommandAsync(`give @s emerald_block ${cfg.emeraldBlocks}`).catch(() => {});
      player.sendMessage("§c[ALTAR] No se pudo activar la llave del ritual. Bloques devueltos.");
      return;
    }

    beginSummonCeremony(dim, altar, tier, player.name);
  } catch (e) {}
}

function handleBossVictory(dim, bossState) {
  if (!activeBoss || activeBoss !== bossState) return;
  activeBoss = null;
  clearBossMinions(bossState);

  const { cfg, altar, damageByPlayer } = bossState;
  const center = { x: altar.x + 0.5, y: altar.y + 1.5, z: altar.z + 0.5 };
  world.setDynamicProperty(COOLDOWN_TS_PROP, Date.now() + WEEK_MS);

  try { dim.playSound("ui.toast.challenge_complete", center, { volume: 1.5, pitch: 1.0 }); } catch (e) {}
  try { dim.spawnParticle("minecraft:totem_particle", center); } catch (e) {}

  const entries = [...damageByPlayer.entries()]
    .map(([pid, data]) => ({ pid, name: data.name, dmg: data.dmg }))
    .sort((a, b) => b.dmg - a.dmg);
  const totalDmg = entries.reduce((sum, e) => sum + e.dmg, 0) || 1;

  const podiumLines = [];
  let mvpName = entries[0]?.name || "Heroes";

  if (bossesCtx && typeof bossesCtx.recordServerFirst === "function" && entries[0]?.name) {
    bossesCtx.recordServerFirst(`first_boss_${cfg.tier}`, entries[0].name);
  }

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const pct = Math.round((e.dmg / totalDmg) * 100);
    const isMvp = i === 0;
    const isEligible = pct >= 5 || entries.length === 1;
    podiumLines.push(`#${i + 1} ${e.name} - ${pct}% (${e.dmg} dmg)${isMvp ? " [MVP]" : ""}`);

    const player = world.getEntity(e.pid);
    if (!player || !player.isValid() || !isEligible) continue;

    try { player.addTag(cfg.titleTag); } catch (err) {}
    if (bossesCtx && typeof bossesCtx.incrementScore === "function") {
      bossesCtx.incrementScore(player, "BossesKilled");
    }
    if (bossesCtx && typeof bossesCtx.checkMilestones === "function") {
      bossesCtx.checkMilestones(player, "BossesKilled");
    }

    const share = Math.max(0.35, e.dmg / totalDmg);
    if (cfg.tier === 1) {
      const em = Math.round(16 + 16 * share);
      const xp = Math.round(40 + 40 * share);
      player.runCommandAsync(`give @s emerald_block ${em}`).catch(() => {});
      player.runCommandAsync(`xp ${xp}L @s`).catch(() => {});
      player.runCommandAsync("give @s golden_apple 2").catch(() => {});
      player.runCommandAsync("give @s netherite_scrap 1").catch(() => {});
      if (isMvp) {
        player.runCommandAsync("give @s emerald_block 16").catch(() => {});
        player.runCommandAsync("give @s netherite_ingot 2").catch(() => {});
        if (bossesCtx && typeof bossesCtx.givePreEnchantedItem === "function") {
          bossesCtx.givePreEnchantedItem(
            player,
            "minecraft:netherite_sword",
            [
              { id: "sharpness", level: 5 },
              { id: "fire_aspect", level: 2 },
              { id: "looting", level: 3 },
              { id: "unbreaking", level: 3 },
              { id: "mending", level: 1 }
            ],
            "§4Espada Mitica Carmesi§r",
            true
          );
        }
      }
    } else if (cfg.tier === 2) {
      const em = Math.round(24 + 24 * share);
      const xp = Math.round(80 + 60 * share);
      player.runCommandAsync(`give @s emerald_block ${em}`).catch(() => {});
      player.runCommandAsync(`xp ${xp}L @s`).catch(() => {});
      player.runCommandAsync("give @s enchanted_golden_apple 2").catch(() => {});
      player.runCommandAsync("give @s netherite_ingot 2").catch(() => {});
      if (isMvp) {
        player.runCommandAsync("give @s emerald_block 32").catch(() => {});
        player.runCommandAsync("give @s netherite_ingot 3").catch(() => {});
        if (bossesCtx && typeof bossesCtx.givePreEnchantedItem === "function") {
          bossesCtx.givePreEnchantedItem(
            player,
            "minecraft:netherite_leggings",
            [
              { id: "protection", level: 4 },
              { id: "swift_sneak", level: 3 },
              { id: "thorns", level: 3 },
              { id: "unbreaking", level: 3 },
              { id: "mending", level: 1 }
            ],
            "§5Polainas Miticas del Abismo§r",
            true
          );
        }
      }
    } else if (cfg.tier === 3) {
      const em = Math.round(48 + 48 * share);
      const xp = Math.round(150 + 100 * share);
      player.runCommandAsync(`give @s emerald_block ${em}`).catch(() => {});
      player.runCommandAsync(`xp ${xp}L @s`).catch(() => {});
      player.runCommandAsync("give @s enchanted_golden_apple 4").catch(() => {});
      player.runCommandAsync("give @s netherite_ingot 4").catch(() => {});
      player.runCommandAsync("give @s totem_of_undying 1").catch(() => {});
      if (isMvp) {
        player.runCommandAsync("give @s emerald_block 64").catch(() => {});
        player.runCommandAsync("give @s netherite_ingot 6").catch(() => {});
        if (bossesCtx && typeof bossesCtx.givePreEnchantedItem === "function") {
          bossesCtx.givePreEnchantedItem(
            player,
            "minecraft:mace",
            [
              { id: "density", level: 5 },
              { id: "breach", level: 4 },
              { id: "unbreaking", level: 3 },
              { id: "mending", level: 1 }
            ],
            "§aMazo Mitico del Emperador§r",
            true
          );
          bossesCtx.givePreEnchantedItem(
            player,
            "minecraft:netherite_chestplate",
            [
              { id: "protection", level: 4 },
              { id: "thorns", level: 3 },
              { id: "unbreaking", level: 3 },
              { id: "mending", level: 1 }
            ],
            "§aPechera Mitica Imperial§r",
            true
          );
        }
      }
    }

    player.sendMessage(
      `${cfg.chatColor}[VICTORIA] §fRecibiste el botin de §e${cfg.name}§f y el titulo ${cfg.titleLabel}${isMvp ? " §6+ RELIQUIA MITICA MVP!" : ""}`
    );
  }

  world.sendMessage(
    `\n§6§l===========================================§r\n` +
    `§e§l[JEFE DERROTADO: ${cfg.shortName}]§r\n` +
    `§fMVP (#1 dano): §a${mvpName} §7-> Premio: §d${cfg.relicSummary}\n` +
    podiumLines.map((l) => `  §7${l}`).join("\n") +
    `\n§7El Altar se recargara en §e7 dias reales§7.\n` +
    `§6===========================================§r\n`
  );

  if (bossesCtx && typeof bossesCtx.sendDiscordEvent === "function") {
    bossesCtx.sendDiscordEvent(
      "anuncios",
      `Jefe Derrotado: ${cfg.name}!`,
      `**MVP (#1 Dano):** ${mvpName}\n**Reliquia Mitica ganada:** ${cfg.relicSummary}\n\n**Podio de Dano:**\n${podiumLines.map((l) => `- ${l}`).join("\n")}\n\n*El Altar estara disponible nuevamente en **7 dias reales**.*`,
      cfg.discordColor
    );
  }
}

export function handleBossAltarInteract(event, isAdmin) {
  try {
    const { block, player, itemStack } = event;
    if (!block || !player || !itemStack) return false;
    const altar = getSavedAltar();
    if (!altar || player.dimension.id !== altar.dimId) return false;

    const bx = Math.floor(block.location.x);
    const by = Math.floor(block.location.y);
    const bz = Math.floor(block.location.z);
    const isAltarPos = bx === altar.x && bz === altar.z && (by === altar.y || by === altar.y + 1);
    if (!isAltarPos) return false;

    let tier = 0;
    if (itemStack.typeId === "minecraft:flint_and_steel") tier = 1;
    else if (itemStack.typeId === "minecraft:amethyst_shard") tier = 2;
    else if (itemStack.typeId === "minecraft:water_bucket") tier = 3;
    if (tier === 0) return false;

    event.cancel = true;
    suppressClockMenu(player.id, 15);

    const nowTick = system.currentTick;
    if (event.isFirstEvent === false || nowTick - (altarInteractCooldown.get(player.id) || 0) < 15) {
      return true;
    }
    altarInteractCooldown.set(player.id, nowTick);

    system.run(() => attemptRitualSummon(player, tier, isAdmin));
    return true;
  } catch (e) {
    return false;
  }
}

export function initBosses(ctx) {
  bossesCtx = ctx;

  world.afterEvents.playerLeave.subscribe((event) => {
    altarInteractCooldown.delete(event.playerId);
  });

  world.afterEvents.entityHurt.subscribe((event) => {
    try {
      if (!activeBoss) return;
      const { hurtEntity, damage, damageSource } = event;
      if (!hurtEntity || hurtEntity.id !== activeBoss.entityId) return;

      const cause = String(damageSource?.cause || "");
      const ignoredCauses = ["suffocation", "fall", "fire", "fireTick", "lava", "drowning", "lightning", "contact"];
      const attacker = damageSource?.damagingEntity;
      const projectile = damageSource?.damagingProjectile;
      let creditPlayer = null;
      if (attacker && attacker.typeId === "minecraft:player") {
        creditPlayer = attacker;
      } else if (projectile) {
        try {
          const owner = projectile.getComponent("minecraft:projectile")?.owner;
          if (owner && owner.typeId === "minecraft:player") creditPlayer = owner;
        } catch (e) {}
      }

      if (!creditPlayer && ignoredCauses.includes(cause)) {
        try {
          const hc = hurtEntity.getComponent("minecraft:health");
          if (hc) hc.resetToMaxValue();
        } catch (e) {}
        return;
      }

      const dmg = Math.max(1, Math.round(damage));
      if (creditPlayer) {
        const prev = activeBoss.damageByPlayer.get(creditPlayer.id) || { name: creditPlayer.name, dmg: 0 };
        prev.dmg += dmg;
        activeBoss.damageByPlayer.set(creditPlayer.id, prev);
      }

      activeBoss.hp = Math.max(0, activeBoss.hp - dmg);
      const ratio = activeBoss.hp / activeBoss.maxHp;

      if (activeBoss.hp <= 0) {
        const dim = world.getDimension(activeBoss.dimId);
        const state = activeBoss;
        handleBossVictory(dim, state);
        try { hurtEntity.kill(); } catch (e) {}
        return;
      }

      // Reset vanilla health so only virtual HP decides death
      try {
        const hc = hurtEntity.getComponent("minecraft:health");
        if (hc) hc.resetToMaxValue();
      } catch (e) {}

      // Phase transitions
      let newPhase = activeBoss.phase;
      if (activeBoss.cfg.tier === 3) {
        if (ratio <= 0.33) newPhase = 3;
        else if (ratio <= 0.66) newPhase = 2;
      } else if (ratio <= 0.5) {
        newPhase = 2;
      }

      if (newPhase > activeBoss.phase) {
        activeBoss.phase = newPhase;
        const dim = world.getDimension(activeBoss.dimId);
        applyBossGearAndBuffs(hurtEntity, activeBoss.cfg, newPhase);
        spawnShockwaveVfx(dim, hurtEntity.location);
        const center = { x: activeBoss.altar.x + 0.5, y: activeBoss.altar.y + 1.0, z: activeBoss.altar.z + 0.5 };
        for (const p of world.getAllPlayers()) {
          if (!p || !p.isValid() || p.dimension.id !== activeBoss.dimId) continue;
          if (distSq3D(p.location, center) <= ACTIONBAR_RADIUS_SQ) {
            p.onScreenDisplay.setTitle(`${activeBoss.cfg.chatColor}§lFASE ${newPhase}!§r`, {
              subtitle: `§f${activeBoss.cfg.name} entra en furia!`,
              fadeInDuration: 5,
              stayDuration: 45,
              fadeOutDuration: 10
            });
          }
        }
      }
    } catch (e) {}
  });

  world.afterEvents.entityDie.subscribe((event) => {
    try {
      if (!activeBoss) return;
      const dead = event.deadEntity;
      if (!dead || dead.id !== activeBoss.entityId) return;

      const dim = world.getDimension(activeBoss.dimId);
      if (activeBoss.hp <= 40) {
        handleBossVictory(dim, activeBoss);
      } else {
        // Respawn boss seamlessly if killed prematurely by a spike/void
        const rebuilt = spawnBossEntity(dim, activeBoss.altar, activeBoss.cfg, activeBoss.phase, activeBoss.hp);
        activeBoss.entityId = rebuilt.id;
      }
    } catch (e) {}
  });

  // 1-second combat loop
  system.runInterval(() => {
    if (!activeBoss) return;
    const boss = activeBoss;
    const now = Date.now();
    let dim;
    try {
      dim = world.getDimension(boss.dimId);
    } catch (e) {
      return;
    }

    const entity = world.getEntity(boss.entityId);
    if (!entity || !entity.isValid()) {
      const rebuilt = spawnBossEntity(dim, boss.altar, boss.cfg, boss.phase, boss.hp);
      boss.entityId = rebuilt.id;
      return;
    }

    const center = { x: boss.altar.x + 0.5, y: boss.altar.y + 1.5, z: boss.altar.z + 0.5 };
    if (distSq3D(entity.location, center) > ARENA_TETHER_RADIUS_SQ) {
      try {
        entity.teleport(center);
        dim.spawnParticle("minecraft:portal_directional", center);
      } catch (e) {}
    }

    applyBossGearAndBuffs(entity, boss.cfg, boss.phase);

    // Check players nearby & draw ActionBar HP
    let nearbyCount = 0;
    const barText =
      `${boss.cfg.chatColor}§l[${boss.cfg.shortName}]§r ${makeBar(boss.hp, boss.maxHp)} §f${boss.hp}/${boss.maxHp} HP §7(Fase ${boss.phase})`;
    for (const p of world.getAllPlayers()) {
      if (!p || !p.isValid() || p.dimension.id !== boss.dimId) continue;
      const dSq = distSq3D(p.location, center);
      if (dSq <= EMPTY_CHECK_RADIUS_SQ) nearbyCount++;
      if (dSq <= ACTIONBAR_RADIUS_SQ) {
        try { p.onScreenDisplay.setActionBar(barText); } catch (e) {}
      }
    }

    if (nearbyCount === 0) boss.emptySec++;
    else boss.emptySec = 0;

    if (boss.emptySec >= EMPTY_TIMEOUT_SEC || (now - boss.startedAt) / 1000 >= BATTLE_CAP_SEC) {
      const msg =
        boss.emptySec >= EMPTY_TIMEOUT_SEC
          ? "§e[ALTAR] No quedaron heroes en la arena. El Jefe se retiro (reintento en 1 hora)."
          : "§e[ALTAR] Se agoto el tiempo de 15 minutos. El Jefe se retiro (reintento en 1 hora).";
      clearBossMinions(boss);
      try { entity.kill(); } catch (e) {}
      activeBoss = null;
      world.setDynamicProperty(COOLDOWN_TS_PROP, Date.now() + RETRY_MS);
      world.sendMessage(msg);
      return;
    }

    if (now >= boss.nextAbilityAt) {
      const interval = Math.max(5, boss.cfg.abilityIntervalSec - (boss.phase - 1));
      boss.nextAbilityAt = now + interval * 1000;
      triggerBossAbility(dim, entity, boss);
    }
  }, 20);
}

// ============================================================
// PLAYER INFO MENU & ADMIN PANEL
// ============================================================

export function openBossesInfoMenu(player, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const altar = getSavedAltar();
    const remMs = getCooldownRemainingMs();
    const altarLine = altar
      ? `§aFijado en X:${altar.x}, Y:${altar.y}, Z:${altar.z}`
      : "§7Aun no fijado por Admin.";
    const statusLine = activeBoss
      ? `${activeBoss.cfg.chatColor}ACTIVO: ${activeBoss.cfg.name} (${activeBoss.hp}/${activeBoss.maxHp} HP)`
      : remMs > 0
        ? `§eRecargando: §f${formatRemaining(remMs)}`
        : "§aListo para invocar!";

    const form = new ActionFormData();
    form.title("§5[ALTAR DE JEFES - TRILOGIA]§r");
    form.body(
      `§7Altar: ${altarLine}\n` +
      `§7Estado: ${statusLine}\n\n` +
      `§fConsulta los rituales y recompensas Miticas de los 3 Jefes:`
    );
    form.button("§4[Nivel 1: Caballero Carmesi]", "textures/items/iron_sword");
    form.button("§5[Nivel 2: Guardian del Abismo]", "textures/items/amethyst_shard");
    form.button("§a[Nivel 3: Emperador Esmeralda]", "textures/items/nether_star");
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");

    const back = () => openBossesInfoMenu(player, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection >= 0 && res.selection <= 2) {
        openBossTierDetailMenu(player, res.selection + 1, back);
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}

function openBossTierDetailMenu(player, tier, goBack) {
  const cfg = BOSS_TIERS[tier];
  const form = new ActionFormData();
  form.title(`${cfg.chatColor}[NIVEL ${tier}: ${cfg.shortName}]§r`);
  form.body(
    `§fVida total: §c${cfg.maxHp} HP\n\n` +
    `§e[RITUAL DE INVOCACION]§r\n§f${cfg.ritualDesc}\n\n` +
    `§a[PREMIOS Y RELIQUIAS MITICAS]§r\n§f${cfg.lootSummary}`
  );
  form.button("§7[Volver]", "textures/items/arrow");
  showFormSafely(player, form).then(() => {
    if (typeof goBack === "function") goBack();
  });
}

export function openAdminBossesMenu(player, callbacks, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const altar = getSavedAltar();
    const remMs = getCooldownRemainingMs();

    const form = new ActionFormData();
    form.title("§4[JEFES CUSTOM / ALTAR]§r");
    form.body(
      `§7Altar: ${altar ? `§aX:${altar.x}, Y:${altar.y}, Z:${altar.z}` : "§cSin fijar"}\n` +
      `§7Cooldown: ${remMs > 0 ? `§e${formatRemaining(remMs)}` : "§aListo"}\n` +
      `§7Jefe activo: ${activeBoss ? `§c${activeBoss.cfg.name} (${activeBoss.hp} HP)` : "§7Ninguno"}`
    );

    const actions = [];
    form.button("§a[Fijar Altar (Mirar Lodestone)]", "textures/items/compass_item");
    actions.push("set_altar");
    form.button("§4[Invocar Nivel 1 (Admin)]", "textures/items/iron_sword");
    actions.push("spawn_1");
    form.button("§5[Invocar Nivel 2 (Admin)]", "textures/items/amethyst_shard");
    actions.push("spawn_2");
    form.button("§a[Invocar Nivel 3 (Admin)]", "textures/items/nether_star");
    actions.push("spawn_3");
    form.button("§b[Reiniciar Cooldown Semanal]", "textures/items/clock_item");
    actions.push("reset_cd");
    if (activeBoss) {
      form.button("§c[Cancelar Jefe Activo]", "textures/blocks/barrier");
      actions.push("cancel");
    }
    form.button("§7[Volver]", "textures/items/arrow");
    actions.push("back");

    const back = () => openAdminBossesMenu(player, callbacks, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];

      if (act === "set_altar") {
        try {
          const hit = player.getBlockFromViewDirection({ maxDistance: 8 });
          const blk = hit?.block;
          if (!blk || blk.typeId !== "minecraft:lodestone") {
            player.sendMessage("§c[ALTAR] Mira directamente a un bloque de Piedra Iman (lodestone) a max 8 bloques.");
          } else {
            const loc = {
              dimId: blk.dimension.id,
              x: Math.floor(blk.location.x),
              y: Math.floor(blk.location.y),
              z: Math.floor(blk.location.z)
            };
            world.setDynamicProperty(ALTAR_PROP, JSON.stringify(loc));
            player.sendMessage(`§a[ALTAR] Altar de Jefes fijado en X:${loc.x}, Y:${loc.y}, Z:${loc.z}!`);
          }
        } catch (e) {}
        back();
      } else if (act === "spawn_1" || act === "spawn_2" || act === "spawn_3") {
        const tier = Number(act.split("_")[1]);
        if (!altar) {
          player.sendMessage("§c[ALTAR] Primero fija el Altar mirando un Lodestone.");
        } else if (isBossActive()) {
          player.sendMessage("§c[ALTAR] Ya hay un Jefe activo o invocandose.");
        } else {
          try {
            const dim = world.getDimension(altar.dimId);
            beginSummonCeremony(dim, altar, tier, `${player.name} (Admin)`);
          } catch (e) {}
        }
        back();
      } else if (act === "reset_cd") {
        world.setDynamicProperty(COOLDOWN_TS_PROP, 0);
        player.sendMessage("§a[ALTAR] Cooldown semanal reiniciado.");
        back();
      } else if (act === "cancel" && activeBoss) {
        try {
          const ent = world.getEntity(activeBoss.entityId);
          if (ent && ent.isValid()) ent.kill();
        } catch (e) {}
        clearBossMinions(activeBoss);
        activeBoss = null;
        world.sendMessage("§e[ALTAR] El Jefe activo fue cancelado por administracion.");
        back();
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}
