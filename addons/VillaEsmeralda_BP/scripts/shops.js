import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";
import { suppressClockMenu } from "./music.js";

// ============================================================
// VILLA ESMERALDA - COFRES-TIENDA CON STOCK (0% IMPUESTO)
// Physical chest shops with real item stock (preserves 100% of
// enchantments, durability & custom names — e.g. Shovel, Pickaxe,
// Enchanted Books or stackable goods like Rockets / Blocks).
// Owner opens normally to restock; Shift+Tap to edit/remove.
// Customers tap to inspect exact enchants, stock & buy safely.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const SHOPS_KEY = "villa_chest_shops";
const SHOP_PAYOUTS_KEY = "villa_shop_payouts";
const STORE_ZONES_KEY = "villa_store_zones";
const MAX_SHOPS_GLOBAL = 60;
const MAX_SHOPS_PER_PLAYER = 6;
const MAX_STORE_ZONES_GLOBAL = 25;
const MAX_STORE_ZONES_PER_PLAYER = 2;
const MAX_STORE_ZONES_ADMIN = 6;
const MAX_STORE_SPAN_XZ = 32;
const MAX_STORE_SPAN_Y = 20;
const MAX_STORE_VOLUME = 12000;

const PROTECTED_DISPLAY_ENTITIES = new Set([
  "minecraft:armor_stand",
  "minecraft:frame",
  "minecraft:glow_frame",
  "minecraft:painting",
  "minecraft:chest_minecart",
  "minecraft:hopper_minecart",
  "minecraft:chest_boat"
]);

let shopsCtx = null;
let shopsCache = null;
let storeZonesCache = null;
let standStructCounter = 0;
const shopInteractCooldown = new Map();
const storeWarnCooldown = new Map();
const storeDraftCornerA = new Map();
const standSnapshots = new Map();
const ownerAuthorizedBreakIds = new Map();
const restoredIds = new Set();
let protectedDropGuards = [];

function loadStoreZones() {
  if (Array.isArray(storeZonesCache)) return storeZonesCache;
  try {
    const raw = world.getDynamicProperty(STORE_ZONES_KEY);
    if (!raw || typeof raw !== "string") {
      storeZonesCache = [];
      return storeZonesCache;
    }
    const parsed = JSON.parse(raw);
    storeZonesCache = Array.isArray(parsed) ? parsed : [];
    return storeZonesCache;
  } catch (e) {
    storeZonesCache = [];
    return storeZonesCache;
  }
}

function saveStoreZones(list) {
  storeZonesCache = Array.isArray(list) ? list : [];
  try {
    world.setDynamicProperty(STORE_ZONES_KEY, JSON.stringify(storeZonesCache));
  } catch (e) {}
}

export function getStoreZones() {
  return loadStoreZones();
}

export function getStoreZoneAt(dimId, x, y, z) {
  const list = loadStoreZones();
  if (list.length === 0) return null;
  const bx = Math.floor(x);
  const by = Math.floor(y);
  const bz = Math.floor(z);
  for (const zc of list) {
    if (zc.dimId !== dimId) continue;
    if (
      bx >= zc.minX && bx <= zc.maxX &&
      by >= zc.minY && by <= zc.maxY &&
      bz >= zc.minZ && bz <= zc.maxZ
    ) {
      return zc;
    }
  }
  return null;
}

export function getOverlappingStoreZone2D(dimId, minX, maxX, minZ, maxZ, ownerName) {
  const list = loadStoreZones();
  for (const zc of list) {
    if (zc.dimId !== dimId) continue;
    if (zc.ownerName === ownerName) continue;
    const overlapX = minX <= zc.maxX && maxX >= zc.minX;
    const overlapZ = minZ <= zc.maxZ && maxZ >= zc.minZ;
    if (overlapX && overlapZ) return zc;
  }
  return null;
}

function boxesOverlap3D(a, b) {
  if (a.dimId !== b.dimId) return false;
  return (
    a.minX <= b.maxX && a.maxX >= b.minX &&
    a.minY <= b.maxY && a.maxY >= b.minY &&
    a.minZ <= b.maxZ && a.maxZ >= b.minZ
  );
}

function sendThrottledWarn(player, msg, playBass = false) {
  if (!player || !player.isValid()) return;
  const now = system.currentTick;
  const last = storeWarnCooldown.get(player.id) || 0;
  if (now - last < 20) return;
  storeWarnCooldown.set(player.id, now);
  try { player.sendMessage(msg); } catch (e) {}
  if (playBass) {
    try { player.playSound("note.bass", { volume: 0.8, pitch: 0.8 }); } catch (e) {}
  }
}

function isStoreAuthorized(player, store) {
  if (!player || player.typeId !== "minecraft:player" || !store) return false;
  if (player.name === store.ownerName) return true;
  return Boolean(shopsCtx && typeof shopsCtx.isClaimAdmin === "function" && shopsCtx.isClaimAdmin(player));
}

function isAnyPlayerNear(dimId, loc, maxDist = 42) {
  try {
    const maxDistSq = maxDist * maxDist;
    for (const p of world.getAllPlayers()) {
      if (!p || !p.isValid() || p.dimension.id !== dimId) continue;
      const dx = p.location.x - loc.x;
      const dy = p.location.y - loc.y;
      const dz = p.location.z - loc.z;
      if (dx * dx + dy * dy + dz * dz <= maxDistSq) return true;
    }
  } catch (e) {}
  return false;
}

function deleteStandStructure(dimId, structId) {
  if (!structId) return;
  try {
    world.getDimension(dimId).runCommandAsync(`structure delete ${structId}`).catch(() => {});
  } catch (e) {}
}

function armDropGuard(dimId, loc, ticks = 25) {
  protectedDropGuards.push({
    dimId,
    x: loc.x,
    y: loc.y,
    z: loc.z,
    untilTick: system.currentTick + ticks
  });
}

function snapshotArmorStand(ent, storeId, force = false) {
  try {
    if (!ent || !ent.isValid() || ent.typeId !== "minecraft:armor_stand") return null;
    const bx = Math.floor(ent.location.x);
    const by = Math.floor(ent.location.y);
    const bz = Math.floor(ent.location.z);
    const existing = standSnapshots.get(ent.id);
    if (!force && existing && existing.bx === bx && existing.by === by && existing.bz === bz) {
      return existing;
    }
    const structId = existing?.structId || `villa_as_${++standStructCounter}`;
    const snap = {
      id: ent.id,
      storeId,
      dimId: ent.dimension.id,
      bx,
      by,
      bz,
      location: { x: ent.location.x, y: ent.location.y, z: ent.location.z },
      structId
    };
    standSnapshots.set(ent.id, snap);
    ent.dimension
      .runCommandAsync(`structure save ${structId} ${bx} ${by} ${bz} ${bx} ${by + 1} ${bz} true memory false`)
      .catch(() => {});
    return snap;
  } catch (e) {
    return null;
  }
}

