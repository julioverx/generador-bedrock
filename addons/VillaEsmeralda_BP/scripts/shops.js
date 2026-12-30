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
const MAX_SHOPS_GLOBAL = 60;
const MAX_SHOPS_PER_PLAYER = 6;

let shopsCtx = null;
let shopsCache = null;
const shopInteractCooldown = new Map();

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
    const payouts = loadPayouts();
    const dueEm = Math.floor(Number(payouts[player.name] || 0));

    const form = new ActionFormData()
      .title("§a[COFRES-TIENDA - 0% IMP.]§r")
      .body(
        `§fTiendas activas en la Villa: §a${shops.length}/${MAX_SHOPS_GLOBAL}\n` +
        `§fTus tiendas: §e${myShops.length}/${MAX_SHOPS_PER_PLAYER}` +
        (dueEm > 0 ? `\n§aCobro pendiente: §e${dueEm} Esmeraldas` : "") +
        `\n\n§7Soporta herramientas encantadas (palas, picos, libros) y bloques por stack.\n` +
        `§7Para crear: mira directamente tu Cofre (no Boveda) y pulsa Crear.`
      )
      .button("§a[+ Crear Cofre-Tienda (Mirar Cofre)]", "textures/items/emerald")
      .button(`§b[Directorio de Tiendas (${shops.length})]`, "textures/items/map_filled")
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
        const lines = shops.length === 0
          ? "§7No hay tiendas fisicas todavia."
          : shops.map((s) => `§e${s.title} §7(${s.ownerName})\n  §a${s.price} Em/${s.packQty}x §8| X:${s.x}, Y:${s.y}, Z:${s.z}`).join("\n\n");
        const dir = new ActionFormData()
          .title("§b[DIRECTORIO DE TIENDAS]§r")
          .body(lines)
          .button("§7[Volver]", "textures/items/arrow");
        showFormSafely(player, dir).then(() => back());
      } else if (res.selection === 2) {
        openMyShopsMenu(player, isAdmin, back);
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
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
