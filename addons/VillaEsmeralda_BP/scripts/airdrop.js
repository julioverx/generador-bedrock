import { world, system, ItemStack, EnchantmentType, BlockPermutation } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - AIRDROP (COFRE DEL CIELO - 1 A LA VEZ)
// Drops 1 random loot chest on solid Overworld ground outside claims.
// Auto-spawns every 6 real hours if none active; expires in 30 minutes.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const AIRDROP_KEY = "villa_airdrop_state";
const AIRDROP_LAST_TS_KEY = "villa_airdrop_last_ts";
const AUTO_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 real hours
const AIRDROP_DURATION_MS = 30 * 60 * 1000;  // 30 minutes
const TMP_TICKING_AREA = "villa_airdrop_tmp";

let airdropCtx = null;
let airdropSpawning = false;
let stateCache = undefined;

export function getAirdropState() {
  if (stateCache !== undefined) return stateCache;
  try {
    const raw = world.getDynamicProperty(AIRDROP_KEY);
    if (!raw || typeof raw !== "string") {
      stateCache = null;
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.x !== "number" || typeof parsed.y !== "number" || typeof parsed.z !== "number") {
      stateCache = null;
      return null;
    }
    stateCache = parsed;
    return stateCache;
  } catch (e) {
    stateCache = null;
    return null;
  }
}