function sweepAllNearbyItems(dimId, loc) {
  try {
    const dim = world.getDimension(dimId);
    const items = dim.getEntities({
      type: "minecraft:item",
      location: loc,
      maxDistance: 3.5
    });
    for (const itEnt of items) {
      try { itEnt.remove(); } catch (e) {}
    }
  } catch (e) {}
}

function restoreArmorStandFromSnapshot(snap) {
  if (!snap || !snap.structId) return;
  try {
    const dim = world.getDimension(snap.dimId);
    sweepAllNearbyItems(snap.dimId, snap.location);
    const alreadyThere = dim.getEntities({
      type: "minecraft:armor_stand",
      location: snap.location,
      maxDistance: 0.8
    });
    if (alreadyThere && alreadyThere.length > 0) return;

    dim
      .runCommandAsync(`structure load ${snap.structId} ${snap.bx} ${snap.by} ${snap.bz} 0_degrees none true false`)
      .catch(() => {});

    system.runTimeout(() => {
      try {
        sweepAllNearbyItems(snap.dimId, snap.location);
        const restored = dim.getEntities({
          type: "minecraft:armor_stand",
          location: snap.location,
          maxDistance: 1.2
        });
        standSnapshots.delete(snap.id);
        if (restored && restored.length > 0) {
          const newEnt = restored[0];
          standSnapshots.set(newEnt.id, {
            ...snap,
            id: newEnt.id,
            location: { x: newEnt.location.x, y: newEnt.location.y, z: newEnt.location.z }
          });
        }
      } catch (e) {}
    }, 3);
  } catch (e) {}
}

function scheduleStandRestore(snap, deadId) {
  if (!snap || restoredIds.has(deadId)) return;
  restoredIds.add(deadId);
  if (restoredIds.size > 200) {
    const first = restoredIds.values().next().value;
    restoredIds.delete(first);
  }
  armDropGuard(snap.dimId, snap.location, 25);
  system.runTimeout(() => {
    try {
      const authUntil = ownerAuthorizedBreakIds.get(deadId) || 0;
      if (authUntil >= system.currentTick) {
        ownerAuthorizedBreakIds.delete(deadId);
        standSnapshots.delete(deadId);
        deleteStandStructure(snap.dimId, snap.structId);
        return;
      }
      sweepAllNearbyItems(snap.dimId, snap.location);
      restoreArmorStandFromSnapshot(snap);
    } catch (e) {}
  }, 1);
}

function refreshArmorStandsInZone(zone, force = false) {
  try {
    const dim = world.getDimension(zone.dimId);
    const cx = (zone.minX + zone.maxX) / 2;
    const cy = (zone.minY + zone.maxY) / 2;
    const cz = (zone.minZ + zone.maxZ) / 2;
    const radius = Math.ceil(
      Math.hypot(zone.maxX - zone.minX, zone.maxY - zone.minY, zone.maxZ - zone.minZ) / 2
    ) + 2;
    const stands = dim.getEntities({
      type: "minecraft:armor_stand",
      location: { x: cx, y: cy, z: cz },
      maxDistance: radius
    });
    let count = 0;
    for (const st of stands) {
      const hit = getStoreZoneAt(zone.dimId, st.location.x, st.location.y, st.location.z);
      if (hit && hit.id === zone.id) {
        snapshotArmorStand(st, zone.id, force);
        count++;
      }
    }
    return count;
  } catch (e) {
    return 0;
  }
}

function loadShops() {
  if (Array.isArray(shopsCache)) return shopsCache;
  try {
    const raw = world.getDynamicProperty(SHOPS_KEY);
    if (!raw || typeof raw !== "string") {
      shopsCache = [];
      return shopsCache;
    }
    const parsed = JSON.parse(raw);
    shopsCache = Array.isArray(parsed) ? parsed : [];
    return shopsCache;
  } catch (e) {
    shopsCache = [];
    return shopsCache;
  }
}

function saveShops(list) {
  shopsCache = list;
  try {
    world.setDynamicProperty(SHOPS_KEY, JSON.stringify(list));
  } catch (e) {}
}

function loadPayouts() {
  try {
    const raw = world.getDynamicProperty(SHOP_PAYOUTS_KEY);
    return raw && typeof raw === "string" ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

function savePayouts(map) {
  try {
    world.setDynamicProperty(SHOP_PAYOUTS_KEY, JSON.stringify(map));
  } catch (e) {}
}

function isPlainEmerald(item) {
  if (!item || item.typeId !== "minecraft:emerald" || item.nameTag) return false;
  try {
    const lore = item.getLore?.();
    if (Array.isArray(lore) && lore.length > 0) return false;
  } catch (e) {}
  return true;
}

function countPlainEmeralds(player) {
  let total = 0;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return 0;
    for (let i = 0; i < inv.size; i++) {
      const it = inv.getItem(i);
      if (isPlainEmerald(it)) total += it.amount;
    }
  } catch (e) {}
  return total;
}

function removePlainEmeralds(player, amount) {
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv || countPlainEmeralds(player) < amount) return false;
    let rem = amount;
    for (let i = 0; i < inv.size && rem > 0; i++) {
      const it = inv.getItem(i);
      if (!isPlainEmerald(it)) continue;
      if (it.amount <= rem) { rem -= it.amount; inv.setItem(i, undefined); }
      else { it.amount -= rem; inv.setItem(i, it); rem = 0; }
    }
    return rem === 0;
  } catch (e) {
    return false;
  }
}

function giveEmeraldsSafe(player, amount) {
  let rem = Math.max(0, Math.floor(amount));
  if (rem <= 0) return;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    while (rem > 0) {
      const take = Math.min(64, rem);
      const stack = new ItemStack("minecraft:emerald", take);
      const left = inv ? inv.addItem(stack) : stack;
      if (left) player.dimension.spawnItem(left, player.location);
      rem -= take;
    }
  } catch (e) {}
}

function queuePayout(ownerName, amount) {
  const map = loadPayouts();
  map[ownerName] = (map[ownerName] || 0) + amount;
  savePayouts(map);
}

function isMythicItem(item) {
  try {
    if (item.getDynamicProperty("villa_mythic_relic") === true) return true;
  } catch (e) {}
  try {
    const lore = item.getLore?.();
    if (Array.isArray(lore) && lore.some((l) => l.includes("Reliquia Mitica Oficial"))) return true;
  } catch (e) {}
  return false;
}

function getEnchantList(item) {
  const list = [];
  try {
    const ec = item.getComponent("minecraft:enchantable");
    if (ec && typeof ec.getEnchantments === "function") {
      for (const e of ec.getEnchantments()) {
        if (e?.type?.id) {
          list.push(`${e.type.id.replace("minecraft:", "")} ${e.level || 1}`);
        }
      }
    }
  } catch (e) {}
  return list;
}

