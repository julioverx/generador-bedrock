import { world, system, ItemStack, EnchantmentType } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - CASA DE SUBASTAS (OPCIONAL)
// Face-to-face trading remains 100% free with zero tax.
// Auction House provides safe Clock listings with 5% tax
// (min 1 Emerald) deposited directly into the 3D Vault.
// Rejects official Mythic Relics to prevent loss/exploits.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const AUCTIONS_KEY = "villa_auctions_list";
const PAYOUTS_KEY = "villa_auction_payouts";
const RETURNS_KEY = "villa_auction_returns";
const MAX_ACTIVE_LISTINGS = 15;
const MAX_PER_PLAYER = 3;
const LISTING_TTL_MS = 48 * 60 * 60 * 1000; // 48 hours

let auctionCtx = null;

function loadJson(key, fallback) {
  try {
    const raw = world.getDynamicProperty(key);
    if (!raw || typeof raw !== "string") return fallback;
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function saveJson(key, val) {
  try {
    world.setDynamicProperty(key, JSON.stringify(val));
  } catch (e) {}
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
      const it = inv.getItem(i);
      if (isPlainItem(it, typeId)) total += it.amount;
    }
  } catch (e) {}
  return total;
}

function removePlainItem(player, typeId, amount) {
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv || countPlainItem(player, typeId) < amount) return false;
    let rem = amount;
    for (let i = 0; i < inv.size && rem > 0; i++) {
      const it = inv.getItem(i);
      if (!isPlainItem(it, typeId)) continue;
      if (it.amount <= rem) {
        rem -= it.amount;
        inv.setItem(i, undefined);
      } else {
        it.amount -= rem;
        inv.setItem(i, it);
        rem = 0;
      }
    }
    return rem === 0;
  } catch (e) {
    return false;
  }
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

function serializeItem(item, amountOverride) {
  const enchants = [];
  try {
    const ec = item.getComponent("minecraft:enchantable");
    if (ec && typeof ec.getEnchantments === "function") {
      for (const e of ec.getEnchantments()) {
        if (e && e.type && e.type.id) {
          enchants.push({ id: e.type.id, level: e.level || 1 });
        }
      }
    }
  } catch (e) {}
  let damage = 0;
  try {
    const dur = item.getComponent("minecraft:durability");
    if (dur && typeof dur.damage === "number" && dur.damage > 0) {
      damage = Math.floor(dur.damage);
    }
  } catch (e) {}
  return {
    typeId: item.typeId,
    amount: amountOverride,
    nameTag: item.nameTag ? String(item.nameTag).slice(0, 64) : "",
    enchants,
    damage
  };
}

function giveSerializedItem(player, data) {
  try {
    const item = new ItemStack(data.typeId, Math.max(1, Math.min(64, data.amount || 1)));
    if (data.nameTag) item.nameTag = data.nameTag;
    if (Array.isArray(data.enchants) && data.enchants.length > 0) {
      const ec = item.getComponent("minecraft:enchantable");
      if (ec) {
        for (const enc of data.enchants) {
          try {
            ec.addEnchantment({ type: new EnchantmentType(enc.id), level: enc.level });
          } catch (e) {}
        }
      }
    }
    if (data.damage && data.damage > 0) {
      try {
        const dur = item.getComponent("minecraft:durability");
        if (dur && typeof dur.maxDurability === "number" && dur.maxDurability > 1) {
          dur.damage = Math.max(0, Math.min(dur.maxDurability - 1, Math.floor(data.damage)));
        }
      } catch (e) {}
    }
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (inv) {
      const left = inv.addItem(item);
      if (left) {
        player.dimension.spawnItem(left, player.location);
      }
    }
    return true;
  } catch (e) {
    return false;
  }
}

function formatItemLabel(l) {
  const base = l.nameTag ? l.nameTag : l.typeId.replace("minecraft:", "");
  const ench = Array.isArray(l.enchants) && l.enchants.length > 0 ? ` [${l.enchants.length} enc.]` : "";
  return `${l.amount}x ${base}${ench}`;
}

