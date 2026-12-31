import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";

// ============================================================
// VILLA ESMERALDA - ESCRIBANO REAL & MINISTRO DEL REINO (HUD UI)
// Clean Mojang text, [ ] brackets, vanilla icons, ZERO emojis.
// ============================================================

const pendingFormTokens = new Map();

/**
 * Safely opens a Bedrock ActionFormData, automatically retrying when
 * the client reports "UserBusy" (e.g. closing a native NPC dialog).
 */
export async function showFormSafely(player, form, maxAttempts = 30) {
  if (!player || !player.isValid()) return null;
  const token = (pendingFormTokens.get(player.id) ?? 0) + 1;
  pendingFormTokens.set(player.id, token);

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (!player || !player.isValid()) return null;
    if (pendingFormTokens.get(player.id) !== token) return null;
    try {
      const res = await form.show(player);
      if (res.cancelationReason === "UserBusy") {
        await new Promise((resolve) => system.runTimeout(resolve, 4));
        continue;
      }
      return res;
    } catch (e) {
      return null;
    }
  }
  return null;
}

const URGENT_REQUEST_POOL = [
  { typeId: "minecraft:iron_block", label: "Bloques de Hierro", qty: 32, emBlocks: 128, diamonds: 64, xp: 85 },
  { typeId: "minecraft:copper_block", label: "Bloques de Cobre", qty: 64, emBlocks: 96, diamonds: 32, xp: 65 },
  { typeId: "minecraft:gold_block", label: "Bloques de Oro", qty: 32, emBlocks: 192, diamondBlocks: 16, netherite: 4, xp: 100 },
  { typeId: "minecraft:coal_block", label: "Bloques de Carbon", qty: 32, emBlocks: 64, diamonds: 24, xp: 55 },
  { typeId: "minecraft:lapis_block", label: "Bloques de Lapislazuli", qty: 32, emBlocks: 128, diamonds: 64, xp: 80 },
  { typeId: "minecraft:redstone_block", label: "Bloques de Redstone", qty: 32, emBlocks: 128, diamonds: 48, xp: 75 },
  { typeId: "minecraft:hay_block", label: "Bloques de Heno", qty: 64, emBlocks: 48, diamonds: 16, xp: 45 },
  { typeId: "minecraft:quartz_block", label: "Bloques de Cuarzo", qty: 48, emBlocks: 128, diamonds: 64, netherite: 4, xp: 85 },
  { typeId: "minecraft:obsidian", label: "Obsidiana", qty: 32, emBlocks: 64, netherite: 4, xp: 60 },
  { typeId: "minecraft:oak_log", label: "Troncos de Roble", qty: 64, emBlocks: 48, xp: 45 }
];

const REHAB_DIAMOND_BLOCKS = 128; // 2 stacks
const REHAB_NETHERITE_BLOCKS = 5;

function formatUrgentRewardText(req, mult = 1) {
  const parts = [];
  if (req.emBlocks) parts.push(`${req.emBlocks * mult} Bl. Esmeralda`);
  if (req.em) parts.push(`${req.em * mult} Esmeraldas`);
  if (req.diamondBlocks) parts.push(`${req.diamondBlocks * mult} Bl. Diamante`);
  if (req.diamonds) parts.push(`${req.diamonds * mult} Diamantes`);
  if (req.netherite) parts.push(`${req.netherite * mult} Lingotes Netherita`);
  if (req.xp) parts.push(`${req.xp * mult}L XP`);
  return parts.join(" + ");
}

function giveItemCountSafe(player, typeId, amount) {
  let rem = Math.max(0, Math.floor(amount));
  if (rem <= 0) return;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    while (rem > 0) {
      const take = Math.min(64, rem);
      const stack = new ItemStack(typeId, take);
      const left = inv ? inv.addItem(stack) : stack;
      if (left) {
        try { player.dimension.spawnItem(left, player.location); } catch (e) {}
      }
      rem -= take;
    }
  } catch (e) {}
}

const HALL_CATEGORIES = [
  { objId: "BloquesPicados", label: "Mineria (Bloques)", icon: "textures/items/iron_pickaxe" },
  { objId: "MobsKilled", label: "Caza de Mobs", icon: "textures/items/iron_sword" },
  { objId: "PvPKills", label: "Duelos PvP", icon: "textures/items/diamond_sword" },
  { objId: "GranjaTotal", label: "Granja y Tala", icon: "textures/items/wheat" },
  { objId: "BossesKilled", label: "Jefes Supremos", icon: "textures/items/nether_star" }
];

function makeBar(current, target, width = 10) {
  const safeTarget = target > 0 ? target : 1;
  const ratio = Math.max(0, Math.min(1, current / safeTarget));
  const filled = Math.round(ratio * width);
  return `§a[${"|".repeat(filled)}§8${"-".repeat(width - filled)}§a]§r`;
}

function isAfkIgnored(player) {
  try {
    return (
      player.hasTag("ignorar_escribano") ||
      player.hasTag("ignorar_sistema") ||
      player.hasTag("ignorar_escribano_temp")
    );
  } catch (e) {
    return false;
  }
}

export function toggleAfkEscribano(player) {
  try {
    if (!player || !player.isValid()) return false;
    if (isAfkIgnored(player)) {
      player.removeTag("ignorar_escribano");
      player.removeTag("ignorar_sistema");
      player.removeTag("ignorar_escribano_temp");
      player.sendMessage("§a[ESCRIBANO] Modo Granja AFK DESACTIVADO. Tus misiones y estadisticas vuelven a contar.");
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
      return false;
    } else {
      player.addTag("ignorar_escribano");
      player.sendMessage("§e[ESCRIBANO] Modo Granja AFK ACTIVADO. Tus contadores quedan en pausa mientras usas granjas.");
      try { player.playSound("random.fizz", { volume: 0.9, pitch: 1.0 }); } catch (e) {}
      return true;
    }
  } catch (e) {
    return false;
  }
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
      if (isPlainItem(item, typeId)) {
        total += item.amount;
      }
    }
  } catch (e) {}
  return total;
}

function removePlainItem(player, typeId, amount) {
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return false;
    if (countPlainItem(player, typeId) < amount) return false;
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

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

export function getUrgentRequestState() {
  const now = Date.now();
  const cycle = Math.floor(now / TWO_HOURS_MS);
  const req = URGENT_REQUEST_POOL[cycle % URGENT_REQUEST_POOL.length];
  const claimed = world.getDynamicProperty("urgent_req_claimed_cycle") === cycle;
  const winner = claimed ? String(world.getDynamicProperty("urgent_req_winner") || "Jugador") : "";
  const msLeft = TWO_HOURS_MS - (now % TWO_HOURS_MS);
  const minsLeft = Math.max(1, Math.ceil(msLeft / 60000));
  const hrs = Math.floor(minsLeft / 60);
  const mins = minsLeft % 60;
  const timeLeftText = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  return { cycle, req, claimed, winner, minsLeft, timeLeftText, day: Math.max(0, world.getDay()) };
}

// ============================================================
// BOVEDA DEL MINISTRO (Physical Vault Chests / Barrels)
// Stores up to 12 registered containers for Urgent Request items.
// ============================================================

const VAULT_CHESTS_KEY = "ministro_vault_chests";
const MAX_VAULT_CHESTS = 12;
const VAULT_ZONE_KEY = "ministro_vault_zone";
const VAULT_CORNER_A_KEY = "ministro_vault_corner_a";
const MAX_ZONE_XZ = 32;
const MAX_ZONE_Y = 16;
const MAX_ZONE_VOLUME = 16384;
const VAULT_CONTAINER_TYPES = new Set([
  "minecraft:chest",
  "minecraft:trapped_chest"
]);
const PRISON_STONE_ORIGIN = { dim: "minecraft:overworld", x: 1551, y: 67, z: -992 };
const PRISON_CHESTS_ORIGIN_PROP = "villa_prison_chests_origin";

let vaultChestsCache = null;
let vaultZoneCache = undefined;

export function getVaultZone() {
  if (vaultZoneCache !== undefined) return vaultZoneCache;
  try {
    const raw = world.getDynamicProperty(VAULT_ZONE_KEY);
    if (!raw || typeof raw !== "string") {
      vaultZoneCache = null;
      return null;
    }
    const z = JSON.parse(raw);
    if (
      !z ||
      typeof z.dim !== "string" ||
      typeof z.x1 !== "number" ||
      typeof z.y1 !== "number" ||
      typeof z.z1 !== "number" ||
      typeof z.x2 !== "number" ||
      typeof z.y2 !== "number" ||
      typeof z.z2 !== "number"
    ) {
      vaultZoneCache = null;
      return null;
    }
    vaultZoneCache = z;
    return z;
  } catch (e) {
    vaultZoneCache = null;
    return null;
  }
}

export function getVaultCornerA() {
  try {
    const raw = world.getDynamicProperty(VAULT_CORNER_A_KEY);
    if (!raw || typeof raw !== "string") return null;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj.x !== "number" || typeof obj.y !== "number" || typeof obj.z !== "number") return null;
    return obj;
  } catch (e) {
    return null;
  }
}

export function setVaultCornerAFromPlayer(player) {
  try {
    if (!player || !player.isValid()) return { ok: false, reason: "Jugador invalido." };
    const loc = {
      dim: player.dimension.id,
      x: Math.floor(player.location.x),
      y: Math.floor(player.location.y),
      z: Math.floor(player.location.z)
    };
    world.setDynamicProperty(VAULT_CORNER_A_KEY, JSON.stringify(loc));
    return { ok: true, loc };
  } catch (e) {
    return { ok: false, reason: "No se pudo guardar Esquina A." };
  }
}