export function isChestShopAt(dimId, bx, by, bz, blockTypeId = "") {
  const list = loadShops();
  if (list.length === 0) return null;
  const checkDouble = !blockTypeId || blockTypeId === "minecraft:chest" || blockTypeId === "minecraft:trapped_chest";
  for (const s of list) {
    if (s.dimId !== dimId || s.y !== by) continue;
    const dist = Math.abs(s.x - bx) + Math.abs(s.z - bz);
    if (dist === 0) return s;
    if (checkDouble && dist === 1) return s;
  }
  return null;
}

function getShopContainer(shop) {
  try {
    const dim = world.getDimension(shop.dimId);
    const blk = dim.getBlock({ x: shop.x, y: shop.y, z: shop.z });
    if (!blk || (blk.typeId !== "minecraft:chest" && blk.typeId !== "minecraft:trapped_chest")) return null;
    return blk.getComponent("minecraft:inventory")?.container || null;
  } catch (e) {
    return null;
  }
}

function inspectChestStock(container, packQty) {
  if (!container) {
    return { hasStock: false, previewLabel: "Cofre no disponible", enchantList: [], packsAvailable: 0, sampleTypeId: "" };
  }
  let firstItem = null;
  for (let i = 0; i < container.size; i++) {
    const it = container.getItem(i);
    if (!it || isMythicItem(it)) continue;
    firstItem = it;
    break;
  }
  if (!firstItem) {
    return { hasStock: false, previewLabel: "Agotado", enchantList: [], packsAvailable: 0, sampleTypeId: "" };
  }

  const sampleTypeId = firstItem.typeId;
  const baseName = firstItem.nameTag || sampleTypeId.replace("minecraft:", "");
  const enchantList = getEnchantList(firstItem);

  let totalUnits = 0;
  for (let i = 0; i < container.size; i++) {
    const it = container.getItem(i);
    if (!it || it.typeId !== sampleTypeId || isMythicItem(it)) continue;
    totalUnits += it.amount;
  }

  const effectivePack = Math.max(1, Math.min(64, Number(packQty) || 1));
  const packsAvailable = Math.floor(totalUnits / effectivePack);
  return {
    hasStock: packsAvailable > 0,
    previewLabel: baseName,
    enchantList,
    packsAvailable,
    sampleTypeId,
    effectivePack
  };
}

function extractOnePack(container, sampleTypeId, packQty) {
  const extracted = [];
  let rem = Math.max(1, Math.min(64, Number(packQty) || 1));
  for (let i = 0; i < container.size && rem > 0; i++) {
    const it = container.getItem(i);
    if (!it || it.typeId !== sampleTypeId || isMythicItem(it)) continue;
    if (it.amount <= rem) {
      extracted.push(it.clone());
      rem -= it.amount;
      container.setItem(i, undefined);
    } else {
      const part = it.clone();
      part.amount = rem;
      extracted.push(part);
      it.amount -= rem;
      container.setItem(i, it);
      rem = 0;
    }
  }
  if (rem > 0) {
    // Rollback if somehow incomplete
    for (const back of extracted) {
      try { container.addItem(back); } catch (e) {}
    }
    return null;
  }
  return extracted;
}