function queueEmeraldPayout(sellerName, amount) {
  if (amount <= 0) return;
  const payouts = loadJson(PAYOUTS_KEY, {});
  payouts[sellerName] = (payouts[sellerName] || 0) + amount;
  saveJson(PAYOUTS_KEY, payouts);
}

function queueItemReturn(ownerName, itemData) {
  const returns = loadJson(RETURNS_KEY, []);
  returns.push({ ownerName, itemData });
  saveJson(RETURNS_KEY, returns);
}

function deliverPendingForPlayer(player, notifyEmpty = false) {
  if (!player || !player.isValid()) return;
  let deliveredAny = false;

  const payouts = loadJson(PAYOUTS_KEY, {});
  const dueEm = Math.floor(Number(payouts[player.name] || 0));
  if (dueEm > 0) {
    delete payouts[player.name];
    saveJson(PAYOUTS_KEY, payouts);
    let rem = dueEm;
    while (rem > 0) {
      const take = Math.min(64, rem);
      giveSerializedItem(player, { typeId: "minecraft:emerald", amount: take, nameTag: "", enchants: [] });
      rem -= take;
    }
    player.sendMessage(`§a[SUBASTAS] Recibiste §e${dueEm} Esmeraldas §ade tus ventas.`);
    deliveredAny = true;
  }

  const returns = loadJson(RETURNS_KEY, []);
  const mine = returns.filter((r) => r.ownerName === player.name);
  if (mine.length > 0) {
    const rest = returns.filter((r) => r.ownerName !== player.name);
    saveJson(RETURNS_KEY, rest);
    for (const r of mine) {
      giveSerializedItem(player, r.itemData);
      player.sendMessage(`§e[SUBASTAS] Te devolvimos: §f${formatItemLabel(r.itemData)}.`);
    }
    deliveredAny = true;
  }

  if (notifyEmpty && !deliveredAny) {
    player.sendMessage("§7[SUBASTAS] No tienes cobros ni devoluciones pendientes.");
  }
}

function pruneExpiredListings() {
  const now = Date.now();
  const list = loadJson(AUCTIONS_KEY, []);
  const keep = [];
  let changed = false;
  for (const l of list) {
    if (now >= l.expiresAt) {
      queueItemReturn(l.sellerName, l);
      changed = true;
    } else {
      keep.push(l);
    }
  }
  if (changed) saveJson(AUCTIONS_KEY, keep);
}

export function initAuctions(ctx) {
  auctionCtx = ctx;

  world.afterEvents.playerSpawn.subscribe((event) => {
    system.runTimeout(() => {
      try { deliverPendingForPlayer(event.player, false); } catch (e) {}
    }, 60);
  });

  system.runInterval(() => {
    try { pruneExpiredListings(); } catch (e) {}
  }, 1200);
}