function scanZoneContainers(dim, zone) {
  const found = [];
  for (let x = zone.x1; x <= zone.x2; x++) {
    for (let z = zone.z1; z <= zone.z2; z++) {
      for (let y = zone.y1; y <= zone.y2; y++) {
        try {
          const blk = dim.getBlock({ x, y, z });
          if (!blk || !VAULT_CONTAINER_TYPES.has(blk.typeId)) continue;
          const container = blk.getComponent("minecraft:inventory")?.container;
          if (!container) continue;
          found.push({ container });
        } catch (e) {
          // Chunk unloaded or inaccessible
        }
      }
    }
  }
  return found;
}

export function setVaultCornerBFromPlayer(player) {
  try {
    if (!player || !player.isValid()) return { ok: false, reason: "Jugador invalido." };
    const cornerA = getVaultCornerA();
    if (!cornerA) {
      return { ok: false, reason: "Primero marca la [Esquina A] en la otra punta de tu Boveda." };
    }
    const dimId = player.dimension.id;
    if (cornerA.dim !== dimId) {
      return { ok: false, reason: "Esquina A y Esquina B deben estar en la misma dimension." };
    }
    const bx = Math.floor(player.location.x);
    const by = Math.floor(player.location.y);
    const bz = Math.floor(player.location.z);

    const x1 = Math.min(cornerA.x, bx);
    const x2 = Math.max(cornerA.x, bx);
    const y1 = Math.min(cornerA.y, by);
    const y2 = Math.max(cornerA.y, by);
    const z1 = Math.min(cornerA.z, bz);
    const z2 = Math.max(cornerA.z, bz);

    const width = x2 - x1 + 1;
    const height = y2 - y1 + 1;
    const depth = z2 - z1 + 1;
    if (width > MAX_ZONE_XZ || depth > MAX_ZONE_XZ) {
      return { ok: false, reason: `Zona demasiado ancha (${width}x${depth}). Maximo ${MAX_ZONE_XZ}x${MAX_ZONE_XZ}.` };
    }
    if (height > MAX_ZONE_Y) {
      return { ok: false, reason: `Zona demasiado alta (${height} bloques). Maximo ${MAX_ZONE_Y}.` };
    }
    if (width * height * depth > MAX_ZONE_VOLUME) {
      return { ok: false, reason: `Volumen excesivo (${width * height * depth}). Maximo ${MAX_ZONE_VOLUME} bloques.` };
    }

    const zone = { dim: dimId, x1, y1, z1, x2, y2, z2 };
    world.setDynamicProperty(VAULT_ZONE_KEY, JSON.stringify(zone));
    world.setDynamicProperty(VAULT_CORNER_A_KEY, undefined);
    vaultZoneCache = zone;

    const containers = scanZoneContainers(player.dimension, zone);
    return { ok: true, zone, containerCount: containers.length, dims: `${width}x${height}x${depth}` };
  } catch (e) {
    return { ok: false, reason: "No se pudo guardar la Zona de Boveda." };
  }
}

export function clearVaultZone() {
  try {
    world.setDynamicProperty(VAULT_ZONE_KEY, undefined);
    world.setDynamicProperty(VAULT_CORNER_A_KEY, undefined);
    vaultZoneCache = null;
    return true;
  } catch (e) {
    return false;
  }
}

export function isInVaultZone(dimId, bx, by, bz) {
  const zone = getVaultZone();
  if (!zone || zone.dim !== dimId) return false;
  return (
    bx >= zone.x1 && bx <= zone.x2 &&
    by >= zone.y1 && by <= zone.y2 &&
    bz >= zone.z1 && bz <= zone.z2
  );
}

export function getVaultChests() {
  if (Array.isArray(vaultChestsCache)) return vaultChestsCache;
  try {
    const raw = world.getDynamicProperty(VAULT_CHESTS_KEY);
    if (!raw || typeof raw !== "string") {
      vaultChestsCache = [];
      return vaultChestsCache;
    }
    const parsed = JSON.parse(raw);
    vaultChestsCache = Array.isArray(parsed) ? parsed : [];
    return vaultChestsCache;
  } catch (e) {
    vaultChestsCache = [];
    return vaultChestsCache;
  }
}