export function initShops(ctx) {
  shopsCtx = ctx;

  world.afterEvents.playerLeave.subscribe((event) => {
    shopInteractCooldown.delete(event.playerId);
    storeWarnCooldown.delete(event.playerId);
    storeDraftCornerA.delete(event.playerId);
  });

  world.afterEvents.playerSpawn.subscribe((event) => {
    system.runTimeout(() => {
      try {
        const p = event.player;
        if (!p || !p.isValid()) return;
        const map = loadPayouts();
        const due = Math.floor(Number(map[p.name] || 0));
        if (due > 0) {
          delete map[p.name];
          savePayouts(map);
          giveEmeraldsSafe(p, due);
          p.sendMessage(`§a[TIENDA] Recibiste §e${due} Esmeraldas §ade ventas en tus Cofres-Tienda!`);
        }
      } catch (e) {}
    }, 60);
  });

  // Periodic lightweight snapshot scanner for Armor Stands inside nearby Store Zones
  system.runInterval(() => {
    try {
      const zones = loadStoreZones();
      if (zones.length === 0) return;
      const players = world.getAllPlayers();
      if (players.length === 0) return;

      const now = system.currentTick;
      if (protectedDropGuards.length > 0) {
        protectedDropGuards = protectedDropGuards.filter((g) => g.untilTick >= now);
      }
      for (const [eid, until] of ownerAuthorizedBreakIds.entries()) {
        if (until < now) ownerAuthorizedBreakIds.delete(eid);
      }

      for (const zc of zones) {
        const cx = (zc.minX + zc.maxX) / 2;
        const cy = (zc.minY + zc.maxY) / 2;
        const cz = (zc.minZ + zc.maxZ) / 2;
        const maxDistSq = 36 * 36;
        let nearby = false;
        for (const p of players) {
          if (!p || !p.isValid() || p.dimension.id !== zc.dimId) continue;
          const dx = p.location.x - cx;
          const dy = p.location.y - cy;
          const dz = p.location.z - cz;
          if (dx * dx + dy * dy + dz * dz <= maxDistSq) {
            nearby = true;
            break;
          }
        }
        if (nearby) refreshArmorStandsInZone(zc, false);
      }
    } catch (e) {}
  }, 20);

  // Layer 1: Block stealing/swapping armor or rotating frames/exhibitors in Store Zones
  world.beforeEvents.playerInteractWithEntity.subscribe((event) => {
    try {
      const { player, target } = event;
      if (!player || !target) return;
      if (!PROTECTED_DISPLAY_ENTITIES.has(target.typeId)) return;
      const store = getStoreZoneAt(
        target.dimension.id,
        target.location.x,
        target.location.y,
        target.location.z
      );
      if (!store) return;

      if (!isStoreAuthorized(player, store)) {
        event.cancel = true;
        system.run(() => {
          sendThrottledWarn(
            player,
            `§c[TIENDA PROTEGIDA] No puedes tocar los maniquies ni exhibidores de la tienda de ${store.ownerName}.`,
            true
          );
        });
        return;
      }

      if (target.typeId === "minecraft:armor_stand") {
        const targetId = target.id;
        const storeId = store.id;
        system.runTimeout(() => {
          try {
            const fresh = world.getEntity(targetId);
            if (fresh && fresh.isValid()) snapshotArmorStand(fresh, storeId, true);
          } catch (e) {}
        }, 3);
      }
    } catch (e) {}
  });

  // Layer 2: Key melee guard (punch/sword on armor_stand fires entityHitEntity in 1.13.0)
  if (world.afterEvents && world.afterEvents.entityHitEntity) {
    world.afterEvents.entityHitEntity.subscribe((event) => {
      try {
        const hit = event.hitEntity;
        if (!hit || hit.typeId !== "minecraft:armor_stand") return;
        const store = getStoreZoneAt(hit.dimension.id, hit.location.x, hit.location.y, hit.location.z);
        if (!store) return;

        const attacker = event.damagingEntity;
        if (isStoreAuthorized(attacker, store)) {
          ownerAuthorizedBreakIds.set(hit.id, system.currentTick + 60);
          return;
        }

        const hitId = hit.id;
        const hitLoc = { x: hit.location.x, y: hit.location.y, z: hit.location.z };
        const dimId = hit.dimension.id;
        let snap = standSnapshots.get(hitId);
        if (!snap && hit.isValid()) {
          snap = snapshotArmorStand(hit, store.id, true);
        }

        armDropGuard(dimId, hitLoc, 25);

        if (attacker && attacker.typeId === "minecraft:player") {
          sendThrottledWarn(
            attacker,
            `§c[TIENDA PROTEGIDA] No puedes golpear ni romper maniquies de la tienda de ${store.ownerName}!`,
            true
          );
          try {
            const dx = attacker.location.x - hitLoc.x;
            const dz = attacker.location.z - hitLoc.z;
            const len = Math.hypot(dx, dz) || 1;
            attacker.applyKnockback(dx / len, dz / len, 1.0, 0.25);
          } catch (e) {}
        }

        system.runTimeout(() => {
          try {
            const check = world.getEntity(hitId);
            if (!check || !check.isValid()) {
              scheduleStandRestore(snap, hitId);
            }
          } catch (e) {}
        }, 2);
      } catch (e) {}
    });
  }

  // Layer 3: Intercept ANY destruction (2nd punch, sword, arrow, trident, TNT, fire)
  if (world.beforeEvents && world.beforeEvents.entityRemove) {
    world.beforeEvents.entityRemove.subscribe((event) => {
      try {
        const ent = event.removedEntity;
        if (!ent || ent.typeId !== "minecraft:armor_stand") return;
        const snap = standSnapshots.get(ent.id);
        if (!snap) return;

        const authUntil = ownerAuthorizedBreakIds.get(ent.id) || 0;
        if (authUntil >= system.currentTick) {
          ownerAuthorizedBreakIds.delete(ent.id);
          standSnapshots.delete(ent.id);
          system.run(() => deleteStandStructure(snap.dimId, snap.structId));
          return;
        }

        // Ignore normal chunk unloads when no players are nearby
        if (!isAnyPlayerNear(snap.dimId, snap.location, 42)) {
          standSnapshots.delete(ent.id);
          return;
        }

        // Synchronously arm drop guard in RAM (legal inside beforeEvents)
        armDropGuard(snap.dimId, snap.location, 25);
        const deadId = ent.id;
        system.run(() => scheduleStandRestore(snap, deadId));
      } catch (e) {}
    });
  }

  // Backup hurt/die guards for projectiles & explosions
  world.afterEvents.entityHurt.subscribe((event) => {
    try {
      const hurt = event.hurtEntity;
      if (!hurt || hurt.typeId !== "minecraft:armor_stand") return;
      const store = getStoreZoneAt(hurt.dimension.id, hurt.location.x, hurt.location.y, hurt.location.z);
      if (!store) return;

      const attacker = event.damageSource?.damagingEntity;
      if (isStoreAuthorized(attacker, store)) {
        ownerAuthorizedBreakIds.set(hurt.id, system.currentTick + 60);
        return;
      }

      const deadId = hurt.id;
      let snap = standSnapshots.get(deadId);
      if (!snap && hurt.isValid()) {
        snap = snapshotArmorStand(hurt, store.id, true);
      }

      armDropGuard(hurt.dimension.id, hurt.location, 25);

      if (attacker && attacker.typeId === "minecraft:player") {
        sendThrottledWarn(
          attacker,
          `§c[TIENDA PROTEGIDA] No puedes romper maniquies de la tienda de ${store.ownerName}!`,
          true
        );
      }

      system.runTimeout(() => {
        try {
          const check = world.getEntity(deadId);
          if (!check || !check.isValid()) {
            scheduleStandRestore(snap, deadId);
          }
        } catch (e) {}
      }, 2);
    } catch (e) {}
  });

  world.afterEvents.entityDie.subscribe((event) => {
    try {
      const dead = event.deadEntity;
      if (!dead || dead.typeId !== "minecraft:armor_stand") return;
      const snap = standSnapshots.get(dead.id);
      if (!snap) return;
      const authUntil = ownerAuthorizedBreakIds.get(dead.id) || 0;
      if (authUntil >= system.currentTick) {
        ownerAuthorizedBreakIds.delete(dead.id);
        standSnapshots.delete(dead.id);
        deleteStandStructure(snap.dimId, snap.structId);
        return;
      }
      scheduleStandRestore(snap, dead.id);
    } catch (e) {}
  });

  // Layer 4: Tick-0 drop wipe inside active protectedDropGuards (prevents theft & duping)
  world.afterEvents.entitySpawn.subscribe((event) => {
    if (protectedDropGuards.length === 0) return;
    try {
      const ent = event.entity;
      if (!ent || ent.typeId !== "minecraft:item") return;
      const now = system.currentTick;
      protectedDropGuards = protectedDropGuards.filter((g) => g.untilTick >= now);
      if (protectedDropGuards.length === 0) return;

      const dimId = ent.dimension.id;
      const loc = ent.location;
      for (const g of protectedDropGuards) {
        if (g.dimId !== dimId) continue;
        const dx = loc.x - g.x;
        const dy = loc.y - g.y;
        const dz = loc.z - g.z;
        if (dx * dx + dy * dy + dz * dz <= 12.25) {
          ent.remove();
          return;
        }
      }
    } catch (e) {}
  });
}

export function handleChestShopInteract(event, isAdmin) {
  try {
    const { block, player } = event;
    if (!block || !player) return false;
    const dimId = player.dimension.id;
    const bx = Math.floor(block.location.x);
    const by = Math.floor(block.location.y);
    const bz = Math.floor(block.location.z);
    const shop = isChestShopAt(dimId, bx, by, bz, block.typeId);
    if (!shop) return false;

    const isOwner = player.name === shop.ownerName;
    // Owner opens chest normally (standing) to restock
    if (isOwner && !player.isSneaking) return false;

    event.cancel = true;
    suppressClockMenu(player.id, 15);
    const nowTick = system.currentTick;
    if (event.isFirstEvent === false || nowTick - (shopInteractCooldown.get(player.id) || 0) < 15) {
      return true;
    }
    shopInteractCooldown.set(player.id, nowTick);

    system.run(() => {
      if (isOwner || (isAdmin && player.isSneaking)) {
        openOwnerShopManageMenu(player, shop, isAdmin);
      } else {
        openCustomerShopBuyMenu(player, shop);
      }
    });
    return true;
  } catch (e) {
    return false;
  }
}