export function openAuctionMenu(player, goBack) {
  try {
    if (!player || !player.isValid()) return;
    pruneExpiredListings();
    const list = loadJson(AUCTIONS_KEY, []);
    const payouts = loadJson(PAYOUTS_KEY, {});
    const returns = loadJson(RETURNS_KEY, []).filter((r) => r.ownerName === player.name);
    const dueEm = Math.floor(Number(payouts[player.name] || 0));

    const form = new ActionFormData();
    form.title("§e[CASA DE SUBASTAS]§r");
    form.body(
      `§fPublicaciones activas: §a${list.length}/${MAX_ACTIVE_LISTINGS}\n` +
      `§7El comercio cara a cara es 100% libre y gratis.\n` +
      `§7Esta tienda es opcional: §e5% impuesto §7(min 1 Esmeralda) va a la Boveda del Estado.\n` +
      (dueEm > 0 || returns.length > 0
        ? `\n§aTienes cobros/devoluciones pendientes! (${dueEm} Em, ${returns.length} items)`
        : "")
    );

    form.button(`§a[Ver Tienda / Comprar (${list.length})]`, "textures/items/emerald");
    form.button("§e[Publicar Objeto del Inventario]", "textures/items/gold_ingot");
    form.button("§b[Mis Publicaciones / Cobros]", "textures/items/paper");
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");

    const back = () => openAuctionMenu(player, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) openBrowseMenu(player, back);
      else if (res.selection === 1) openSellPickerMenu(player, back);
      else if (res.selection === 2) openMyListingsMenu(player, back);
      else if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

function openBrowseMenu(player, goBack) {
  const list = loadJson(AUCTIONS_KEY, []);
  const form = new ActionFormData();
  form.title("§a[TIENDA DE SUBASTAS]§r");
  if (list.length === 0) {
    form.body("§7No hay articulos en venta en este momento.");
    form.button("§7[Volver]", "textures/items/arrow");
    showFormSafely(player, form).then(() => goBack());
    return;
  }
  form.body(`§fTienes §a${countPlainItem(player, "minecraft:emerald")} Esmeraldas§f.\nElige un articulo:`);
  for (const l of list) {
    form.button(`§f${formatItemLabel(l)}\n§a${l.price} Em §8| ${l.sellerName}`, "textures/items/emerald");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openBrowseMenu(player, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection < list.length) {
      openConfirmBuyMenu(player, list[res.selection].id, back);
    } else {
      goBack();
    }
  });
}

function openConfirmBuyMenu(player, listingId, goBack) {
  const list = loadJson(AUCTIONS_KEY, []);
  const l = list.find((x) => x.id === listingId);
  if (!l) {
    player.sendMessage("§e[SUBASTAS] Ese articulo ya no esta disponible.");
    goBack();
    return;
  }
  const tax = Math.max(1, Math.floor(l.price * 0.05));
  const net = Math.max(1, l.price - tax);
  const encText = Array.isArray(l.enchants) && l.enchants.length > 0
    ? "\n§bEncantamientos: §f" + l.enchants.map((e) => `${e.id.replace("minecraft:", "")} ${e.level}`).join(", ")
    : "";

  const form = new ActionFormData();
  form.title("§a[CONFIRMAR COMPRA]§r");
  form.body(
    `§fObjeto: §e${formatItemLabel(l)}${encText}\n` +
    `§fVendedor: §e${l.sellerName}\n` +
    `§fPrecio: §a${l.price} Esmeraldas\n` +
    `§7(Impuesto 5% -> Boveda: ${tax} Em | Vendedor recibe: ${net} Em)`
  );
  if (l.sellerName === player.name) {
    form.button("§c[Cancelar Mi Publicacion]", "textures/blocks/barrier");
  } else {
    form.button("§a[COMPRAR AHORA]", "textures/items/emerald");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection !== 0) {
      goBack();
      return;
    }

    const freshList = loadJson(AUCTIONS_KEY, []);
    const idx = freshList.findIndex((x) => x.id === listingId);
    if (idx === -1) {
      player.sendMessage("§e[SUBASTAS] Ese articulo ya fue vendido o retirado.");
      goBack();
      return;
    }
    const target = freshList[idx];

    if (target.sellerName === player.name) {
      freshList.splice(idx, 1);
      saveJson(AUCTIONS_KEY, freshList);
      giveSerializedItem(player, target);
      player.sendMessage(`§e[SUBASTAS] Retiraste tu publicacion: §f${formatItemLabel(target)}`);
      goBack();
      return;
    }

    if (!removePlainItem(player, "minecraft:emerald", target.price)) {
      player.sendMessage(`§c[SUBASTAS] Necesitas §a${target.price} Esmeraldas §cpara comprar esto.`);
      goBack();
      return;
    }

    freshList.splice(idx, 1);
    saveJson(AUCTIONS_KEY, freshList);
    giveSerializedItem(player, target);

    const seller = world.getAllPlayers().find((p) => p && p.isValid() && p.name === target.sellerName);
    if (seller) {
      let rem = net;
      while (rem > 0) {
        const take = Math.min(64, rem);
        giveSerializedItem(seller, { typeId: "minecraft:emerald", amount: take, nameTag: "", enchants: [] });
        rem -= take;
      }
      seller.sendMessage(`§a[SUBASTAS] §e${player.name} §fcompro tu §e${formatItemLabel(target)}§f! Recibiste §a${net} Esmeraldas§f.`);
    } else {
      queueEmeraldPayout(target.sellerName, net);
    }

    if (auctionCtx && typeof auctionCtx.depositToVaultAsync === "function") {
      auctionCtx.depositToVaultAsync("minecraft:emerald", tax).catch(() => {});
    }

    player.sendMessage(`§a[SUBASTAS] Compraste §e${formatItemLabel(target)} §apor ${target.price} Esmeraldas!`);
    try { player.playSound("random.orb", { volume: 1.0, pitch: 1.25 }); } catch (e) {}

    if (auctionCtx && typeof auctionCtx.sendDiscordEvent === "function") {
      auctionCtx.sendDiscordEvent(
        "avisos",
        "Venta en Casa de Subastas",
        `**Comprador:** ${player.name}\n**Vendedor:** ${target.sellerName}\n**Articulo:** ${formatItemLabel(target)}\n**Precio:** ${target.price} Em (Impuesto 5%: ${tax} Em -> Boveda)`,
        3066993
      );
    }
    goBack();
  });
}