function saveVaultChests(list) {
  try {
    vaultChestsCache = list;
    world.setDynamicProperty(VAULT_CHESTS_KEY, JSON.stringify(list));
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Returns true if the block is inside the 3D Vault Zone (A -> B)
 * OR is a registered Boveda del Ministro chest/barrel (or its double-chest half).
 */
export function isVaultChestAt(dimId, bx, by, bz, blockTypeId = "") {
  if (isInVaultZone(dimId, bx, by, bz)) return true;
  const list = getVaultChests();
  if (list.length === 0) return false;
  const checkDouble = !blockTypeId || blockTypeId === "minecraft:chest" || blockTypeId === "minecraft:trapped_chest";
  for (const c of list) {
    if (c.dim !== dimId || c.y !== by) continue;
    const dist = Math.abs(c.x - bx) + Math.abs(c.z - bz);
    if (dist === 0) return true;
    if (checkDouble && dist === 1) return true;
  }
  return false;
}

export function addVaultChestFromLook(player) {
  try {
    if (!player || !player.isValid()) return { ok: false, reason: "Jugador invalido." };
    const hit = player.getBlockFromViewDirection({ maxDistance: 6 });
    const block = hit?.block;
    if (!block) return { ok: false, reason: "Mira directamente a un cofre o barril (max 6 bloques)." };
    const inv = block.getComponent("minecraft:inventory")?.container;
    if (!inv) return { ok: false, reason: `El bloque (${block.typeId}) no es un cofre ni barril.` };

    const list = getVaultChests();
    if (list.length >= MAX_VAULT_CHESTS) {
      return { ok: false, reason: `Limite alcanzado (${MAX_VAULT_CHESTS}/${MAX_VAULT_CHESTS} cofres).` };
    }
    const loc = {
      x: Math.floor(block.location.x),
      y: Math.floor(block.location.y),
      z: Math.floor(block.location.z),
      dim: block.dimension.id
    };
    const dup = list.some((c) => c.x === loc.x && c.y === loc.y && c.z === loc.z && c.dim === loc.dim);
    if (dup) return { ok: false, reason: "Ese cofre o barril ya esta registrado en la Boveda." };

    list.push(loc);
    saveVaultChests(list);
    return { ok: true, loc };
  } catch (e) {
    return { ok: false, reason: "No se pudo registrar el cofre." };
  }
}

export function removeVaultChestAt(index) {
  try {
    const list = getVaultChests();
    if (index < 0 || index >= list.length) return false;
    list.splice(index, 1);
    return saveVaultChests(list);
  } catch (e) {
    return false;
  }
}

function containerHasItemType(container, typeId) {
  try {
    for (let i = 0; i < container.size; i++) {
      const item = container.getItem(i);
      if (item && item.typeId === typeId) return true;
    }
  } catch (e) {}
  return false;
}

function insertIntoContainer(container, typeId, remaining) {
  let rem = remaining;
  try {
    while (rem > 0) {
      const take = Math.min(64, rem);
      const leftover = container.addItem(new ItemStack(typeId, take));
      const inserted = take - (leftover ? leftover.amount : 0);
      if (inserted <= 0) break;
      rem -= inserted;
    }
  } catch (e) {}
  return rem;
}

function depositIntoZoneLoaded(zone, typeId, qty) {
  let remaining = qty;
  let usedFilter = false;
  let containers = [];
  try {
    const dim = world.getDimension(zone.dim);
    containers = scanZoneContainers(dim, zone);
  } catch (e) {
    return { deposited: 0, overflow: qty, chestsCount: 0, usedFilter: false };
  }

  // Pass 1 (Auto-Filter): prioritize containers that already contain a sample of this item
  for (const entry of containers) {
    if (remaining <= 0) break;
    if (!containerHasItemType(entry.container, typeId)) continue;
    const nextRem = insertIntoContainer(entry.container, typeId, remaining);
    if (nextRem < remaining) {
      usedFilter = true;
      remaining = nextRem;
    }
  }

  // Pass 2 (Fallback): place remainder in any container with free space
  if (remaining > 0) {
    for (const entry of containers) {
      if (remaining <= 0) break;
      remaining = insertIntoContainer(entry.container, typeId, remaining);
    }
  }

  return { deposited: qty - remaining, overflow: remaining, chestsCount: containers.length, usedFilter };
}

function depositIntoManualLoaded(list, typeId, qty) {
  let remaining = qty;
  for (const entry of list) {
    if (remaining <= 0) break;
    try {
      const dim = world.getDimension(entry.dim);
      const block = dim.getBlock({ x: entry.x, y: entry.y, z: entry.z });
      const container = block?.getComponent("minecraft:inventory")?.container;
      if (!container) continue;
      remaining = insertIntoContainer(container, typeId, remaining);
    } catch (e) {}
  }
  return { deposited: qty - remaining, overflow: remaining, chestsCount: list.length };
}

export function depositToVault(typeId, qty) {
  const zone = getVaultZone();
  const list = getVaultChests();
  if (!zone && list.length === 0) {
    return { deposited: 0, overflow: qty, chestsCount: 0, usedFilter: false };
  }
  let remaining = qty;
  let usedFilter = false;
  let chestsCount = 0;

  if (zone) {
    const zRes = depositIntoZoneLoaded(zone, typeId, remaining);
    remaining = zRes.overflow;
    chestsCount += zRes.chestsCount;
    usedFilter = usedFilter || zRes.usedFilter;
  }
  if (remaining > 0 && list.length > 0) {
    const mRes = depositIntoManualLoaded(list, typeId, remaining);
    remaining = mRes.overflow;
    chestsCount += mRes.chestsCount;
  }
  return { deposited: qty - remaining, overflow: remaining, chestsCount, usedFilter };
}

/**
 * Deposits Urgent Request materials anywhere in the world (3D Vault Zone
 * with 2-pass sample-item auto-filter, plus optional manual chests), briefly
 * creating a temporary tickingarea (<1s) if the Bank is currently unloaded.
 */
export async function depositToVaultAsync(typeId, qty) {
  const zone = getVaultZone();
  const list = getVaultChests();
  if (!zone && list.length === 0) {
    return { deposited: 0, overflow: qty, chestsCount: 0, usedFilter: false, remoteLoaded: false };
  }

  // Fast path: already loaded
  const fast = depositToVault(typeId, qty);
  if (fast.overflow === 0) {
    return { ...fast, remoteLoaded: false };
  }

  let remaining = fast.overflow;
  let usedFilter = fast.usedFilter;
  let chestsCount = fast.chestsCount;
  let remoteLoaded = false;

  // 1. Remote-load Vault Zone (A -> B) if needed
  if (zone && remaining > 0) {
    let dim = null;
    try {
      dim = world.getDimension(zone.dim);
      remoteLoaded = true;
      await dim.runCommandAsync("tickingarea remove villa_vault_tmp").catch(() => {});
      await dim
        .runCommandAsync(
          `tickingarea add ${zone.x1} ${zone.y1} ${zone.z1} ${zone.x2} ${zone.y2} ${zone.z2} villa_vault_tmp`
        )
        .catch(() => {});
      await new Promise((resolve) => system.runTimeout(resolve, 15));

      const zRes = depositIntoZoneLoaded(zone, typeId, remaining);
      remaining = zRes.overflow;
      chestsCount = Math.max(chestsCount, zRes.chestsCount);
      usedFilter = usedFilter || zRes.usedFilter;
    } catch (e) {
    } finally {
      if (dim) {
        dim.runCommandAsync("tickingarea remove villa_vault_tmp").catch(() => {});
      }
    }
  }

  // 2. Remote-load manual chests if remainder persists
  if (list.length > 0 && remaining > 0) {
    const seenAreas = new Set();
    const areas = [];
    for (const entry of list) {
      const key = `${entry.dim}:${Math.floor(entry.x / 32)}:${Math.floor(entry.z / 32)}`;
      if (!seenAreas.has(key)) {
        seenAreas.add(key);
        areas.push(entry);
      }
    }

    for (const area of areas) {
      if (remaining <= 0) break;
      let dim = null;
      try {
        dim = world.getDimension(area.dim);
        remoteLoaded = true;
        await dim.runCommandAsync("tickingarea remove villa_vault_tmp").catch(() => {});
        await dim
          .runCommandAsync(`tickingarea add circle ${area.x} ${area.y} ${area.z} 2 villa_vault_tmp`)
          .catch(() => {});
        await new Promise((resolve) => system.runTimeout(resolve, 15));

        const subset = list.filter((e) => e.dim === area.dim);
        const mRes = depositIntoManualLoaded(subset, typeId, remaining);
        remaining = mRes.overflow;
      } catch (e) {
      } finally {
        if (dim) {
          dim.runCommandAsync("tickingarea remove villa_vault_tmp").catch(() => {});
        }
      }
    }
  }

  return { deposited: qty - remaining, overflow: remaining, chestsCount, usedFilter, remoteLoaded };
}

export function getPrisonChestsOrigin() {
  try {
    const raw = world.getDynamicProperty(PRISON_CHESTS_ORIGIN_PROP);
    if (raw && typeof raw === "string") {
      const obj = JSON.parse(raw);
      if (obj && typeof obj.x === "number" && typeof obj.y === "number" && typeof obj.z === "number") {
        return obj;
      }
    }
  } catch (e) {}
  return PRISON_STONE_ORIGIN;
}

export function setPrisonChestsOriginFromPlayer(player) {
  try {
    if (!player || !player.isValid()) return { ok: false, reason: "Jugador invalido." };
    const loc = {
      dim: player.dimension.id,
      x: Math.floor(player.location.x),
      y: Math.floor(player.location.y),
      z: Math.floor(player.location.z)
    };
    world.setDynamicProperty(PRISON_CHESTS_ORIGIN_PROP, JSON.stringify(loc));
    return { ok: true, loc };
  } catch (e) {
    return { ok: false, reason: "No se pudo guardar el origen de cofres de prision." };
  }
}

function addItemsBackToContainers(dim, coordsList, typeId, amount) {
  let rem = amount;
  for (const c of coordsList) {
    if (rem <= 0) break;
    try {
      const blk = dim.getBlock({ x: c.x, y: c.y, z: c.z });
      const inv = blk?.getComponent("minecraft:inventory")?.container;
      if (!inv) continue;
      rem = insertIntoContainer(inv, typeId, rem);
    } catch (e) {}
  }
  return rem;
}

/**
 * Extracts plain stone & cobblestone from Prison chests around PRISON_STONE_ORIGIN
 * (or custom admin origin) and deposits them straight into the Vault Zone (auto-filtered).
 * Any overflow is safely restored back into the Prison chests so zero items are lost.
 */
export async function transferPrisonStoneToVaultAsync(admin = null, sendDiscordEvent = null) {
  const zone = getVaultZone();
  const manual = getVaultChests();
  if (!zone && manual.length === 0) {
    const msg = "§c[BOVEDA] No hay Zona de Boveda (A -> B) ni cofres registrados.";
    if (admin && admin.isValid()) admin.sendMessage(msg);
    return { ok: false, stoneMoved: 0, cobbleMoved: 0, reason: "No hay Boveda configurada." };
  }

  const origin = getPrisonChestsOrigin();
  const sourceCoords = [];
  let stoneTotal = 0;
  let cobbleTotal = 0;
  let dim = null;

  try {
    dim = world.getDimension(origin.dim || "minecraft:overworld");
    await dim.runCommandAsync("tickingarea remove villa_prison_tmp").catch(() => {});
    await dim
      .runCommandAsync(`tickingarea add circle ${origin.x} ${origin.y} ${origin.z} 2 villa_prison_tmp`)
      .catch(() => {});
    await new Promise((resolve) => system.runTimeout(resolve, 15));

    const containerTypes = new Set([
      "minecraft:chest",
      "minecraft:trapped_chest",
      "minecraft:barrel",
      "minecraft:hopper"
    ]);
    for (let dx = -6; dx <= 6; dx++) {
      for (let dz = -6; dz <= 6; dz++) {
        for (let dy = -10; dy <= 3; dy++) {
          const x = origin.x + dx;
          const y = origin.y + dy;
          const z = origin.z + dz;
          try {
            const blk = dim.getBlock({ x, y, z });
            if (!blk || !containerTypes.has(blk.typeId)) continue;
            const inv = blk.getComponent("minecraft:inventory")?.container;
            if (!inv) continue;
            sourceCoords.push({ x, y, z });
            for (let i = 0; i < inv.size; i++) {
              const item = inv.getItem(i);
              if (!item) continue;
              if (isPlainItem(item, "minecraft:stone")) {
                stoneTotal += item.amount;
                inv.setItem(i, undefined);
              } else if (isPlainItem(item, "minecraft:cobblestone")) {
                cobbleTotal += item.amount;
                inv.setItem(i, undefined);
              }
            }
          } catch (e) {}
        }
      }
    }
  } catch (e) {
    if (admin && admin.isValid()) admin.sendMessage("§c[BOVEDA] Error leyendo los cofres de la Prision.");
    return { ok: false, stoneMoved: 0, cobbleMoved: 0, reason: "Error de lectura" };
  } finally {
    if (dim) {
      dim.runCommandAsync("tickingarea remove villa_prison_tmp").catch(() => {});
    }
  }

  if (stoneTotal === 0 && cobbleTotal === 0) {
    if (admin && admin.isValid()) {
      admin.sendMessage("§e[BOVEDA] No se encontro piedra ni adoquin en los cofres de la Prision.");
    }
    return { ok: true, stoneMoved: 0, cobbleMoved: 0 };
  }

  let stoneOverflow = 0;
  let cobbleOverflow = 0;
  if (stoneTotal > 0) {
    const r = await depositToVaultAsync("minecraft:stone", stoneTotal);
    stoneOverflow = r.overflow;
  }
  if (cobbleTotal > 0) {
    const r = await depositToVaultAsync("minecraft:cobblestone", cobbleTotal);
    cobbleOverflow = r.overflow;
  }

  // Safely restore overflow back into Prison chests
  if (stoneOverflow > 0 || cobbleOverflow > 0) {
    try {
      dim = world.getDimension(origin.dim || "minecraft:overworld");
      await dim.runCommandAsync("tickingarea remove villa_prison_tmp").catch(() => {});
      await dim
        .runCommandAsync(`tickingarea add circle ${origin.x} ${origin.y} ${origin.z} 2 villa_prison_tmp`)
        .catch(() => {});
      await new Promise((resolve) => system.runTimeout(resolve, 15));
      if (stoneOverflow > 0) addItemsBackToContainers(dim, sourceCoords, "minecraft:stone", stoneOverflow);
      if (cobbleOverflow > 0) addItemsBackToContainers(dim, sourceCoords, "minecraft:cobblestone", cobbleOverflow);
    } catch (e) {
    } finally {
      if (dim) dim.runCommandAsync("tickingarea remove villa_prison_tmp").catch(() => {});
    }
  }

  const stoneMoved = stoneTotal - stoneOverflow;
  const cobbleMoved = cobbleTotal - cobbleOverflow;
  const summary =
    `§a[BOVEDA] Piedra de Prision transferida: §f${stoneMoved} Piedra §7+ §f${cobbleMoved} Adoquines` +
    (stoneOverflow + cobbleOverflow > 0
      ? ` §e(Sobro y regreso a Prision: ${stoneOverflow + cobbleOverflow})`
      : "");

  if (admin && admin.isValid()) {
    admin.sendMessage(summary);
    try { admin.playSound("random.orb", { volume: 1.0, pitch: 1.25 }); } catch (e) {}
  }
  if (typeof sendDiscordEvent === "function" && (stoneMoved > 0 || cobbleMoved > 0)) {
    sendDiscordEvent(
      "staff",
      "Piedra de Prision Enviada a la Boveda",
      `**Origen:** ${admin ? admin.name : "Liberacion Automatica"}\n**Piedra:** ${stoneMoved}\n**Adoquines:** ${cobbleMoved}\n**Pendiente en Prision:** ${stoneOverflow + cobbleOverflow}`,
      3066993
    );
  }
  return { ok: true, stoneMoved, cobbleMoved, overflow: stoneOverflow + cobbleOverflow };
}

export function checkAndAnnounceUrgentRequest(sendDiscordEvent) {
  try {
    const state = getUrgentRequestState();
    const announced = world.getDynamicProperty("urgent_req_announced_cycle");
    if (announced === state.cycle) return;
    world.setDynamicProperty("urgent_req_announced_cycle", state.cycle);
    // Avoid spamming on first-ever initialization if world already has history?
    // Announce once per real 2-hour cycle.
    const { req, timeLeftText } = state;
    const rewardText = formatUrgentRewardText(req, 1);
    world.sendMessage(
      `\n§6§l===========================================§r\n` +
      `§e§l[ENCARGO URGENTE DEL REINO]§r\n` +
      `§fEl Ministro solicita: §a${req.qty} ${req.label}§r\n` +
      `§fRecompensa: §e${rewardText} §7(Plazo: ${timeLeftText} reales)§r\n` +
      `§7Entrega en el §dMinistro del Reino §7del Spawn. ¡El primero se lo lleva!§r\n` +
      `§6===========================================§r\n`
    );
    if (typeof sendDiscordEvent === "function") {
      sendDiscordEvent(
        "public",
        "Encargo Urgente del Reino",
        `El Ministro solicita **${req.qty} ${req.label}**.\nRecompensa: **${rewardText}** (Plazo: ${timeLeftText} reales).\nEl primero en entregarlo al **Ministro del Reino** en el Spawn gana el premio!`,
        15844367
      );
    }
  } catch (e) {}
}

export function buildWeeklySummaryDescription(ctx) {
  try {
    const lines = [];
    const leaders = [
      { objId: "BloquesPicados", label: "Mineria" },
      { objId: "MobsKilled", label: "Caza de Mobs" },
      { objId: "PvPKills", label: "PvP" },
      { objId: "GranjaTotal", label: "Granja y Tala" },
      { objId: "BossesKilled", label: "Jefes" }
    ];
    lines.push("**Lideres de la Semana (#1):**");
    for (const l of leaders) {
      const top = ctx.getTopPlayer(l.objId);
      if (top && top.score > 0) {
        lines.push(`- ${l.label}: **${top.name}** (${top.score})`);
      } else {
        lines.push(`- ${l.label}: Sin registros aun`);
      }
    }
    const day = world.getDay();
    const contract = ctx.getWeeklyContractConfig(day);
    lines.push("");
    lines.push(`**Contrato Semanal Mitico Activo:** ${contract.title}`);
    lines.push(`Objetivo: ${contract.desc}`);
    const reqState = getUrgentRequestState();
    lines.push("");
    if (reqState.claimed) {
      lines.push(`**Encargo Urgente:** Completado por **${reqState.winner}**`);
    } else {
      lines.push(`**Encargo Urgente Activo:** ${reqState.req.qty} ${reqState.req.label} (${formatUrgentRewardText(reqState.req, 1)})`);
    }
    return lines.join("\n");
  } catch (e) {
    return "Resumen semanal de Villa Esmeralda.";
  }
}

export function openEscribanoMenu(player, ctx) {
  try {
    if (!player || !player.isValid()) return;
    const afkOn = isAfkIgnored(player);
    const rank = ctx.getCitizenRank(player);
    const day = world.getDay();

    const form = new ActionFormData();
    form.title("§6[ESCRIBANO REAL]§r");
    form.body(
      `§fBienvenido, §e${player.name}§f.\n` +
      `§fRango: ${rank}\n` +
      `§fDia del mundo: §e${day}\n` +
      `§fModo Granja AFK: ${afkOn ? "§eACTIVO (Pausado)" : "§aDesactivado (Contando)"}`
    );

    form.button("§e[Misiones Diarias]", "textures/items/book_writable");
    form.button("§b[Mi Perfil y Logros]", "textures/items/paper");
    form.button(
      afkOn ? "§a[Modo Granja AFK: ON -> Apagar]" : "§e[Modo Granja AFK: OFF -> Activar]",
      "textures/items/wheat"
    );
    form.button("§f[Reglas - 10 Mandamientos]", "textures/items/book_normal");
    form.button("§6[Titulos y Parcelas]", "textures/items/name_tag");
    form.button("§b[Museo de Primeros Logros]", "textures/items/nether_star");
    form.button("§c[Cerrar]", "textures/blocks/barrier");

    const back = () => openEscribanoMenu(player, ctx);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        openDailyQuestsMenu(player, ctx, back);
      } else if (res.selection === 1) {
        openProfileMenu(player, ctx, back);
      } else if (res.selection === 2) {
        toggleAfkEscribano(player);
        openEscribanoMenu(player, ctx);
      } else if (res.selection === 3) {
        openRulesMenu(player, ctx, back);
      } else if (res.selection === 4) {
        openTitlesAndClaimsSubmenu(player, ctx, back);
      } else if (res.selection === 5 && typeof ctx.openMuseumMenu === "function") {
        ctx.openMuseumMenu(player, back);
      }
    });
  } catch (e) {}
}

function openTitlesAndClaimsSubmenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const form = new ActionFormData();
    form.title("§6[TITULOS Y PARCELAS]§r");
    form.body("§fElige que deseas administrar:");
    form.button("§6[Selector de Titulos]", "textures/items/name_tag");
    form.button("§a[Mis Parcelas Protegidas]", "textures/items/soul_lantern");
    form.button("§7[Volver]", "textures/items/arrow");

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) ctx.openTitleMenu(player);
      else if (res.selection === 1) ctx.openMyClaimsMenu(player);
      else if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

export function openMinistroMenu(player, ctx) {
  try {
    if (!player || !player.isValid()) return;
    ctx.checkAndUpdateWeeklyContract(player);
    const day = world.getDay();
    const contract = ctx.getWeeklyContractConfig(day);
    const qWDone = Boolean(player.getDynamicProperty("q_weekly_done"));
    const reqState = getUrgentRequestState();
    const doubleOn = ctx.isDoubleEventActive();
    const nieblaStage = ctx.getNieblaStage();

    const reqLine = reqState.claimed
      ? `§7Completado por §f${reqState.winner}`
      : `§e${reqState.req.qty} ${reqState.req.label} §8(${reqState.timeLeftText})`;

    const form = new ActionFormData();
    form.title("§6[MINISTRO DEL REINO]§r");
    form.body(
      `§fSaludos, §e${player.name}§f.\n` +
      `§fContrato: §e${contract.title} ${qWDone ? "§a[Listo]" : "§7[En curso]"}\n` +
      `§fEncargo Urgente: ${reqLine}\n` +
      `§fFestival Doble XP: ${doubleOn ? "§aACTIVO" : "§7Inactivo"}\n` +
      `§fLa Niebla: ${nieblaStage > 0 ? `§cACTIVA (Fase ${nieblaStage})` : "§7Despejado"}`
    );

    form.button("§e[Contrato Semanal Mitico]", "textures/items/gold_ingot");
    form.button("§a[Encargo Urgente del Reino]", "textures/items/emerald");
    form.button("§a[Reto Cooperativo Global]", "textures/items/emerald");
    form.button("§b[Salon de la Fama (Top 5)]", "textures/items/nether_star");
    form.button("§d[Estado del Reino y Eventos]", "textures/items/clock_item");
    form.button("§6[Entregar Pago / Multa al Estado]", "textures/items/gold_ingot");
    form.button("§c[Pagar Fianza / Multa de Tribunal]", "textures/items/iron_sword");
    form.button(
      player.hasTag("tag_borracho")
        ? "§a[Pocion de Rehabilitacion (Curar Borracho)]"
        : "§7[Pocion de Rehabilitacion (No la necesitas)]",
      "textures/items/potion_bottle_drinkable"
    );
    form.button("§c[Cerrar]", "textures/blocks/barrier");

    const back = () => openMinistroMenu(player, ctx);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        openWeeklyContractMenu(player, ctx, back);
      } else if (res.selection === 1) {
        openUrgentRequestMenu(player, ctx, back);
      } else if (res.selection === 2) {
        if (typeof ctx.openCoopGoalMenu === "function") ctx.openCoopGoalMenu(player, back);
      } else if (res.selection === 3) {
        openHallOfFameMenu(player, ctx, back, null);
      } else if (res.selection === 4) {
        openKingdomStatusMenu(player, ctx, back);
      } else if (res.selection === 5) {
        openStateTreasuryPaymentMenu(player, ctx, back);
      } else if (res.selection === 6 && typeof ctx.openTribunalBailMenu === "function") {
        ctx.openTribunalBailMenu(player, back);
      } else if (res.selection === 7) {
        openRehabPotionMenu(player, ctx, back);
      }
    });
  } catch (e) {}
}

function openRehabPotionMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const isBorracho = player.hasTag("tag_borracho");
    const haveDia = countPlainItem(player, "minecraft:diamond_block");
    const haveNeth = countPlainItem(player, "minecraft:netherite_block");

    if (!isBorracho) {
      const cleanForm = new ActionFormData()
        .title("§a[POCION DE REHABILITACION]§r")
        .body(
          "§fActualmente §ano tienes §fel estigma §4[Borracho]§f.\n\n" +
          `§7Costo en caso de necesitarla: §b${REHAB_DIAMOND_BLOCKS} Bl. Diamante (2 stacks) §7+ §5${REHAB_NETHERITE_BLOCKS} Bl. Netherita§7.\n` +
          "§8(Los materiales van directo a la Boveda del Estado.)"
        )
        .button("§7[Volver]", "textures/items/arrow");
      showFormSafely(player, cleanForm).then(() => {
        if (typeof goBack === "function") goBack();
      });
      return;
    }

    const canPay = haveDia >= REHAB_DIAMOND_BLOCKS && haveNeth >= REHAB_NETHERITE_BLOCKS;
    const form = new ActionFormData()
      .title("§a[POCION DE REHABILITACION]§r")
      .body(
        "§fEsta pocion cura al instante tu estigma §4[Borracho]§f, detiene los ataques de Veneno+Wither y reinicia tu contador de alcohol.\n\n" +
        "§eCosto oficial (va directo a la Boveda del Estado):\n" +
        `§f- Bloques de Diamante: ${haveDia >= REHAB_DIAMOND_BLOCKS ? "§a" : "§c"}${haveDia}/${REHAB_DIAMOND_BLOCKS} §7(2 stacks)\n` +
        `§f- Bloques de Netherita: ${haveNeth >= REHAB_NETHERITE_BLOCKS ? "§a" : "§c"}${haveNeth}/${REHAB_NETHERITE_BLOCKS}\n\n` +
        "§8Alternativa: pasar 7 dias reales sin alcohol fuerte."
      );
    if (canPay) {
      form.button("§a[Pagar y Tomar Pocion Ahora]", "textures/items/potion_bottle_drinkable");
    } else {
      form.button("§8[Te faltan materiales]", "textures/items/paper");
    }
    form.button("§7[Volver]", "textures/items/arrow");

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection !== 0) {
        if (typeof goBack === "function") goBack();
        return;
      }
      if (!canPay) {
        player.sendMessage(
          `§c[MINISTRO] Necesitas ${REHAB_DIAMOND_BLOCKS} Bloques de Diamante (2 stacks) y ${REHAB_NETHERITE_BLOCKS} Bloques de Netherita.`
        );
        if (typeof goBack === "function") goBack();
        return;
      }
      if (!removePlainItem(player, "minecraft:diamond_block", REHAB_DIAMOND_BLOCKS)) {
        player.sendMessage("§c[MINISTRO] No tienes suficientes Bloques de Diamante sin renombrar.");
        if (typeof goBack === "function") goBack();
        return;
      }
      if (!removePlainItem(player, "minecraft:netherite_block", REHAB_NETHERITE_BLOCKS)) {
        giveItemCountSafe(player, "minecraft:diamond_block", REHAB_DIAMOND_BLOCKS);
        player.sendMessage("§c[MINISTRO] No tienes suficientes Bloques de Netherita sin renombrar.");
        if (typeof goBack === "function") goBack();
        return;
      }

      depositToVaultAsync("minecraft:diamond_block", REHAB_DIAMOND_BLOCKS).catch(() => {});
      depositToVaultAsync("minecraft:netherite_block", REHAB_NETHERITE_BLOCKS).catch(() => {});

      if (typeof ctx.rehabilitateBorrachoPlayer === "function") {
        ctx.rehabilitateBorrachoPlayer(player);
      } else {
        try { player.removeTag("tag_borracho"); } catch (e) {}
      }

      try {
        player.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.15 });
        for (let i = 0; i < 16; i++) {
          player.dimension.spawnParticle(i % 2 === 0 ? "minecraft:villager_happy" : "minecraft:totem_particle", {
            x: player.location.x + (Math.random() - 0.5) * 1.8,
            y: player.location.y + 0.8 + Math.random() * 1.4,
            z: player.location.z + (Math.random() - 0.5) * 1.8
          });
        }
      } catch (e) {}

      world.sendMessage(
        `§a§l[REHABILITACION OFICIAL!]§r §e${player.name} §fpago la §aPocion de Rehabilitacion §f(2 stacks Bl. Diamante + 5 Bl. Netherita a la Boveda) y se curo de §4[Borracho]§f!`
      );
      if (ctx && typeof ctx.sendDiscordEvent === "function") {
        ctx.sendDiscordEvent(
          "avisos",
          "Pocion de Rehabilitacion Comprada",
          `**Jugador:** ${player.name}\n**Pago enviado a la Boveda:** 128 Bl. Diamante + 5 Bl. Netherita\nEl estigma **[Borracho]** fue eliminado y su contador de alcohol reiniciado.`,
          3066993
        );
      }
      if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

function openStateTreasuryPaymentMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const eq = player.getComponent("equippable");
    const held = eq?.getEquipment("Mainhand");
    if (!held || !held.typeId || held.typeId === "minecraft:clock" || !isPlainItem(held, held.typeId)) {
      const info = new ActionFormData()
        .title("§6[TESORERIA DEL ESTADO]§r")
        .body(
          "§fSostén en tu §emano principal§f el material que deseas entregar al Estado (multa, fianza, reparacion o donacion).\n\n" +
          "§7Ejemplo: Bloques de Esmeralda, Esmeraldas, Diamantes, Piedra, etc.\n" +
          "§8(No se aceptan objetos renombrados, encantados ni Reliquias Miticas.)"
        )
        .button("§7[Volver]", "textures/items/arrow");
      showFormSafely(player, info).then(() => {
        if (typeof goBack === "function") goBack();
      });
      return;
    }

    const typeId = held.typeId;
    const shortName = typeId.replace("minecraft:", "");
    const totalHave = countPlainItem(player, typeId);
    if (totalHave <= 0) {
      if (typeof goBack === "function") goBack();
      return;
    }

    const modal = new ModalFormData()
      .title("§6[PAGO / MULTA AL ESTADO]§r")
      .dropdown(
        `Objeto en mano: ${shortName} (Tienes ${totalHave})`,
        [`Todo (${totalHave})`, "1 Stack (64)", "Cantidad exacta (escribir abajo)"],
        0
      )
      .textField("Cantidad exacta (si elegiste exacta)", "Ej: 64", "64")
      .textField("Motivo del pago", "Ej: Multa camino, Fianza, Donacion", "Pago al Estado");

    showFormSafely(player, modal).then((res) => {
      if (!res || res.canceled || !res.formValues) {
        if (typeof goBack === "function") goBack();
        return;
      }

      const mode = Number(res.formValues[0]) || 0;
      const customQty = parseInt(String(res.formValues[1] ?? "").trim(), 10);
      const reason = String(res.formValues[2] ?? "").trim().slice(0, 80) || "Pago al Estado";

      let qty = totalHave;
      if (mode === 1) qty = Math.min(64, totalHave);
      else if (mode === 2) {
        if (isNaN(customQty) || customQty <= 0) {
          player.sendMessage("§c[TESORERIA] Ingresa una cantidad valida mayor a 0.");
          if (typeof goBack === "function") goBack();
          return;
        }
        qty = Math.min(customQty, totalHave);
      }

      if (!removePlainItem(player, typeId, qty)) {
        player.sendMessage("§c[TESORERIA] No tienes suficiente cantidad de ese objeto.");
        if (typeof goBack === "function") goBack();
        return;
      }

      player.sendMessage(`§e[TESORERIA] Depositando ${qty}x ${shortName} en la Boveda...`);
      depositToVaultAsync(typeId, qty).then((vaultRes) => {
        if (vaultRes.deposited <= 0) {
          player.runCommandAsync(`give @s ${typeId} ${qty}`).catch(() => {});
          player.sendMessage("§c[TESORERIA] La Boveda no esta configurada o esta llena. Se te devolvio todo.");
          if (typeof goBack === "function") goBack();
          return;
        }
        if (vaultRes.overflow > 0) {
          player.runCommandAsync(`give @s ${typeId} ${vaultRes.overflow}`).catch(() => {});
        }
        try { player.playSound("ui.toast.challenge_complete", { volume: 0.9, pitch: 1.1 }); } catch (e) {}
        player.sendMessage(
          `§a[RECIBO OFICIAL] §fEntregaste §e${vaultRes.deposited}x ${shortName} §fal Estado.\n` +
          `§7Motivo: §f${reason}${vaultRes.overflow > 0 ? ` §e(Devuelto por falta de espacio: ${vaultRes.overflow})` : ""}`
        );
        if (ctx && typeof ctx.sendDiscordEvent === "function") {
          ctx.sendDiscordEvent(
            "staff",
            "Pago / Multa Entregado a la Boveda",
            `**Jugador:** ${player.name}\n**Objeto:** ${vaultRes.deposited}x \`${shortName}\`\n**Motivo:** ${reason}\n**Ordenado por Filtro:** ${vaultRes.usedFilter ? "Si" : "Cofre respaldo"}`,
            3066993
          );
        }
        if (typeof goBack === "function") goBack();
      }).catch(() => {
        player.runCommandAsync(`give @s ${typeId} ${qty}`).catch(() => {});
        player.sendMessage("§c[TESORERIA] Error al depositar. Se te devolvieron tus objetos.");
        if (typeof goBack === "function") goBack();
      });
    });
  } catch (e) {}
}