function openCustomerShopBuyMenu(buyer, shop) {
  const container = getShopContainer(shop);
  const info = inspectChestStock(container, shop.packQty);
  const enchText = info.enchantList.length > 0
    ? `\n§bEncantamientos: §f${info.enchantList.join(", ")}`
    : "";

  const form = new ActionFormData()
    .title(`§a[${shop.title || "TIENDA"}]§r`)
    .body(
      `§fVendedor: §e${shop.ownerName}\n` +
      `§fArticulo: §e${info.previewLabel}${enchText}\n` +
      `§fCantidad por compra: §b${shop.packQty}\n` +
      `§fStock disponible: ${info.hasStock ? `§a${info.packsAvailable} pack(s)` : "§cAGOTADO"}\n` +
      `§fPrecio: §a${shop.price} Esmeraldas §7(0% impuesto!)\n` +
      `§7Tus Esmeraldas: §f${countPlainEmeralds(buyer)}`
    );

  if (info.hasStock) {
    form.button(`§a[COMPRAR ${shop.packQty}x por ${shop.price} Em]`, "textures/items/emerald");
  }
  form.button("§c[Cerrar]", "textures/blocks/barrier");

  showFormSafely(buyer, form).then((res) => {
    if (!res || res.canceled || !info.hasStock || res.selection !== 0) return;

    const freshShop = loadShops().find((s) => s.id === shop.id);
    if (!freshShop) {
      buyer.sendMessage("§e[TIENDA] Esta tienda fue retirada.");
      return;
    }
    const freshContainer = getShopContainer(freshShop);
    const freshInfo = inspectChestStock(freshContainer, freshShop.packQty);
    if (!freshInfo.hasStock) {
      buyer.sendMessage("§c[TIENDA] Stock agotado.");
      return;
    }
    if (!removePlainEmeralds(buyer, freshShop.price)) {
      buyer.sendMessage(`§c[TIENDA] Necesitas §a${freshShop.price} Esmeraldas§c.`);
      return;
    }

    const items = extractOnePack(freshContainer, freshInfo.sampleTypeId, freshShop.packQty);
    if (!items || items.length === 0) {
      giveEmeraldsSafe(buyer, freshShop.price);
      buyer.sendMessage("§c[TIENDA] No se pudo extraer el producto. Esmeraldas devueltas.");
      return;
    }

    try {
      const inv = buyer.getComponent("minecraft:inventory")?.container;
      for (const stack of items) {
        const left = inv ? inv.addItem(stack) : stack;
        if (left) buyer.dimension.spawnItem(left, buyer.location);
      }
    } catch (e) {}

    const ownerOnline = world.getAllPlayers().find((p) => p && p.isValid() && p.name === freshShop.ownerName);
    if (ownerOnline) {
      giveEmeraldsSafe(ownerOnline, freshShop.price);
      ownerOnline.sendMessage(
        `§a[TIENDA] §e${buyer.name} §fcompro §b${freshShop.packQty}x ${freshInfo.previewLabel} §fpor §a${freshShop.price} Esmeraldas§f!`
      );
    } else {
      queuePayout(freshShop.ownerName, freshShop.price);
    }

    buyer.sendMessage(
      `§a[TIENDA] Compraste §e${freshShop.packQty}x ${freshInfo.previewLabel} §apor §a${freshShop.price} Esmeraldas§a!`
    );
    try { buyer.playSound("random.orb", { volume: 1.0, pitch: 1.25 }); } catch (e) {}

    if (shopsCtx && typeof shopsCtx.sendDiscordEvent === "function") {
      shopsCtx.sendDiscordEvent(
        "avisos",
        "Compra en Cofre-Tienda",
        `**Tienda:** ${freshShop.title || freshShop.ownerName}\n**Comprador:** ${buyer.name}\n**Producto:** ${freshShop.packQty}x ${freshInfo.previewLabel}\n**Precio:** ${freshShop.price} Esmeraldas (0% impuesto)`,
        3066993
      );
    }
  });
}

function openOwnerShopManageMenu(player, shop, isAdmin) {
  const container = getShopContainer(shop);
  const info = inspectChestStock(container, shop.packQty);
  const form = new ActionFormData()
    .title(`§e[GESTIONAR TIENDA]§r`)
    .body(
      `§fNombre: §e${shop.title || "Sin nombre"}\n` +
      `§fDueño: §e${shop.ownerName} §7(X:${shop.x}, Y:${shop.y}, Z:${shop.z})\n` +
      `§fProducto actual: §f${info.previewLabel} §7(Stock: ${info.packsAvailable} packs)\n` +
      `§fPrecio: §a${shop.price} Esmeraldas §7por §b${shop.packQty} unidad(es)\n\n` +
      `§7Tip: para rellenar stock, abre el cofre sin agacharte.`
    )
    .button("§e[Editar Precio / Cantidad]", "textures/items/gold_ingot")
    .button("§c[Quitar Cofre-Tienda]", "textures/blocks/barrier")
    .button("§c[Cerrar]", "textures/blocks/barrier");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) {
      const modal = new ModalFormData()
        .title("§e[EDITAR TIENDA]§r")
        .textField("Nombre de la tienda", "Ej: Herramientas Julio", shop.title || "")
        .textField("Cantidad por compra (1 a 64)", "Ej: 1", String(shop.packQty))
        .textField("Precio en Esmeraldas (1 a 5000)", "Ej: 5", String(shop.price));
      showFormSafely(player, modal).then((mr) => {
        if (!mr || mr.canceled || !mr.formValues) return;
        const title = String(mr.formValues[0] || "").trim().slice(0, 32);
        const packQty = Math.max(1, Math.min(64, parseInt(String(mr.formValues[1]).trim(), 10) || 1));
        const price = Math.max(1, Math.min(5000, parseInt(String(mr.formValues[2]).trim(), 10) || 1));
        const list = loadShops();
        const target = list.find((s) => s.id === shop.id);
        if (target) {
          target.title = title;
          target.packQty = packQty;
          target.price = price;
          saveShops(list);
          player.sendMessage("§a[TIENDA] Configuracion actualizada!");
        }
      });
    } else if (res.selection === 1) {
      const list = loadShops().filter((s) => s.id !== shop.id);
      saveShops(list);
      player.sendMessage("§e[TIENDA] Cofre-Tienda eliminado (los objetos siguen dentro del cofre).");
    }
  });
}