function openSellPickerMenu(player, goBack) {
  const list = loadJson(AUCTIONS_KEY, []);
  if (list.length >= MAX_ACTIVE_LISTINGS) {
    player.sendMessage(`§c[SUBASTAS] Limite global alcanzado (${MAX_ACTIVE_LISTINGS}/${MAX_ACTIVE_LISTINGS}).`);
    goBack();
    return;
  }
  const myCount = list.filter((l) => l.sellerName === player.name).length;
  if (myCount >= MAX_PER_PLAYER) {
    player.sendMessage(`§c[SUBASTAS] Maximo ${MAX_PER_PLAYER} publicaciones simultaneas por jugador.`);
    goBack();
    return;
  }

  const inv = player.getComponent("minecraft:inventory")?.container;
  const entries = [];
  if (inv) {
    for (let i = 0; i < inv.size; i++) {
      const it = inv.getItem(i);
      if (!it || !it.typeId) continue;
      if (it.typeId === "minecraft:clock" || isMythicItem(it)) continue;
      entries.push({ slot: i, snapshot: serializeItem(it, it.amount) });
    }
  }

  if (entries.length === 0) {
    player.sendMessage("§e[SUBASTAS] No tienes objetos vendibles en tu inventario (el Reloj y Reliquias Miticas quedan protegidos).");
    goBack();
    return;
  }

  const form = new ActionFormData()
    .title("§e[ELEGIR OBJETO A VENDER]§r")
    .body("§fSelecciona de tu inventario el objeto que quieres publicar.\n§7El Reloj y las Reliquias Miticas se excluyen automaticamente.");

  for (const e of entries) {
    const icon = e.snapshot.enchants.length > 0 ? "textures/items/book_writable" : "textures/items/gold_ingot";
    form.button(`§f${formatItemLabel(e.snapshot)} §8(Slot #${e.slot + 1})`, icon);
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const backPicker = () => openSellPickerMenu(player, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection < entries.length) {
      const chosen = entries[res.selection];
      openSellPriceModal(player, chosen.slot, chosen.snapshot, backPicker, goBack);
    } else {
      goBack();
    }
  });
}