export function openMissionsAndContractHub(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const form = new ActionFormData();
    form.title("§6[MISIONES Y CONTRATO]§r");
    form.body("§fConsulta tu progreso diario o el Contrato Semanal Mitico.\n§7(Para entregar Encargos Urgentes visita al Ministro del Reino en el Spawn.)");
    form.button("§e[Misiones Diarias]", "textures/items/book_writable");
    form.button("§6[Contrato Semanal Mitico]", "textures/items/gold_ingot");
    form.button("§7[Volver]", "textures/items/arrow");

    const back = () => openMissionsAndContractHub(player, ctx, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) openDailyQuestsMenu(player, ctx, back);
      else if (res.selection === 1) openWeeklyContractMenu(player, ctx, back);
      else if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

export function openDailyQuestsMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    try { player.playSound("item.book.page_turn", { volume: 0.9, pitch: 1.0 }); } catch (e) {}
    ctx.checkAndUpdateDailyQuests(player);
    const dailyCfg = ctx.getDailyQuestConfig(world.getDay());
    const mult = ctx.isDoubleEventActive() ? 2 : 1;

    const buildLine = (tag, cfg, cntKey, doneKey) => {
      const cnt = Math.floor(player.getDynamicProperty(cntKey) ?? 0);
      const done = Boolean(player.getDynamicProperty(doneKey));
      if (done) return `${tag} §f${cfg.title}\n  §a[COMPLETADA 100%]`;
      const pct = Math.min(100, Math.floor((cnt / cfg.target) * 100));
      return (
        `${tag} §f${cfg.title}\n` +
        `  ${makeBar(cnt, cfg.target)} §e${pct}% §7(${cnt}/${cfg.target})\n` +
        `  §7Premio: §a+${cfg.em * mult} Em §7| §b+${cfg.xp * mult}L XP`
      );
    };

    const festivalBanner = mult === 2 ? "§6[FESTIVAL DOBLE XP Y ESMERALDAS ACTIVO]\n\n" : "";
    const afkBanner = isAfkIgnored(player) ? "§e[AVISO] Modo Granja AFK activo: no sumas progreso.\n\n" : "";

    const form = new ActionFormData();
    form.title("§6[MISIONES DIARIAS]§r");
    form.body(
      festivalBanner +
      afkBanner +
      buildLine("§e[MINA]", dailyCfg.mine, "q_mine_cnt", "q_mine_done") + "\n\n" +
      buildLine("§c[CAZA]", dailyCfg.hunt, "q_hunt_cnt", "q_hunt_done") + "\n\n" +
      buildLine("§b[RUTA]", dailyCfg.explore, "q_explore_cnt", "q_explore_done") + "\n\n" +
      buildLine("§a[GRANJA]", dailyCfg.farm, "q_farm_cnt", "q_farm_done") + "\n\n" +
      "§8Las misiones rotan automaticamente cada dia in-game."
    );
    if (goBack) {
      form.button("§7[Volver]", "textures/items/arrow");
    } else {
      form.button("§e[Menu Completo del Escribano]", "textures/items/book_writable");
      form.button("§c[Cerrar]", "textures/blocks/barrier");
    }

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (goBack) {
        goBack();
      } else if (res.selection === 0) {
        openEscribanoMenu(player, ctx);
      }
    });
  } catch (e) {}
}

export function openWeeklyContractMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    try { player.playSound("item.book.page_turn", { volume: 0.9, pitch: 1.0 }); } catch (e) {}
    ctx.checkAndUpdateWeeklyContract(player);

    const currentDay = world.getDay();
    const contract = ctx.getWeeklyContractConfig(currentDay);
    const qW = Math.floor(player.getDynamicProperty("q_weekly_cnt") ?? 0);
    const qWDone = Boolean(player.getDynamicProperty("q_weekly_done"));
    const alreadyRewarded = Boolean(player.getDynamicProperty(`reward_contract_${contract.id}`));
    const dayInWeek = (currentDay % 7) + 1;
    const daysLeft = 7 - dayInWeek;
    const pctW = Math.min(100, Math.floor((qW / contract.target) * 100));

    let breakdown = "";
    if (!qWDone && contract.typeCheck === "contract_king") {
      const kw = player.getDynamicProperty("q_king_withers_cnt") ?? 0;
      const kd = player.getDynamicProperty("q_king_dragon_cnt") ?? 0;
      const kdeb = player.getDynamicProperty("q_king_debris_cnt") ?? 0;
      breakdown = `\n§7Desglose: §fWithers ${kw}/2 | Dragon ${kd}/1 | Debris ${kdeb}/50`;
    } else if (!qWDone && contract.typeCheck === "contract_farm") {
      const kc = player.getDynamicProperty("q_farm_crops_cnt") ?? 0;
      const kl = player.getDynamicProperty("q_farm_logs_cnt") ?? 0;
      breakdown = `\n§7Desglose: §fCultivos ${kc}/3000 | Troncos ${kl}/2000`;
    }

    const rewardText = alreadyRewarded
      ? "§eRecompensa Veterana: §f1 Lingote Netherite + 500L XP"
      : contract.id === 7
        ? `§e${contract.relicName} §f+ 512 Bloques Esmeralda + 16 Netherite + 1000L XP`
        : `§e${contract.relicName} §f+ 256 Bloques Esmeralda + 8 Netherite + 500L XP`;

    const form = new ActionFormData();
    form.title("§6[CONTRATO SEMANAL MITICO]§r");
    form.body(
      `§7Semana: Dia ${dayInWeek}/7 (Quedan §c${daysLeft} dias§7)\n\n` +
      `§e${contract.title}\n` +
      `§7Objetivo: §f${contract.desc}\n\n` +
      (qWDone
        ? "§a[CONTRATO COMPLETADO 100%]\n"
        : `${makeBar(qW, contract.target)} §e${pctW}% §7(${qW}/${contract.target})${breakdown}\n`) +
      `\n§fRecompensa:\n${rewardText}`
    );
    if (goBack) {
      form.button("§7[Volver]", "textures/items/arrow");
    } else {
      form.button("§e[Menu Completo del Ministro]", "textures/items/emerald");
      form.button("§c[Cerrar]", "textures/blocks/barrier");
    }

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (goBack) {
        goBack();
      } else if (res.selection === 0) {
        openMinistroMenu(player, ctx);
      }
    });
  } catch (e) {}
}