export function openShopsHubMenu(player, isAdmin, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const shops = loadShops();
    const myShops = shops.filter((s) => s.ownerName === player.name);
    const zones = loadStoreZones();
    const myZones = zones.filter((z) => z.ownerName === player.name);
    const payouts = loadPayouts();
    const dueEm = Math.floor(Number(payouts[player.name] || 0));

    const form = new ActionFormData()
      .title("§a[TIENDAS Y LOCALES 3D - 0%]§r")
      .body(
        `§fCofres-Tienda activos: §a${shops.length}/${MAX_SHOPS_GLOBAL} §7(Tuyos: ${myShops.length}/${MAX_SHOPS_PER_PLAYER})\n` +
        `§fLocales 3D protegidos: §d${zones.length}/${MAX_STORE_ZONES_GLOBAL} §7(Tuyos: ${myZones.length}/${isAdmin ? MAX_STORE_ZONES_ADMIN : MAX_STORE_ZONES_PER_PLAYER})` +
        (dueEm > 0 ? `\n§aCobro pendiente: §e${dueEm} Esmeraldas` : "") +
        `\n\n§7Soporta herramientas encantadas, libros y bloques por stack.\n` +
        `§7Usa §d[Zona de Tienda 3D]§7 para proteger paredes, marcos y §emaniquies (Armor Stands)§7 de esquina A a esquina B.`
      )
      .button("§a[+ Crear Cofre-Tienda (Mirar Cofre)]", "textures/items/emerald")
      .button(`§d[Zona de Tienda 3D (A -> B) (${myZones.length})]`, "textures/items/soul_lantern")
      .button(`§b[Directorio de Tiendas (${zones.length + shops.length})]`, "textures/items/map_filled")
      .button("§e[Mis Tiendas y Cobros]", "textures/items/gold_ingot")
      .button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");

    const back = () => openShopsHubMenu(player, isAdmin, ctx, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        if (shops.length >= MAX_SHOPS_GLOBAL) {
          player.sendMessage("§c[TIENDA] Limite global de tiendas alcanzado.");
          back();
          return;
        }
        if (myShops.length >= MAX_SHOPS_PER_PLAYER) {
          player.sendMessage(`§c[TIENDA] Maximo ${MAX_SHOPS_PER_PLAYER} tiendas por jugador.`);
          back();
          return;
        }
        const hit = player.getBlockFromViewDirection({ maxDistance: 6 });
        const blk = hit?.block;
        if (!blk || (blk.typeId !== "minecraft:chest" && blk.typeId !== "minecraft:trapped_chest")) {
          player.sendMessage("§c[TIENDA] Mira directamente a un Cofre (max 6 bloques).");
          back();
          return;
        }
        const dimId = blk.dimension.id;
        const x = Math.floor(blk.location.x);
        const y = Math.floor(blk.location.y);
        const z = Math.floor(blk.location.z);
        if (ctx && typeof ctx.isVaultChestAt === "function" && ctx.isVaultChestAt(dimId, x, y, z, blk.typeId)) {
          player.sendMessage("§c[TIENDA] No puedes crear tiendas en la Boveda del Estado.");
          back();
          return;
        }
        if (ctx && typeof ctx.getClaimAt === "function") {
          const claim = ctx.getClaimAt(dimId, x, z);
          if (claim && !ctx.isClaimAdmin(player) && claim.ownerName !== player.name && !(claim.members || []).includes(player.name)) {
            player.sendMessage(`§c[TIENDA] Este cofre esta en la parcela de ${claim.ownerName}.`);
            back();
            return;
          }
        }
        const storeHere = getStoreZoneAt(dimId, x, y, z);
        if (storeHere && storeHere.ownerName !== player.name && !(ctx && ctx.isClaimAdmin && ctx.isClaimAdmin(player))) {
          player.sendMessage(`§c[TIENDA] Este cofre esta dentro de la tienda protegida de ${storeHere.ownerName}.`);
          back();
          return;
        }
        if (isChestShopAt(dimId, x, y, z, blk.typeId)) {
          player.sendMessage("§e[TIENDA] Este cofre ya es una tienda.");
          back();
          return;
        }

        const modal = new ModalFormData()
          .title("§a[NUEVO COFRE-TIENDA]§r")
          .textField("Nombre de la tienda (opcional)", "Ej: Palas Encantadas", `Tienda ${player.name}`)
          .textField("Cantidad por compra (1=herramienta/libro, hasta 64)", "Ej: 1", "1")
          .textField("Precio en Esmeraldas (1 a 5000)", "Ej: 8", "5");

        showFormSafely(player, modal).then((mr) => {
          if (!mr || mr.canceled || !mr.formValues) { back(); return; }
          const title = String(mr.formValues[0] || "").trim().slice(0, 32) || `Tienda ${player.name}`;
          const packQty = Math.max(1, Math.min(64, parseInt(String(mr.formValues[1]).trim(), 10) || 1));
          const price = Math.max(1, Math.min(5000, parseInt(String(mr.formValues[2]).trim(), 10) || 1));

          const list = loadShops();
          list.push({
            id: `T${Date.now().toString().slice(-6)}`,
            ownerName: player.name,
            dimId,
            x,
            y,
            z,
            packQty,
            price,
            title
          });
          saveShops(list);
          player.sendMessage(
            `§a[TIENDA] Cofre-Tienda "${title}" creada en X:${x}, Y:${y}, Z:${z} (${packQty}x por ${price} Em, 0% impuesto)!\n` +
            `§7Abre tu cofre normal para meter stock; agachate + toca el cofre para editar o quitar.`
          );
          try { player.playSound("random.orb", { volume: 1.0, pitch: 1.25 }); } catch (e) {}
          back();
        });
      } else if (res.selection === 1) {
        openStoreZonesMenu(player, isAdmin, ctx, back);
      } else if (res.selection === 2) {
        const zoneLines = zones.length === 0
          ? "§7Sin locales 3D registrados todavia."
          : zones.map((zc) => {
            const cx = Math.floor((zc.minX + zc.maxX) / 2);
            const cy = Math.floor((zc.minY + zc.maxY) / 2);
            const cz = Math.floor((zc.minZ + zc.maxZ) / 2);
            return `§d${zc.name} §7(${zc.ownerName})\n  §8Centro: X:${cx}, Y:${cy}, Z:${cz}`;
          }).join("\n");
        const shopLines = shops.length === 0
          ? "§7Sin cofres-tienda todavia."
          : shops.map((s) => `§e${s.title} §7(${s.ownerName})\n  §a${s.price} Em/${s.packQty}x §8| X:${s.x}, Y:${s.y}, Z:${s.z}`).join("\n");
        const dir = new ActionFormData()
          .title("§b[DIRECTORIO DE TIENDAS]§r")
          .body(`§d--- Locales Protegidos 3D ---\n${zoneLines}\n\n§a--- Cofres-Tienda (0%) ---\n${shopLines}`)
          .button("§7[Volver]", "textures/items/arrow");
        showFormSafely(player, dir).then(() => back());
      } else if (res.selection === 3) {
        openMyShopsMenu(player, isAdmin, back);
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}

function spawnStoreCornersVfx(dim, minX, maxX, minY, maxY, minZ, maxZ) {
  const pts = [
    { x: minX + 0.5, y: minY + 0.5, z: minZ + 0.5 },
    { x: maxX + 0.5, y: minY + 0.5, z: minZ + 0.5 },
    { x: minX + 0.5, y: minY + 0.5, z: maxZ + 0.5 },
    { x: maxX + 0.5, y: minY + 0.5, z: maxZ + 0.5 },
    { x: minX + 0.5, y: maxY + 0.5, z: minZ + 0.5 },
    { x: maxX + 0.5, y: maxY + 0.5, z: minZ + 0.5 },
    { x: minX + 0.5, y: maxY + 0.5, z: maxZ + 0.5 },
    { x: maxX + 0.5, y: maxY + 0.5, z: maxZ + 0.5 }
  ];
  for (const pt of pts) {
    try { dim.spawnParticle("minecraft:villager_happy", pt); } catch (e) {}
  }
}

function boxOverlapsVault(ctx, dimId, minX, maxX, minY, maxY, minZ, maxZ) {
  if (!ctx || typeof ctx.isInVaultZone !== "function") return false;
  const xs = [minX, Math.floor((minX + maxX) / 2), maxX];
  const ys = [minY, Math.floor((minY + maxY) / 2), maxY];
  const zs = [minZ, Math.floor((minZ + maxZ) / 2), maxZ];
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        if (ctx.isInVaultZone(dimId, x, y, z)) return true;
      }
    }
  }
  return false;
}