function openSellPriceModal(player, slotIdx, snapshot, goPicker, goMain) {
  const maxAmt = snapshot.amount;
  const modal = new ModalFormData()
    .title("§e[PUBLICAR EN SUBASTAS]§r")
    .textField(`Cantidad de ${formatItemLabel(snapshot)} (1 a ${maxAmt})`, String(maxAmt), String(maxAmt))
    .textField("Precio en Esmeraldas (min 2, max 5000)", "Ej: 20", "10");

  showFormSafely(player, modal).then((res) => {
    if (!res || res.canceled || !res.formValues) {
      goPicker();
      return;
    }
    const qty = Math.max(1, Math.min(maxAmt, parseInt(String(res.formValues[0]).trim(), 10) || maxAmt));
    const price = parseInt(String(res.formValues[1]).trim(), 10);
    if (isNaN(price) || price < 2 || price > 5000) {
      player.sendMessage("§c[SUBASTAS] El precio debe ser entre 2 y 5000 Esmeraldas.");
      goPicker();
      return;
    }

    const freshList = loadJson(AUCTIONS_KEY, []);
    if (freshList.length >= MAX_ACTIVE_LISTINGS) {
      player.sendMessage(`§c[SUBASTAS] Limite global alcanzado (${MAX_ACTIVE_LISTINGS}/${MAX_ACTIVE_LISTINGS}).`);
      goMain();
      return;
    }
    const myCount = freshList.filter((l) => l.sellerName === player.name).length;
    if (myCount >= MAX_PER_PLAYER) {
      player.sendMessage(`§c[SUBASTAS] Maximo ${MAX_PER_PLAYER} publicaciones simultaneas por jugador.`);
      goMain();
      return;
    }

    const invNow = player.getComponent("minecraft:inventory")?.container;
    const itNow = invNow ? invNow.getItem(slotIdx) : null;
    if (
      !itNow ||
      itNow.typeId !== snapshot.typeId ||
      itNow.typeId === "minecraft:clock" ||
      isMythicItem(itNow) ||
      itNow.amount < qty ||
      (itNow.nameTag || "") !== (snapshot.nameTag || "")
    ) {
      player.sendMessage("§c[SUBASTAS] Ese objeto cambio de slot en tu inventario. Intentalo de nuevo.");
      goPicker();
      return;
    }

    const finalSnap = serializeItem(itNow, qty);
    if (qty === itNow.amount) {
      invNow.setItem(slotIdx, undefined);
    } else {
      itNow.amount -= qty;
      invNow.setItem(slotIdx, itNow);
    }

    const listing = {
      id: `${Date.now()}_${Math.floor(Math.random() * 9999)}`,
      sellerName: player.name,
      typeId: finalSnap.typeId,
      amount: qty,
      nameTag: finalSnap.nameTag,
      enchants: finalSnap.enchants,
      damage: finalSnap.damage,
      price,
      expiresAt: Date.now() + LISTING_TTL_MS
    };
    freshList.push(listing);
    saveJson(AUCTIONS_KEY, freshList);

    world.sendMessage(`§e[SUBASTAS] §a${player.name} §fpublico §e${formatItemLabel(listing)} §fpor §a${price} Esmeraldas§f!`);
    try { player.playSound("random.orb", { volume: 1.0, pitch: 1.15 }); } catch (e) {}
    goMain();
  });
}

function openMyListingsMenu(player, goBack) {
  const list = loadJson(AUCTIONS_KEY, []).filter((l) => l.sellerName === player.name);
  const payouts = loadJson(PAYOUTS_KEY, {});
  const dueEm = Math.floor(Number(payouts[player.name] || 0));
  const returns = loadJson(RETURNS_KEY, []).filter((r) => r.ownerName === player.name);

  const form = new ActionFormData();
  form.title("§b[MIS PUBLICACIONES]§r");
  form.body(
    `§fActivas: §e${list.length}/${MAX_PER_PLAYER}\n` +
    `§fCobro pendiente: §a${dueEm} Esmeraldas\n` +
    `§fDevoluciones pendientes: §e${returns.length} items`
  );

  const actions = [];
  if (dueEm > 0 || returns.length > 0) {
    form.button("§a[Reclamar Cobros y Devoluciones]", "textures/items/emerald");
    actions.push({ type: "claim" });
  }
  for (const l of list) {
    form.button(`§c[Retirar] §f${formatItemLabel(l)} (${l.price} Em)`, "textures/items/paper");
    actions.push({ type: "cancel", id: l.id });
  }
  form.button("§7[Volver]", "textures/items/arrow");
  actions.push({ type: "back" });

  const back = () => openMyListingsMenu(player, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    const act = actions[res.selection];
    if (act.type === "claim") {
      deliverPendingForPlayer(player, true);
      back();
    } else if (act.type === "cancel") {
      const freshList = loadJson(AUCTIONS_KEY, []);
      const idx = freshList.findIndex((x) => x.id === act.id && x.sellerName === player.name);
      if (idx !== -1) {
        const removed = freshList.splice(idx, 1)[0];
        saveJson(AUCTIONS_KEY, freshList);
        giveSerializedItem(player, removed);
        player.sendMessage(`§e[SUBASTAS] Publicacion retirada: §f${formatItemLabel(removed)}.`);
      }
      back();
    } else {
      goBack();
    }
  });
}