export function openProfileMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    try { player.playSound("item.book.page_turn", { volume: 0.9, pitch: 1.0 }); } catch (e) {}

    const pvp = ctx.getScore(player, "PvPKills");
    const mobs = ctx.getScore(player, "MobsKilled");
    const bloques = ctx.getScore(player, "BloquesPicados");
    const granja = ctx.getScore(player, "GranjaTotal");
    const bosses = ctx.getScore(player, "BossesKilled");
    const muertes = ctx.getScore(player, "MuertesTotal");
    const streak = ctx.killStreaks.get(player.id) ?? 0;

    const totalKills = pvp + mobs;
    const kd = muertes > 0 ? (totalKills / muertes).toFixed(1) : totalKills > 0 ? "Perfecto" : "0.0";

    const leaderBadges = [];
    if (ctx.getRank(player, "PvPKills") === "#1" && pvp > 0) leaderBadges.push("[Caballero Negro] (#1 PvP)");
    if (ctx.getRank(player, "MobsKilled") === "#1" && mobs > 0) leaderBadges.push("[Cazador Leyenda] (#1 Mobs)");
    if (ctx.getRank(player, "BloquesPicados") === "#1" && bloques > 0) leaderBadges.push("[Maestro Minero] (#1 Mineria)");
    if (ctx.getRank(player, "GranjaTotal") === "#1" && granja > 0) leaderBadges.push("[Maestro Granjero] (#1 Granja)");
    if (ctx.getRank(player, "BossesKilled") === "#1" && bosses > 0) leaderBadges.push("[Matadrakos] (#1 Jefes)");

    const eliteBadges = [];
    if (player.getDynamicProperty("custom_ach_matadrakos") || player.hasTag("tag_matadrakos")) eliteBadges.push("Matadrakos (Ender Dragon)");
    if (player.getDynamicProperty("custom_ach_dios_wither") || player.hasTag("tag_dios_wither")) eliteBadges.push("Dios Wither");
    if (player.getDynamicProperty("custom_ach_rey_poseidon") || player.hasTag("tag_rey_poseidon")) eliteBadges.push("Rey Poseidon");
    if (player.getDynamicProperty("tag_contratista_real") || player.getDynamicProperty("custom_ach_contratista_real")) eliteBadges.push("Contratista Real");
    if (player.getDynamicProperty("reward_lider_granjero") || player.hasTag("tag_lider_granjero")) eliteBadges.push("Lider Granjero (5,000 Granja)");
    // FIXED: reward_50pvpkills (was broken reward_50pvp)
    if (player.getDynamicProperty("reward_50pvpkills") || player.hasTag("tag_rey_guerra")) eliteBadges.push("Rey de la Guerra (50 PvP)");
    if (player.getDynamicProperty("reward_5000bloques") || player.hasTag("tag_leyenda_minera")) eliteBadges.push("Leyenda Minera (5,000 Bloques)");
    if (player.getDynamicProperty("reward_1000mobs") || player.hasTag("tag_asesino_serie")) eliteBadges.push("Asesino en Serie (1,000 Racha)");

    const subBadges = [];
    if (player.getDynamicProperty("custom_ach_nooo_chiquito")) subBadges.push("NOOO el chiquito");
    if (player.getDynamicProperty("custom_ach_lechero") || player.hasTag("tag_lechero")) subBadges.push("Lechero");
    if (player.getDynamicProperty("custom_ach_rey_paja") || player.hasTag("tag_pajizo")) subBadges.push("El rey de la paja");
    if (player.getDynamicProperty("custom_ach_coporero")) subBadges.push("Coporero");
    if (player.getDynamicProperty("custom_ach_canoero")) subBadges.push("Canoero");
    if (player.getDynamicProperty("custom_ach_pecho_duro")) subBadges.push("Pecho duro");
    if (player.getDynamicProperty("custom_ach_dios_palos")) subBadges.push("Dios de los palos");
    if (player.getDynamicProperty("custom_ach_aventurero")) subBadges.push("Aventurero");
    if (player.getDynamicProperty("custom_ach_sixseven")) subBadges.push("SIXSEVEN BRO");
    if (player.getDynamicProperty("custom_ach_warzone")) subBadges.push("WARZONE");

    const nextLines = [];
    if (bloques < 5000) nextLines.push(`  Leyenda Minera: ${bloques}/5000 (${Math.floor((bloques / 5000) * 100)}%)`);
    if (granja < 5000) nextLines.push(`  Lider Granjero: ${granja}/5000 (${Math.floor((granja / 5000) * 100)}%)`);
    if (pvp < 50) nextLines.push(`  Rey de la Guerra: ${pvp}/50 PvP`);
    if (streak < 1000) nextLines.push(`  Asesino en Serie: ${streak}/1000 racha`);

    const body =
      `§fJugador: §e${player.name}\n` +
      `§fRango: ${ctx.getCitizenRank(player)}\n` +
      `§fModo Granja AFK: ${isAfkIgnored(player) ? "§eACTIVO" : "§aInactivo"}\n\n` +
      `§e[ESTADISTICAS GENERALES]§r\n` +
      `  §fMineria: §a${bloques} §8(${ctx.getRank(player, "BloquesPicados")})\n` +
      `  §fGranja y Tala: §a${granja} §8(${ctx.getRank(player, "GranjaTotal")})\n` +
      `  §fMobs: §a${mobs} §8(${ctx.getRank(player, "MobsKilled")})\n` +
      `  §fPvP: §a${pvp} §8(${ctx.getRank(player, "PvPKills")})\n` +
      `  §fJefes: §a${bosses} §8(${ctx.getRank(player, "BossesKilled")})\n` +
      `  §fMuertes: §c${muertes} §7| K/D: §f${kd} §7| Racha: §e${streak}\n\n` +
      (nextLines.length > 0 ? `§b[PROXIMOS HITOS]§r\n${nextLines.join("\n")}\n\n` : "") +
      `§6[LIDERAZGOS #1]§r\n${leaderBadges.length ? leaderBadges.map(b => "  - " + b).join("\n") : "  - Ninguno actualmente"}\n\n` +
      `§a[INSIGNIAS DE ELITE (${eliteBadges.length}/8)]§r\n${eliteBadges.length ? eliteBadges.map(b => "  [x] " + b).join("\n") : "  - Ninguna todavia"}\n\n` +
      `§7[LOGROS SECUNDARIOS (${subBadges.length})]§r\n${subBadges.length ? "  " + subBadges.join(", ") : "  - Ninguno todavia"}`;

    const form = new ActionFormData();
    form.title(`§6[PERFIL: ${player.name}]§r`);
    form.body(body);
    if (goBack) {
      form.button("§7[Volver]", "textures/items/arrow");
    } else {
      form.button("§e[Menu Completo del Escribano]", "textures/items/book_writable");
      form.button("§c[Cerrar]", "textures/blocks/barrier");
    }

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (goBack) {
        goBack();
      } else if (res.selection === 0) {
        openEscribanoMenu(player, ctx);
      }
    });
  } catch (e) {}
}

export function openRulesMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    try { player.playSound("item.book.page_turn", { volume: 0.9, pitch: 1.0 }); } catch (e) {}

    const form = new ActionFormData();
    form.title("§6[10 MANDAMIENTOS DE LA VILLA]§r");
    form.body(
      `§a1. §fProtege tu base con §eFarola de Alma §7(16x16, max 12). Gestiona amigos en Reloj > Parcelas.\n` +
      `§a2. §fNo robes ni rompas nada ajeno, aunque no tenga Farola.\n` +
      `§a3. §fPvP solo con acuerdo previo (Anti-RDM). En eventos oficiales no se pierden items.\n` +
      `§a4. §fCero hacks, X-Ray, Fullbright, Reach o dupes.\n` +
      `§a5. §fAldeanos de granjas y mascotas sagrados. (Wandering Traders nomadas si son libres.)\n` +
      `§a6. §fEn granjas AFK activa §eModo Granja AFK §7(Escribano o Reloj).\n` +
      `§a7. §fNo dejes arboles flotando, tapa crateres y no bloquees caminos o el Spawn.\n` +
      `§a8. §fRespeto y juego limpio: aportar al hosting NO da ventajas in-game ni inmunidad.\n` +
      `§a9. §fTodo deja rastro en §eAAL y Discord #log§f.\n` +
      `§a10. §fReglamento completo en Discord:\n§b${ctx.DISCORD_RULES_LINK}`
    );
    if (goBack) {
      form.button("§7[Volver]", "textures/items/arrow");
    } else {
      form.button("§e[Menu Completo del Escribano]", "textures/items/book_writable");
      form.button("§c[Cerrar]", "textures/blocks/barrier");
    }

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (goBack) {
        goBack();
      } else if (res.selection === 0) {
        openEscribanoMenu(player, ctx);
      }
    });
  } catch (e) {}
}

function getTopList(objId, limit = 5) {
  try {
    const obj = world.scoreboard.getObjective(objId);
    if (!obj) return [];
    const entries = obj.getScores()
      .filter((s) => s.score > 0 && s.participant)
      .sort((a, b) => b.score - a.score);
    return entries.map((s) => {
      let name = s.participant.displayName || "Jugador";
      try {
        const entity = s.participant.getEntity();
        if (entity && entity.nameTag) {
          name = entity.nameTag.replace(/§./g, "").trim().split(/\s+/).pop() || entity.name || name;
        }
        if (entity && entity.name) name = entity.name;
      } catch (e) {}
      if (name === "commands.scoreboard.players.offlinePlayerName") {
        name = "Jugador Offline";
      }
      return { name, score: s.score, id: s.participant.id };
    }).slice(0, limit);
  } catch (e) {
    return [];
  }
}

export function openHallOfFameMenu(player, ctx, goBack, initialObjectiveId = null) {
  try {
    if (!player || !player.isValid()) return;
    if (initialObjectiveId) {
      openHallCategoryMenu(
        player,
        ctx,
        initialObjectiveId,
        () => openHallOfFameMenu(player, ctx, goBack, null),
        !goBack
      );
      return;
    }

    const form = new ActionFormData();
    form.title("§6[SALON DE LA FAMA - TOP 5]§r");
    form.body("§fSelecciona una categoria para ver el Top 5 privado (sin molestar al resto del servidor):");
    for (const cat of HALL_CATEGORIES) {
      form.button(`§e[${cat.label}]`, cat.icon);
    }
    if (goBack) {
      form.button("§7[Volver]", "textures/items/arrow");
    } else {
      form.button("§e[Menu Completo del Ministro]", "textures/items/emerald");
      form.button("§c[Cerrar]", "textures/blocks/barrier");
    }

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection < HALL_CATEGORIES.length) {
        const cat = HALL_CATEGORIES[res.selection];
        openHallCategoryMenu(player, ctx, cat.objId, () => openHallOfFameMenu(player, ctx, goBack, null), !goBack);
      } else if (goBack) {
        goBack();
      } else if (res.selection === HALL_CATEGORIES.length) {
        openMinistroMenu(player, ctx);
      }
    });
  } catch (e) {}
}