function openStoreZonesMenu(player, isAdmin, ctx, goBack) {
  const zones = loadStoreZones();
  const myZones = zones.filter((z) => z.ownerName === player.name);
  const myCap = isAdmin ? MAX_STORE_ZONES_ADMIN : MAX_STORE_ZONES_PER_PLAYER;
  const draftA = storeDraftCornerA.get(player.id);

  const form = new ActionFormData()
    .title("§d[ZONA DE TIENDA 3D (A -> B)]§r")
    .body(
      `§fTus locales: §d${myZones.length}/${myCap} §7(Global: ${zones.length}/${MAX_STORE_ZONES_GLOBAL})\n` +
      `§fEsquina A: ${draftA ? `§aX:${draftA.x}, Y:${draftA.y}, Z:${draftA.z}` : "§7Sin marcar"}\n` +
      `§7Tamano max: ${MAX_STORE_SPAN_XZ}x${MAX_STORE_SPAN_Y}x${MAX_STORE_SPAN_XZ} (vol max ${MAX_STORE_VOLUME})\n\n` +
      `§7Protege paredes, cofres normales, marcos y §emaniquies (Armor Stands)§7 contra robos y roturas. Tus clientes si pueden abrir puertas y comprar en Cofres-Tienda.`
    );

  const actions = [];
  form.button("§a[1. Fijar Esquina A (Aqui)]", "textures/items/soul_lantern");
  actions.push({ type: "setA" });
  form.button("§a[2. Fijar Esquina B y Registrar]", "textures/items/emerald");
  actions.push({ type: "setB" });

  for (const zc of myZones) {
    form.button(`§d${zc.name}\n§8(${zc.minX},${zc.minY},${zc.minZ}) -> (${zc.maxX},${zc.maxY},${zc.maxZ})`, "textures/items/name_tag");
    actions.push({ type: "manage", zone: zc });
  }
  if (isAdmin && zones.length > 0) {
    form.button(`§6[Admin: Todas las Zonas (${zones.length})]`, "textures/items/paper");
    actions.push({ type: "adminAll" });
  }
  form.button("§7[Volver]", "textures/items/arrow");
  actions.push({ type: "back" });

  const back = () => openStoreZonesMenu(player, isAdmin, ctx, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    const act = actions[res.selection];
    if (act.type === "setA") {
      const a = {
        dimId: player.dimension.id,
        x: Math.floor(player.location.x),
        y: Math.floor(player.location.y),
        z: Math.floor(player.location.z)
      };
      storeDraftCornerA.set(player.id, a);
      player.sendMessage(`§a[TIENDA 3D] Esquina A fijada en X:${a.x}, Y:${a.y}, Z:${a.z}. Ahora ve a la esquina opuesta (techo incluido) y pulsa [2. Fijar Esquina B y Registrar].`);
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
      back();
    } else if (act.type === "setB") {
      const a = storeDraftCornerA.get(player.id);
      if (!a) {
        player.sendMessage("§c[TIENDA 3D] Primero fija la Esquina A.");
        back();
        return;
      }
      if (a.dimId !== player.dimension.id) {
        player.sendMessage("§c[TIENDA 3D] La Esquina B debe estar en la misma dimension que la Esquina A.");
        back();
        return;
      }
      if (zones.length >= MAX_STORE_ZONES_GLOBAL) {
        player.sendMessage(`§c[TIENDA 3D] Limite global alcanzado (${MAX_STORE_ZONES_GLOBAL}).`);
        back();
        return;
      }
      if (myZones.length >= myCap) {
        player.sendMessage(`§c[TIENDA 3D] Has alcanzado tu limite de ${myCap} local(es) 3D.`);
        back();
        return;
      }

      const bx = Math.floor(player.location.x);
      const by = Math.floor(player.location.y);
      const bz = Math.floor(player.location.z);
      const minX = Math.min(a.x, bx);
      const maxX = Math.max(a.x, bx);
      const minY = Math.min(a.y, by);
      const maxY = Math.max(a.y, by);
      const minZ = Math.min(a.z, bz);
      const maxZ = Math.max(a.z, bz);
      const sx = maxX - minX + 1;
      const sy = maxY - minY + 1;
      const sz = maxZ - minZ + 1;
      const vol = sx * sy * sz;

      if (sx > MAX_STORE_SPAN_XZ || sz > MAX_STORE_SPAN_XZ || sy > MAX_STORE_SPAN_Y || vol > MAX_STORE_VOLUME) {
        player.sendMessage(`§c[TIENDA 3D] Zona demasiado grande (${sx}x${sy}x${sz} = ${vol} bloques). Maximo: ${MAX_STORE_SPAN_XZ}x${MAX_STORE_SPAN_Y}x${MAX_STORE_SPAN_XZ} y ${MAX_STORE_VOLUME} bloques.`);
        back();
        return;
      }

      if (boxOverlapsVault(ctx, a.dimId, minX, maxX, minY, maxY, minZ, maxZ)) {
        player.sendMessage("§c[TIENDA 3D] Esta zona se solapa con la Boveda del Estado.");
        back();
        return;
      }

      const candidate = { dimId: a.dimId, minX, maxX, minY, maxY, minZ, maxZ };
      const overlapStore = zones.find((zc) => zc.ownerName !== player.name && boxesOverlap3D(candidate, zc));
      if (overlapStore) {
        player.sendMessage(`§c[TIENDA 3D] Esta zona se solapa con la tienda "${overlapStore.name}" de ${overlapStore.ownerName}.`);
        back();
        return;
      }

      if (ctx && typeof ctx.getClaims === "function" && !isAdmin) {
        const claims = ctx.getClaims();
        for (const c of claims) {
          if (c.dimId !== a.dimId) continue;
          const isAllowedClaim = c.ownerName === player.name || (c.members || []).includes(player.name);
          if (isAllowedClaim) continue;
          const cMinX = Math.floor(c.x) - 8;
          const cMaxX = Math.floor(c.x) + 8;
          const cMinZ = Math.floor(c.z) - 8;
          const cMaxZ = Math.floor(c.z) + 8;
          if (minX <= cMaxX && maxX >= cMinX && minZ <= cMaxZ && maxZ >= cMinZ) {
            player.sendMessage(`§c[TIENDA 3D] Esta zona se solapa con la parcela de ${c.ownerName}.`);
            back();
            return;
          }
        }
      }

      const modal = new ModalFormData()
        .title("§d[REGISTRAR LOCAL 3D]§r")
        .textField("Nombre de tu Tienda / Local", "Ej: Armeria de Diamante", `Local ${player.name}`);
      showFormSafely(player, modal).then((mr) => {
        if (!mr || mr.canceled || !mr.formValues) { back(); return; }
        const name = String(mr.formValues[0] || "").trim().slice(0, 32) || `Local ${player.name}`;
        const freshZones = loadStoreZones();
        const newZone = {
          id: `Z${Date.now().toString().slice(-6)}`,
          ownerName: player.name,
          name,
          dimId: a.dimId,
          minX,
          maxX,
          minY,
          maxY,
          minZ,
          maxZ
        };
        freshZones.push(newZone);
        saveStoreZones(freshZones);
        storeDraftCornerA.delete(player.id);

        const standCount = refreshArmorStandsInZone(newZone);
        spawnStoreCornersVfx(player.dimension, minX, maxX, minY, maxY, minZ, maxZ);
        try { player.playSound("random.levelup", { volume: 0.9, pitch: 1.2 }); } catch (e) {}
        player.sendMessage(
          `§a[TIENDA 3D] Local "${name}" registrado!\n` +
          `§fArea: §e(${minX},${minY},${minZ}) -> (${maxX},${maxY},${maxZ}) §7(${sx}x${sy}x${sz})\n` +
          `§fManiquies (Armor Stands) protegidos ahora: §b${standCount}`
        );
        back();
      });
    } else if (act.type === "manage") {
      openSingleStoreZoneMenu(player, act.zone, isAdmin, back);
    } else if (act.type === "adminAll") {
      openAdminAllStoreZonesMenu(player, isAdmin, back);
    } else {
      goBack();
    }
  });
}