function setAirdropState(state) {
  stateCache = state || null;
  try {
    world.setDynamicProperty(AIRDROP_KEY, state ? JSON.stringify(state) : "");
  } catch (e) {}
}

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function formatTimeLeft(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}m ${sec < 10 ? "0" : ""}${sec}s`;
}

function clearChestAt(x, y, z) {
  try {
    const dim = world.getDimension("minecraft:overworld");
    const block = dim.getBlock({ x, y, z });
    if (block && block.typeId === "minecraft:chest") {
      const inv = block.getComponent("minecraft:inventory")?.container;
      if (inv) {
        for (let i = 0; i < inv.size; i++) {
          try { inv.setItem(i, undefined); } catch (e) {}
        }
      }
      block.setPermutation(BlockPermutation.resolve("minecraft:air"));
    }
  } catch (e) {}
}

function makeEnchantedBook(encId, level) {
  try {
    const book = new ItemStack("minecraft:enchanted_book", 1);
    const enc = book.getComponent("minecraft:enchantable");
    if (enc) {
      enc.addEnchantment({ type: new EnchantmentType(encId), level });
    }
    return book;
  } catch (e) {
    return null;
  }
}

function fillAirdropChest(container) {
  const books = [
    { id: "unbreaking", level: 3 },
    { id: "mending", level: 1 },
    { id: "efficiency", level: 4 },
    { id: "sharpness", level: 4 },
    { id: "protection", level: 4 },
    { id: "fortune", level: 3 }
  ];
  const bonuses = [
    { typeId: "minecraft:totem_of_undying", qty: 1 },
    { typeId: "minecraft:netherite_scrap", qty: 2 },
    { typeId: "minecraft:emerald_block", qty: 3 },
    { typeId: "minecraft:name_tag", qty: 2 }
  ];

  const items = [
    new ItemStack("minecraft:emerald", randInt(16, 32)),
    new ItemStack("minecraft:golden_apple", randInt(2, 4)),
    new ItemStack("minecraft:diamond_block", randInt(1, 2)),
    new ItemStack("minecraft:firework_rocket", randInt(16, 32))
  ];

  const chosenBook = books[Math.floor(Math.random() * books.length)];
  const bookStack = makeEnchantedBook(chosenBook.id, chosenBook.level);
  if (bookStack) items.push(bookStack);

  const bonus = bonuses[Math.floor(Math.random() * bonuses.length)];
  try {
    items.push(new ItemStack(bonus.typeId, bonus.qty));
  } catch (e) {}

  for (let i = 0; i < items.length; i++) {
    try {
      const slot = Math.min(container.size - 1, i * 2 + 2);
      container.setItem(slot, items[i]);
    } catch (e) {
      try { container.addItem(items[i]); } catch (_) {}
    }
  }
}

function removeTmpTickingArea(dim) {
  try {
    dim.runCommandAsync(`tickingarea remove ${TMP_TICKING_AREA}`).catch(() => {});
  } catch (e) {}
}

export function cancelActiveAirdrop(admin = null) {
  const cur = getAirdropState();
  if (!cur) {
    if (admin && admin.isValid()) {
      admin.sendMessage("§e[AIRDROP] No hay ningun cofre activo ahora mismo.");
    }
    return false;
  }
  const dim = world.getDimension("minecraft:overworld");
  clearChestAt(cur.x, cur.y, cur.z);
  setAirdropState(null);
  if (admin && admin.isValid()) {
    admin.sendMessage("§a[AIRDROP] Cofre del Cielo cancelado y retirado.");
  }
  try {
    dim.runCommandAsync(`tickingarea remove ${TMP_TICKING_AREA}`).catch(() => {});
  } catch (e) {}
  return true;
}

export async function spawnAirdropNow(initiator = null, ctx = null) {
  if (airdropSpawning) {
    if (initiator && initiator.isValid()) {
      initiator.sendMessage("§e[AIRDROP] Ya se esta preparando un lanzamiento. Espera un segundo.");
    }
    return false;
  }

  const useCtx = ctx || airdropCtx;
  airdropSpawning = true;
  const dim = world.getDimension("minecraft:overworld");

  try {
    // Strictly 1 chest at a time: clear previous active airdrop first
    const prev = getAirdropState();
    if (prev) {
      clearChestAt(prev.x, prev.y, prev.z);
      setAirdropState(null);
    }

    // Choose Overworld anchor
    let anchor = { x: 1550, z: -965 };
    if (initiator && initiator.isValid() && initiator.dimension.id === "minecraft:overworld") {
      anchor = { x: initiator.location.x, z: initiator.location.z };
    } else {
      const owPlayers = world.getAllPlayers().filter((p) => p && p.isValid() && p.dimension.id === "minecraft:overworld");
      if (owPlayers.length > 0) {
        const pick = owPlayers[Math.floor(Math.random() * owPlayers.length)];
        anchor = { x: pick.location.x, z: pick.location.z };
      }
    }

    let placed = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 140 + Math.random() * 340; // 140..480 blocks
      const tx = Math.floor(anchor.x + Math.cos(angle) * dist);
      const tz = Math.floor(anchor.z + Math.sin(angle) * dist);

      // Avoid protected Soul Lantern claims
      if (useCtx && typeof useCtx.getClaimAt === "function") {
        try {
          if (useCtx.getClaimAt("minecraft:overworld", tx, tz)) continue;
        } catch (e) {}
      }

      try {
        removeTmpTickingArea(dim);
        await dim.runCommandAsync(`tickingarea add circle ${tx} 64 ${tz} 1 ${TMP_TICKING_AREA}`);
        await new Promise((resolve) => system.runTimeout(resolve, 12));

        let safeY = null;
        for (let y = 140; y >= 56; y--) {
          let floor = null;
          let above1 = null;
          let above2 = null;
          try {
            floor = dim.getBlock({ x: tx, y, z: tz });
            above1 = dim.getBlock({ x: tx, y: y + 1, z: tz });
            above2 = dim.getBlock({ x: tx, y: y + 2, z: tz });
          } catch (e) {
            continue;
          }
          if (!floor || !above1 || !above2) continue;
          const floorId = floor.typeId || "";
          const solid = !floor.isAir && !floor.isLiquid && !floorId.includes("leaves") && !floorId.includes("water") && !floorId.includes("lava");
          if (solid && above1.isAir && above2.isAir) {
            safeY = y + 1;
            break;
          }
        }

        if (safeY === null) continue;

        const chestBlock = dim.getBlock({ x: tx, y: safeY, z: tz });
        if (!chestBlock) continue;
        chestBlock.setPermutation(BlockPermutation.resolve("minecraft:chest"));
        const container = chestBlock.getComponent("minecraft:inventory")?.container;
        if (container) {
          fillAirdropChest(container);
        }
        placed = { x: tx, y: safeY, z: tz };
        break;
      } catch (e) {
      } finally {
        removeTmpTickingArea(dim);
      }
    }

    if (!placed) {
      if (initiator && initiator.isValid()) {
        initiator.sendMessage("§c[AIRDROP] No se encontro terreno seguro tras 4 intentos. Intenta de nuevo.");
      }
      return false;
    }

    const now = Date.now();
    const state = {
      x: placed.x,
      y: placed.y,
      z: placed.z,
      spawnedAt: now,
      expiresAt: now + AIRDROP_DURATION_MS
    };
    setAirdropState(state);
    world.setDynamicProperty(AIRDROP_LAST_TS_KEY, now);

    world.sendMessage(
      `\n§6§l===========================================§r\n` +
      `§e§l[AIRDROP: COFRE DEL CIELO]§r\n` +
      `§f¡Ha caido un cofre con botin raro en el Overworld!\n` +
      `§fCoordenadas: §aX:${placed.x}  Y:${placed.y}  Z:${placed.z}\n` +
      `§7Disponible durante §e30 minutos§7. ¡Solo el primero se lo lleva!\n` +
      `§6===========================================§r\n`
    );

    for (const p of world.getAllPlayers()) {
      try {
        if (!p || !p.isValid()) continue;
        p.playSound("beacon.activate", { volume: 0.9, pitch: 1.2 });
        p.onScreenDisplay.setTitle("§6§l[AIRDROP ACTIVO]§r", {
          subtitle: `§aX:${placed.x} Y:${placed.y} Z:${placed.z} §7(30m)`,
          fadeInDuration: 5,
          stayDuration: 55,
          fadeOutDuration: 15
        });
      } catch (e) {}
    }

    if (useCtx && typeof useCtx.sendDiscordEvent === "function") {
      useCtx.sendDiscordEvent(
        "public",
        "Airdrop: Cofre del Cielo Activo!",
        `Ha caido un **Cofre del Cielo** con botin raro en el Overworld.\nCoordenadas: **X:${placed.x}, Y:${placed.y}, Z:${placed.z}**\nTiempo disponible: **30 minutos**. El primero que lo abra se lo lleva!`,
        15844367
      );
    }

    return true;
  } catch (e) {
    removeTmpTickingArea(dim);
    return false;
  } finally {
    removeTmpTickingArea(dim);
    airdropSpawning = false;
  }
}

function handleClaim(player, block) {
  const cur = getAirdropState();
  if (!cur || !block || !player || !player.isValid()) return;
  if (block.dimension.id !== "minecraft:overworld") return;
  if (Math.floor(block.location.x) !== cur.x || Math.floor(block.location.y) !== cur.y || Math.floor(block.location.z) !== cur.z) {
    return;
  }

  setAirdropState(null);
  try {
    player.playSound("random.levelup", { volume: 1.0, pitch: 1.2 });
    const dim = player.dimension;
    for (let i = 0; i < 16; i++) {
      dim.spawnParticle("minecraft:totem_particle", {
        x: cur.x + 0.5 + (Math.random() - 0.5) * 1.4,
        y: cur.y + 0.8 + Math.random() * 1.6,
        z: cur.z + 0.5 + (Math.random() - 0.5) * 1.4
      });
    }
  } catch (e) {}

  world.sendMessage(`§6[AIRDROP] §a${player.name} §fencontro y reclamo el §eCofre del Cielo§f en §7X:${cur.x} Y:${cur.y} Z:${cur.z}§f!`);
  if (airdropCtx && typeof airdropCtx.sendDiscordEvent === "function") {
    airdropCtx.sendDiscordEvent(
      "public",
      "Airdrop Reclamado!",
      `**${player.name}** fue el primero en encontrar el **Cofre del Cielo** en **X:${cur.x}, Y:${cur.y}, Z:${cur.z}**!`,
      3066993
    );
  }
}

export function initAirdrop(ctx) {
  airdropCtx = ctx;

  // Clean up any stale temporary tickingarea on boot
  system.runTimeout(() => {
    removeTmpTickingArea(world.getDimension("minecraft:overworld"));
  }, 80);

  world.afterEvents.playerInteractWithBlock.subscribe((event) => {
    try {
      handleClaim(event.player, event.block);
    } catch (e) {}
  });

  world.afterEvents.playerBreakBlock.subscribe((event) => {
    try {
      handleClaim(event.player, event.block);
    } catch (e) {}
  });

  // Lightweight flare beacon (every 10 ticks): ONLY runs when active AND a player is within 85 blocks
  system.runInterval(() => {
    const cur = getAirdropState();
    if (!cur) return;
    try {
      const dim = world.getDimension("minecraft:overworld");
      let someoneNear = false;
      for (const p of world.getAllPlayers()) {
        if (!p || !p.isValid() || p.dimension.id !== "minecraft:overworld") continue;
        const dx = p.location.x - cur.x;
        const dz = p.location.z - cur.z;
        if (dx * dx + dz * dz <= 7225) { // 85 * 85
          someoneNear = true;
          break;
        }
      }
      if (!someoneNear) return;
      for (let h = 1; h <= 14; h += 2) {
        dim.spawnParticle("minecraft:totem_particle", { x: cur.x + 0.5, y: cur.y + h, z: cur.z + 0.5 });
      }
      dim.spawnParticle("minecraft:lava_particle", { x: cur.x + 0.5, y: cur.y + 1.5, z: cur.z + 0.5 });
    } catch (e) {}
  }, 10);

  // Expiration & 6-hour auto-spawn check (every 1 min / 1200 ticks)
  system.runInterval(() => {
    try {
      const now = Date.now();
      const cur = getAirdropState();
      if (cur) {
        if (now >= cur.expiresAt) {
          clearChestAt(cur.x, cur.y, cur.z);
          setAirdropState(null);
          world.sendMessage(`§e[AIRDROP] §7El Cofre del Cielo en X:${cur.x} Y:${cur.y} Z:${cur.z} expiro sin ser reclamado.`);
        }
        return;
      }

      const lastTs = Number(world.getDynamicProperty(AIRDROP_LAST_TS_KEY)) || 0;
      if (!lastTs) {
        world.setDynamicProperty(AIRDROP_LAST_TS_KEY, now);
        return;
      }
      if (now - lastTs < AUTO_INTERVAL_MS) return;

      const owPlayers = world.getAllPlayers().filter((p) => p && p.isValid() && p.dimension.id === "minecraft:overworld");
      if (owPlayers.length === 0) return;

      spawnAirdropNow(null, airdropCtx);
    } catch (e) {}
  }, 1200);
}

export function openAirdropStatusMenu(player, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const cur = getAirdropState();
    const now = Date.now();
    const lastTs = Number(world.getDynamicProperty(AIRDROP_LAST_TS_KEY)) || now;
    const nextInMs = Math.max(0, lastTs + AUTO_INTERVAL_MS - now);

    const form = new ActionFormData();
    form.title("§6[AIRDROP: COFRE DEL CIELO]§r");
    if (cur) {
      form.body(
        `§aACTIVO AHORA MISMO! (1 cofre en el mapa)\n\n` +
        `§fDimension: §eOverworld\n` +
        `§fCoordenadas: §aX:${cur.x}  Y:${cur.y}  Z:${cur.z}\n` +
        `§fTiempo restante: §e${formatTimeLeft(cur.expiresAt - now)}\n\n` +
        `§7Busca la columna de particulas doradas. El primero que lo abra se lleva el botin raro!`
      );
    } else {
      form.body(
        `§7No hay ningun Cofre del Cielo activo ahora.\n\n` +
        `§fProximo lanzamiento automatico en: §e${formatTimeLeft(nextInMs)}\n` +
        `§7(Cada 6 horas reales cae 1 cofre aleatorio fuera de parcelas protegidas.)`
      );
    }
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
    showFormSafely(player, form).then(() => {
      if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

export function openAdminAirdropMenu(admin, ctx, goBack) {
  try {
    if (!admin || !admin.isValid()) return;
    const cur = getAirdropState();
    const now = Date.now();
    const form = new ActionFormData();
    form.title("§6[ADMIN: AIRDROP DEL CIELO]§r");
    form.body(
      cur
        ? `§aCofre activo: §fX:${cur.x} Y:${cur.y} Z:${cur.z}\n§fExpira en: §e${formatTimeLeft(cur.expiresAt - now)}\n§7Lanzar uno nuevo reemplazara el anterior (max 1 a la vez).`
        : `§7Sin cofre activo.\n§7Al lanzar uno, caera a 140-480 bloques en el Overworld fuera de parcelas.`
    );
    form.button("§a[Lanzar 1 Cofre Ahora]", "textures/items/fireworks");
    if (cur) {
      form.button("§c[Cancelar / Retirar Cofre]", "textures/blocks/barrier");
    }
    form.button("§7[Volver]", "textures/items/arrow");

    const back = () => openAdminAirdropMenu(admin, ctx, goBack);
    showFormSafely(admin, form).then(async (res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        admin.sendMessage("§e[AIRDROP] Buscando terreno seguro en el Overworld...");
        await spawnAirdropNow(admin, ctx || airdropCtx);
        back();
      } else if (cur && res.selection === 1) {
        cancelActiveAirdrop(admin);
        back();
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}