function openHallCategoryMenu(player, ctx, objId, backToCategories, showMinistroBtn = false) {
  try {
    if (!player || !player.isValid()) return;
    const cat = HALL_CATEGORIES.find((c) => c.objId === objId) || { objId, label: objId };
    const top = getTopList(objId, 5);
    const myScore = ctx.getScore(player, objId);
    const myRank = ctx.getRank(player, objId);

    const lines = top.length > 0
      ? top.map((entry, idx) => `  §e#${idx + 1} §f${entry.name} §8- §a${entry.score}`).join("\n")
      : "  §7Aun no hay registros en esta categoria.";

    const form = new ActionFormData();
    form.title(`§6[TOP 5: ${cat.label}]§r`);
    form.body(
      `${lines}\n\n` +
      `§bTu posicion: §f${myRank} §8(${myScore} pts)`
    );
    form.button("§e[Otras Categorias]", "textures/items/nether_star");
    if (showMinistroBtn) {
      form.button("§a[Menu Completo del Ministro]", "textures/items/emerald");
    }
    form.button("§c[Cerrar]", "textures/blocks/barrier");

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) backToCategories();
      else if (showMinistroBtn && res.selection === 1) openMinistroMenu(player, ctx);
    });
  } catch (e) {}
}

export function openUrgentRequestMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const state = getUrgentRequestState();
    const mult = ctx.isDoubleEventActive() ? 2 : 1;
    const rewardText = formatUrgentRewardText(state.req, mult);
    const owned = countPlainItem(player, state.req.typeId);

    const form = new ActionFormData();
    form.title("§6[ENCARGO URGENTE DEL REINO]§r");

    if (state.claimed) {
      form.body(
        `§a[ENCARGO COMPLETADO]\n\n` +
        `§fSe solicito: §e${state.req.qty} ${state.req.label}\n` +
        `§fEntregado primero por: §b${state.winner}\n\n` +
        `§7El proximo encargo estara disponible en §e${state.timeLeftText}§7 reales.`
      );
      if (goBack) {
        form.button("§7[Volver]", "textures/items/arrow");
      } else {
        form.button("§e[Menu Completo del Ministro]", "textures/items/emerald");
        form.button("§c[Cerrar]", "textures/blocks/barrier");
      }
      showFormSafely(player, form).then((res) => {
        if (!res || res.canceled || res.selection === undefined) return;
        if (goBack) {
          goBack();
        } else if (res.selection === 0) {
          openMinistroMenu(player, ctx);
        }
      });
      return;
    }

    const canDeliver = owned >= state.req.qty;
    form.body(
      `§fEl Ministro solicita: §e${state.req.qty} ${state.req.label}\n` +
      `§fPlazo restante: §c${state.timeLeftText}§f reales\n` +
      `§fRecompensa: §a+${rewardText}${mult === 2 ? " §6(x2 Festival)" : ""}\n\n` +
      `§fTienes en inventario: ${canDeliver ? "§a" : "§c"}${owned}/${state.req.qty}\n` +
      `§7(Solo toma bloques sin nombre ni lore para proteger reliquias.)`
    );

    if (canDeliver) {
      form.button("§a[Entregar Encargo Ahora]", "textures/items/emerald");
    } else {
      form.button(`§8[Te faltan ${state.req.qty - owned} unidades]`, "textures/items/paper");
    }
    if (goBack) {
      form.button("§7[Volver]", "textures/items/arrow");
    } else {
      form.button("§e[Menu Completo del Ministro]", "textures/items/emerald");
      form.button("§c[Cerrar]", "textures/blocks/barrier");
    }

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0 && canDeliver) {
        const fresh = getUrgentRequestState();
        if (fresh.claimed || fresh.cycle !== state.cycle) {
          player.sendMessage("§c[MINISTRO] Otro jugador acaba de entregar este encargo antes que tu.");
          openUrgentRequestMenu(player, ctx, goBack);
          return;
        }
        if (!removePlainItem(player, state.req.typeId, state.req.qty)) {
          player.sendMessage("§c[MINISTRO] No tienes suficientes bloques sin renombrar en tu inventario.");
          openUrgentRequestMenu(player, ctx, goBack);
          return;
        }
        world.setDynamicProperty("urgent_req_claimed_cycle", state.cycle);
        world.setDynamicProperty("urgent_req_winner", player.name);

        const freshMult = ctx.isDoubleEventActive() ? 2 : 1;
        const payText = formatUrgentRewardText(state.req, freshMult);
        if (state.req.emBlocks) giveItemCountSafe(player, "minecraft:emerald_block", state.req.emBlocks * freshMult);
        if (state.req.em) giveItemCountSafe(player, "minecraft:emerald", state.req.em * freshMult);
        if (state.req.diamondBlocks) giveItemCountSafe(player, "minecraft:diamond_block", state.req.diamondBlocks * freshMult);
        if (state.req.diamonds) giveItemCountSafe(player, "minecraft:diamond", state.req.diamonds * freshMult);
        if (state.req.netherite) giveItemCountSafe(player, "minecraft:netherite_ingot", state.req.netherite * freshMult);
        if (state.req.xp) player.runCommandAsync(`xp ${state.req.xp * freshMult}L @s`).catch(() => {});

        world.sendMessage(
          `\n§6§l===========================================§r\n` +
          `§a§l[ENCARGO URGENTE ENTREGADO]§r\n` +
          `§f${player.name} §7ha sido el primero en entregar §e${state.req.qty} ${state.req.label} §7al Ministro!\n` +
          `§7Premio cobrado: §a${payText}!\n` +
          `§6===========================================§r\n`
        );
        depositToVaultAsync(state.req.typeId, state.req.qty).then((vaultRes) => {
          try {
            if (vaultRes.deposited > 0 && player.isValid()) {
              player.sendMessage(`§7[BOVEDA] ${vaultRes.deposited}/${state.req.qty} ${state.req.label} guardados en la Boveda del Reino.`);
            }
            if (typeof ctx.sendDiscordEvent === "function") {
              if (vaultRes.chestsCount === 0) {
                ctx.sendDiscordEvent(
                  "staff",
                  "Boveda del Ministro sin configurar",
                  `Se entrego **${state.req.qty} ${state.req.label}**, pero no hay cofres registrados en la Boveda. Configura uno en **Reloj > Panel Admin > Boveda del Ministro**.`,
                  15844367
                );
              } else if (vaultRes.overflow > 0) {
                ctx.sendDiscordEvent(
                  "staff",
                  "Boveda del Ministro llena o descargada",
                  `Se guardaron **${vaultRes.deposited}/${state.req.qty}** de **${state.req.label}** (faltaron **${vaultRes.overflow}**). Revisa que los cofres tengan espacio y esten accesibles.`,
                  15158332
                );
              }
            }
          } catch (e) {}
        }).catch(() => {});
        for (const p of world.getAllPlayers()) {
          try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.1 }); } catch (e) {}
        }
        if (typeof ctx.sendDiscordEvent === "function") {
          ctx.sendDiscordEvent(
            "avisos",
            "Encargo Urgente Entregado",
            `**${player.name}** entrego primero **${state.req.qty} ${state.req.label}** al Ministro del Reino y cobro **${payText}**!`,
            3066993
          );
        }
        openUrgentRequestMenu(player, ctx, goBack);
      } else if (res.selection === 1) {
        if (goBack) goBack();
        else openMinistroMenu(player, ctx);
      } else if (res.selection === 0 && !canDeliver) {
        player.sendMessage(`§e[MINISTRO] Trae ${state.req.qty} ${state.req.label} sin renombrar para cobrar la recompensa.`);
        openUrgentRequestMenu(player, ctx, goBack);
      }
    });
  } catch (e) {}
}

export function openKingdomStatusMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const day = Math.max(0, world.getDay());
    const nextNiebla = day % 30 === 0 && day >= 30 ? 0 : 30 - (day % 30);
    const nextFestival = day % 100 === 0 && day >= 100 ? 0 : 100 - (day % 100);
    const nieblaStage = ctx.getNieblaStage();
    const doubleOn = ctx.isDoubleEventActive();
    const contract = ctx.getWeeklyContractConfig(day);
    const reqState = getUrgentRequestState();

    const nieblaText = nieblaStage > 0
      ? `§cACTIVA (Fase ${nieblaStage})`
      : nextNiebla === 0
        ? "§c¡Esta noche cae La Niebla!"
        : `§fFaltan §e${nextNiebla} dias§f in-game`;

    const festivalText = doubleOn
      ? "§aACTIVO (Doble XP y Esmeraldas)"
      : nextFestival === 0
        ? "§a¡Hoy es dia de Festival!"
        : `§fProximo automatico en §e${nextFestival} dias§f (o sabados)`;

    const form = new ActionFormData();
    form.title("§6[ESTADO DEL REINO]§r");
    form.body(
      `§fDia actual del servidor: §e${day}\n\n` +
      `§c[LA NIEBLA]§r\n  ${nieblaText}\n\n` +
      `§6[GRAN FESTIVAL DOBLE XP]§r\n  ${festivalText}\n\n` +
      `§e[CONTRATO SEMANAL]§r\n  §f${contract.title}\n\n` +
      `§a[ENCARGO URGENTE]§r\n  ` +
      (reqState.claimed ? `§7Completado por §f${reqState.winner}` : `§f${reqState.req.qty} ${reqState.req.label} §7(${reqState.timeLeftText})`)
    );
    if (goBack) {
      form.button("§7[Volver]", "textures/items/arrow");
    } else {
      form.button("§e[Menu Completo del Ministro]", "textures/items/emerald");
      form.button("§c[Cerrar]", "textures/blocks/barrier");
    }

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (goBack) {
        goBack();
      } else if (res.selection === 0) {
        openMinistroMenu(player, ctx);
      }
    });
  } catch (e) {}
}