function openAdminAllStoreZonesMenu(player, isAdmin, goBack) {
  const zones = loadStoreZones();
  const form = new ActionFormData()
    .title("§6[ADMIN: ZONAS DE TIENDA 3D]§r")
    .body(`§fTotal registradas: §d${zones.length}/${MAX_STORE_ZONES_GLOBAL}`);
  for (const zc of zones) {
    form.button(`§d${zc.name} §7(${zc.ownerName})\n§8(${zc.minX},${zc.minY},${zc.minZ}) -> (${zc.maxX},${zc.maxY},${zc.maxZ})`, "textures/items/name_tag");
  }
  form.button("§7[Volver]", "textures/items/arrow");
  const back = () => openAdminAllStoreZonesMenu(player, isAdmin, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection < zones.length) {
      openSingleStoreZoneMenu(player, zones[res.selection], isAdmin, back);
    } else {
      goBack();
    }
  });
}

function openSingleStoreZoneMenu(player, zone, isAdmin, goBack) {
  const sx = zone.maxX - zone.minX + 1;
  const sy = zone.maxY - zone.minY + 1;
  const sz = zone.maxZ - zone.minZ + 1;
  const shopsInside = loadShops().filter(
    (s) =>
      s.dimId === zone.dimId &&
      s.x >= zone.minX && s.x <= zone.maxX &&
      s.y >= zone.minY && s.y <= zone.maxY &&
      s.z >= zone.minZ && s.z <= zone.maxZ
  ).length;
  const standsInside = refreshArmorStandsInZone(zone);

  const form = new ActionFormData()
    .title(`§d[${zone.name}]§r`)
    .body(
      `§fDueno: §e${zone.ownerName}\n` +
      `§fEsquinas: §7(${zone.minX},${zone.minY},${zone.minZ}) -> (${zone.maxX},${zone.maxY},${zone.maxZ})\n` +
      `§fTamano: §b${sx}x${sy}x${sz} §7(${sx * sy * sz} bloques)\n` +
      `§fCofres-Tienda dentro: §a${shopsInside}\n` +
      `§fManiquies protegidos (cargados): §b${standsInside}`
    )
    .button("§e[Renombrar Local]", "textures/items/name_tag")
    .button("§c[Eliminar Zona de Tienda]", "textures/blocks/barrier")
    .button("§7[Volver]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) {
      const modal = new ModalFormData()
        .title("§e[RENOMBRAR LOCAL]§r")
        .textField("Nuevo nombre del local", "Ej: Tienda de Armaduras", zone.name);
      showFormSafely(player, modal).then((mr) => {
        if (!mr || mr.canceled || !mr.formValues) { goBack(); return; }
        const newName = String(mr.formValues[0] || "").trim().slice(0, 32);
        if (newName) {
          const list = loadStoreZones();
          const target = list.find((z) => z.id === zone.id);
          if (target) {
            target.name = newName;
            saveStoreZones(list);
            player.sendMessage(`§a[TIENDA 3D] Local renombrado a "${newName}".`);
          }
        }
        goBack();
      });
    } else if (res.selection === 1) {
      const list = loadStoreZones().filter((z) => z.id !== zone.id);
      saveStoreZones(list);
      for (const [eid, snap] of standSnapshots.entries()) {
        if (snap.storeId === zone.id) {
          deleteStandStructure(snap.dimId, snap.structId);
          standSnapshots.delete(eid);
        }
      }
      player.sendMessage(`§e[TIENDA 3D] Zona "${zone.name}" eliminada (los bloques, cofres y maniquies siguen ahi).`);
      goBack();
    } else {
      goBack();
    }
  });
}

function openMyShopsMenu(player, isAdmin, goBack) {
  const myShops = loadShops().filter((s) => s.ownerName === player.name);
  const payouts = loadPayouts();
  const dueEm = Math.floor(Number(payouts[player.name] || 0));

  const form = new ActionFormData()
    .title("§e[MIS TIENDAS]§r")
    .body(`§fTiendas activas: §e${myShops.length}/${MAX_SHOPS_PER_PLAYER}\n§fCobro pendiente: §a${dueEm} Esmeraldas`);

  const actions = [];
  if (dueEm > 0) {
    form.button(`§a[Cobrar ${dueEm} Esmeraldas]`, "textures/items/emerald");
    actions.push({ type: "claim" });
  }
  for (const s of myShops) {
    form.button(`§e${s.title} §7(${s.x}, ${s.y}, ${s.z})`, "textures/items/paper");
    actions.push({ type: "manage", shop: s });
  }
  form.button("§7[Volver]", "textures/items/arrow");
  actions.push({ type: "back" });

  const back = () => openMyShopsMenu(player, isAdmin, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    const act = actions[res.selection];
    if (act.type === "claim") {
      const map = loadPayouts();
      const amount = Math.floor(Number(map[player.name] || 0));
      if (amount > 0) {
        delete map[player.name];
        savePayouts(map);
        giveEmeraldsSafe(player, amount);
        player.sendMessage(`§a[TIENDA] Cobraste §e${amount} Esmeraldas§a!`);
      }
      back();
    } else if (act.type === "manage") {
      openOwnerShopManageMenu(player, act.shop, isAdmin);
    } else {
      goBack();
    }
  });
}
