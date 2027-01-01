import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - SUBASTA COMUNITARIA (PROPIEDADES / LOTES)
// - Admin stands in the center/entrance of a house or lot and
//   creates a listing (saves exact X, Y, Z coordinates).
// - Admin can start an [Aviso de Casa Abandonada (30 dias)]:
//   * Sends automatic Discord #avisos reminder every 2 real days
//     so nobody has to track days manually.
//   * When the 30 days end (or manually), 1-click converts it to
//     [Subasta Comunitaria] (open) or cancels if owner returns!
// - Players pay into ESCROW right from the Clock so multiple
//   buyers can reserve/compete, and Admin can edit price anytime.
// - Nothing is released to the Vault until Admin adjudicates:
//   * Adjudicar a <Jugador>: winner's payment -> 100% Vault,
//     all other buyers -> 100% auto-refund (online or on login).
//   * Cerrar / Demolicion: 100% auto-refund to all buyers,
//     same-day closing & demolition verdict!
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const CA_LIST_KEY = "villa_comm_auctions";
const CA_REFUNDS_KEY = "villa_comm_auction_refunds";
const MAX_STORED_LOTS = 12;
const NOTICE_TOTAL_MS = 30 * 24 * 60 * 60 * 1000; // 30 real days
const NOTICE_REMINDER_MS = 2 * 24 * 60 * 60 * 1000; // Every 2 real days

const CA_CURRENCIES = [
  { typeId: "minecraft:diamond_block", label: "Bl. Diamante" },
  { typeId: "minecraft:netherite_ingot", label: "Lingotes Netherita" },
  { typeId: "minecraft:netherite_block", label: "Bl. Netherita" },
  { typeId: "minecraft:emerald_block", label: "Bl. Esmeralda" }
];

let caCtx = null;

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
  try { world.setDynamicProperty(key, JSON.stringify(val)); } catch (e) {}
}

function getCurrencyById(typeId) {
  return CA_CURRENCIES.find((c) => c.typeId === typeId) || CA_CURRENCIES[0];
}

function getLots() {
  const arr = loadJson(CA_LIST_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

function saveLots(lots) {
  // Keep all active notices & open lots plus most recent closed ones up to MAX_STORED_LOTS
  const active = lots.filter((l) => l.status === "open" || l.status === "notice");
  const closed = lots
    .filter((l) => l.status !== "open" && l.status !== "notice")
    .slice(0, Math.max(0, MAX_STORED_LOTS - active.length));
  saveJson(CA_LIST_KEY, [...active, ...closed]);
}

export function hasActiveCommunityAuction() {
  return getLots().some((l) => l.status === "open");
}

function isPlainItem(item, typeId) {
  if (!item || item.typeId !== typeId || item.nameTag) return false;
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
  const need = Math.max(0, Math.floor(amount));
  if (need <= 0) return true;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv || countPlainItem(player, typeId) < need) return false;
    let rem = need;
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

function giveItemsSafe(player, typeId, amount) {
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

function getPendingRefunds(playerName) {
  const map = loadJson(CA_REFUNDS_KEY, {});
  const list = map[playerName];
  return Array.isArray(list) ? list : [];
}

function queueRefund(playerName, typeId, amount, label) {
  const map = loadJson(CA_REFUNDS_KEY, {});
  if (!Array.isArray(map[playerName])) map[playerName] = [];
  map[playerName].push({ typeId, amount: Math.floor(amount), label: String(label || "Subasta") });
  saveJson(CA_REFUNDS_KEY, map);
}

function refundBuyer(buyerName, typeId, amount, lotTitle) {
  const cur = getCurrencyById(typeId);
  const online = world.getAllPlayers().find((p) => p && p.isValid() && p.name === buyerName);
  if (online) {
    giveItemsSafe(online, typeId, amount);
    online.sendMessage(
      `§a[SUBASTA COMUNITARIA] §fSe te reembolsaron §e${amount} ${cur.label} §fde "${lotTitle}".`
    );
    try { online.playSound("random.orb", { volume: 1.0, pitch: 1.15 }); } catch (e) {}
  } else {
    queueRefund(buyerName, typeId, amount, lotTitle);
  }
}

function deliverPendingRefunds(player, notifyEmpty = false) {
  if (!player || !player.isValid()) return;
  const map = loadJson(CA_REFUNDS_KEY, {});
  const list = map[player.name];
  if (!Array.isArray(list) || list.length === 0) {
    if (notifyEmpty) player.sendMessage("§7[SUBASTA COMUNITARIA] No tienes reembolsos pendientes.");
    return;
  }
  delete map[player.name];
  saveJson(CA_REFUNDS_KEY, map);
  for (const r of list) {
    const cur = getCurrencyById(r.typeId);
    giveItemsSafe(player, r.typeId, r.amount);
    player.sendMessage(
      `§a[SUBASTA COMUNITARIA] §fReembolso recibido: §e${r.amount} ${cur.label} §7(${r.label}).`
    );
  }
  try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
}

function getNoticeDaysLeft(lot) {
  if (!lot || !lot.noticeEndsMs) return 0;
  const rem = lot.noticeEndsMs - Date.now();
  if (rem <= 0) return 0;
  return Math.max(1, Math.ceil(rem / (24 * 60 * 60 * 1000)));
}

function formatStatus(lot) {
  if (lot.status === "notice") {
    const left = getNoticeDaysLeft(lot);
    return left > 0
      ? `§eAVISO DE ABANDONO (faltan ${left}d reales)`
      : "§cPLAZO VENCIDO (30d) - Lista para subastar!";
  }
  if (lot.status === "sold") return `§aENTREGADO a ${lot.winner || "Jugador"}`;
  if (lot.status === "demolition") return "§cCERRADO - DEMOLICION";
  const count = Array.isArray(lot.escrows) ? lot.escrows.length : 0;
  return count > 0 ? `§eEN SUBASTA (${count} pago(s) retenidos)` : "§aEN SUBASTA (Disponible)";
}

export function initCommunityAuctions(ctx) {
  caCtx = ctx;

  world.afterEvents.playerSpawn.subscribe((event) => {
    system.runTimeout(() => {
      try { deliverPendingRefunds(event.player, false); } catch (e) {}
    }, 80);
  });

  // Lightweight checker (once per real minute) for 30-day abandonment notices & 2-day reminders
  system.runInterval(() => {
    try {
      const lots = getLots();
      const now = Date.now();
      let dirty = false;

      for (const lot of lots) {
        if (lot.status !== "notice" || !lot.noticeEndsMs) continue;
        const cur = getCurrencyById(lot.currencyId);
        const owner = lot.ownerName || "Propietario";

        if (now >= lot.noticeEndsMs) {
          if (!lot.expiredNotified) {
            lot.expiredNotified = true;
            dirty = true;
            world.sendMessage(
              `§c§l[PLAZO VENCIDO - 30 DIAS]§r §fLa propiedad §e"${lot.title}" §7(${owner}, X:${lot.x} Y:${lot.y} Z:${lot.z}) §fcumplio 30 dias reales sin respuesta. Lista para Subasta Comunitaria!`
            );
            if (caCtx && typeof caCtx.sendDiscordEvent === "function") {
              caCtx.sendDiscordEvent(
                "avisos",
                "Plazo Vencido (30 dias) - Propiedad Abandonada",
                `**Dueno:** ${owner}\n**Lote:** ${lot.title}\n**Coords:** \`X:${lot.x}, Y:${lot.y}, Z:${lot.z}\`\n**Precio base sugerido:** ${lot.price} ${cur.label}\n\nSe cumplieron los **30 dias reales** sin respuesta. Ya puedes abrir la **Subasta Comunitaria** desde Panel Admin.`,
                15158332
              );
            }
          }
          continue;
        }

        const lastMs = Number(lot.lastNoticeMs || lot.noticeStartMs || 0);
        if (now - lastMs >= NOTICE_REMINDER_MS) {
          lot.lastNoticeMs = now;
          dirty = true;
          const daysLeft = getNoticeDaysLeft(lot);
          if (caCtx && typeof caCtx.sendDiscordEvent === "function") {
            caCtx.sendDiscordEvent(
              "avisos",
              `Recordatorio de Abandono - ${owner}`,
              `**Atencion:** ${owner}\n**Lote:** ${lot.title}\n**Coords:** \`X:${lot.x}, Y:${lot.y}, Z:${lot.z}\`\n**Tiempo restante:** **${daysLeft} dias reales** antes de pasar a Subasta Comunitaria.\n\n*Si sigues jugando y quieres conservar esta propiedad, entra o avisa a un Administrador para cancelar este aviso.*`,
              15844367
            );
          }
        }
      }

      if (dirty) saveLots(lots);
    } catch (e) {}
  }, 1200);
}

// ============================================================
// PLAYER MENU (Clock -> Parcelas y Comercio -> Subasta Comunitaria)
// ============================================================

export function openCommunityAuctionsMenu(player, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const lots = getLots();
    const pendingRefunds = getPendingRefunds(player.name);

    const form = new ActionFormData()
      .title("§6[SUBASTA COMUNITARIA]§r")
      .body(
        `§fPropiedades y lotes subastados por la Villa.\n` +
        `§7Tu pago queda §eretenido en garantia§7 hasta que el Admin adjudique la casa.\n` +
        `§7Si otro gana o se cierra para demolicion, se te reembolsa el §a100%§7!`
      );

    const actions = [];
    if (pendingRefunds.length > 0) {
      form.button(`§a[Cobrar Reembolsos (${pendingRefunds.length})]`, "textures/items/emerald");
      actions.push({ kind: "refunds" });
    }
    if (lots.length === 0) {
      form.button("§7[No hay lotes registrados]", "textures/items/paper");
      actions.push({ kind: "none" });
    } else {
      for (const lot of lots) {
        const cur = getCurrencyById(lot.currencyId);
        const tag = lot.status === "notice"
          ? `§e[AVISO ${getNoticeDaysLeft(lot)}d]`
          : lot.status === "open"
            ? "§e[VER]"
            : (lot.status === "sold" ? "§a[VENDIDA]" : "§c[DEMOLICION]");
        form.button(
          `${tag} §f${lot.title}\n§7${lot.price} ${cur.label} | X:${lot.x} Y:${lot.y} Z:${lot.z}`,
          "textures/items/gold_ingot"
        );
        actions.push({ kind: "lot", id: lot.id });
      }
    }
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
    actions.push({ kind: "back" });

    const back = () => openCommunityAuctionsMenu(player, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];
      if (act.kind === "refunds") {
        deliverPendingRefunds(player, true);
        back();
      } else if (act.kind === "lot") {
        openCommunityLotDetailMenu(player, act.id, back);
      } else if (act.kind === "back" && typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}

function openCommunityLotDetailMenu(player, lotId, goBack) {
  const lots = getLots();
  const lot = lots.find((l) => l.id === lotId);
  if (!lot) {
    player.sendMessage("§c[SUBASTA COMUNITARIA] Ese lote ya no existe.");
    goBack();
    return;
  }

  const cur = getCurrencyById(lot.currencyId);
  const escrows = Array.isArray(lot.escrows) ? lot.escrows : [];
  const myEscrow = escrows.find((e) => e.playerName === player.name);
  const have = countPlainItem(player, lot.currencyId);

  let body =
    `§fLote: §e${lot.title}\n` +
    (lot.ownerName ? `§fDueno anterior: §e${lot.ownerName}\n` : "") +
    `§fEstado: ${formatStatus(lot)}\n` +
    `§fCoordenadas (centro): §bX:${lot.x}, Y:${lot.y}, Z:${lot.z}\n` +
    `§fPrecio ${lot.status === "notice" ? "base sugerido" : "actual"}: §a${lot.price} ${cur.label} §7(Tienes: ${have})\n` +
    (lot.notes ? `§7Notas: §f${lot.notes}\n` : "");

  if (lot.status === "notice") {
    body += "\n§eEsta propiedad esta en conteo de 30 dias reales.\n";
    if (lot.ownerName && lot.ownerName.toLowerCase() === player.name.toLowerCase()) {
      body += "§aEres el dueno! Habla con un Administrador para cancelar este aviso y conservar tu casa.";
    } else {
      body += "§7Todavia no esta abierta a compra hasta que se cumpla el plazo.";
    }
  }

  if (escrows.length > 0) {
    body += `\n§ePagos retenidos (${escrows.length}):\n`;
    for (const e of escrows) {
      const ec = getCurrencyById(e.currencyId);
      body += `§7- §f${e.playerName}: §a${e.amount} ${ec.label}\n`;
    }
  }
  if (myEscrow) {
    const mc = getCurrencyById(myEscrow.currencyId);
    body += `\n§aTu pago retenido: §e${myEscrow.amount} ${mc.label}`;
  }

  const form = new ActionFormData()
    .title("§6[DETALLE DEL LOTE]§r")
    .body(body);

  const actions = [];
  if (lot.status === "open" && !myEscrow) {
    form.button(`§a[Pagar y Reservar (${lot.price} ${cur.label})]`, "textures/items/emerald");
    actions.push("pay");
  }
  if (lot.status === "open" && myEscrow) {
    form.button("§c[Retirar mi Pago (Reembolso 100%)]", "textures/items/milk_bucket");
    actions.push("withdraw");
  }
  form.button("§7[Volver]", "textures/items/arrow");
  actions.push("back");

  const back = () => openCommunityLotDetailMenu(player, lotId, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    const act = actions[res.selection];

    if (act === "pay") {
      const freshLots = getLots();
      const fresh = freshLots.find((l) => l.id === lotId);
      if (!fresh || fresh.status !== "open") {
        player.sendMessage("§c[SUBASTA COMUNITARIA] Esta subasta ya fue cerrada.");
        goBack();
        return;
      }
      if (!Array.isArray(fresh.escrows)) fresh.escrows = [];
      if (fresh.escrows.some((e) => e.playerName === player.name)) {
        player.sendMessage("§e[SUBASTA COMUNITARIA] Ya tienes un pago retenido en este lote.");
        back();
        return;
      }
      if (!removePlainItem(player, fresh.currencyId, fresh.price)) {
        const fc = getCurrencyById(fresh.currencyId);
        player.sendMessage(`§c[SUBASTA COMUNITARIA] Necesitas §e${fresh.price} ${fc.label} §csin renombrar.`);
        back();
        return;
      }
      fresh.escrows.push({
        playerName: player.name,
        currencyId: fresh.currencyId,
        amount: fresh.price,
        atMs: Date.now()
      });
      saveLots(freshLots);

      const fc = getCurrencyById(fresh.currencyId);
      world.sendMessage(
        `§6[SUBASTA COMUNITARIA] §e${player.name} §fpago y reservo §f"${fresh.title}" §7(${fresh.price} ${fc.label} retenidos hasta decision del Admin).`
      );
      if (caCtx && typeof caCtx.sendDiscordEvent === "function") {
        caCtx.sendDiscordEvent(
          "avisos",
          "Reserva en Subasta Comunitaria",
          `**Jugador:** ${player.name}\n**Lote:** ${fresh.title}\n**Coords:** \`X:${fresh.x}, Y:${fresh.y}, Z:${fresh.z}\`\n**Pago retenido:** ${fresh.price} ${fc.label} *(pendiente de aprobacion Admin)*`,
          15844367
        );
      }
      try { player.playSound("random.levelup", { volume: 0.9, pitch: 1.2 }); } catch (e) {}
      back();
    } else if (act === "withdraw") {
      const freshLots = getLots();
      const fresh = freshLots.find((l) => l.id === lotId);
      if (!fresh || fresh.status !== "open" || !Array.isArray(fresh.escrows)) {
        player.sendMessage("§c[SUBASTA COMUNITARIA] Ya no puedes retirar ese pago.");
        goBack();
        return;
      }
      const idx = fresh.escrows.findIndex((e) => e.playerName === player.name);
      if (idx === -1) {
        goBack();
        return;
      }
      const removed = fresh.escrows.splice(idx, 1)[0];
      saveLots(freshLots);
      giveItemsSafe(player, removed.currencyId, removed.amount);
      const rc = getCurrencyById(removed.currencyId);
      player.sendMessage(`§a[SUBASTA COMUNITARIA] Retiraste tus §e${removed.amount} ${rc.label} §ade "${fresh.title}".`);
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
      back();
    } else {
      goBack();
    }
  });
}

// ============================================================
// ADMIN MENU (Panel Admin -> Subasta Comunitaria)
// ============================================================

export function openAdminCommunityAuctionsMenu(admin, goBack) {
  try {
    if (!admin || !admin.isValid()) return;
    const lots = getLots();

    const form = new ActionFormData()
      .title("§6[ADMIN - SUBASTA COMUNITARIA]§r")
      .body(
        `§fParate en el §ecentro o entrada de la casa§f para guardar sus coordenadas exactas.\n` +
        `§7- §e[Aviso 30 dias]§7: manda recordatorio automatico a Discord cada §e2 dias reales§7.\n` +
        `§7- §a[Abrir Subasta]§7: los pagos quedan retenidos hasta que adjudiques o demuelas.`
      )
      .button("§e[+ Aviso de Casa Abandonada (30 dias)]", "textures/items/clock_item")
      .button("§a[+ Abrir Subasta Comunitaria (Ahora)]", "textures/items/emerald");

    const actions = [{ kind: "create_notice" }, { kind: "create" }];
    for (const lot of lots) {
      const cur = getCurrencyById(lot.currencyId);
      const cnt = Array.isArray(lot.escrows) ? lot.escrows.length : 0;
      const prefix = lot.status === "notice"
        ? `§e[AVISO ${getNoticeDaysLeft(lot)}d]`
        : lot.status === "open"
          ? `§a[${cnt} pagos]`
          : (lot.status === "sold" ? "§b[VENDIDA]" : "§c[DEMOLER]");
      form.button(
        `${prefix} §f${lot.title}\n§7${lot.price} ${cur.label} | X:${lot.x} Y:${lot.y} Z:${lot.z}`,
        "textures/items/gold_ingot"
      );
      actions.push({ kind: "manage", id: lot.id });
    }
    form.button("§7[Volver]", "textures/items/arrow");
    actions.push({ kind: "back" });

    const back = () => openAdminCommunityAuctionsMenu(admin, goBack);
    showFormSafely(admin, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];
      if (act.kind === "create_notice") openCreateNoticeModal(admin, back);
      else if (act.kind === "create") openCreateCommunityLotModal(admin, back);
      else if (act.kind === "manage") openAdminManageLotMenu(admin, act.id, back);
      else if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

function openCreateNoticeModal(admin, goBack) {
  const lx = Math.floor(admin.location.x);
  const ly = Math.floor(admin.location.y);
  const lz = Math.floor(admin.location.z);
  const modal = new ModalFormData()
    .title("§e[AVISO CASA ABANDONADA]§r")
    .textField(`Nombre del dueno ausente`, "Ej: Mauricio", "")
    .textField(`Nombre del lote (Coords: ${lx}, ${ly}, ${lz})`, "Ej: Casa Abandonada de Mauricio", "")
    .dropdown("Moneda base sugerida", CA_CURRENCIES.map((c) => c.label), 0)
    .textField("Precio base sugerido", "Ej: 5", "5")
    .textField("Nota opcional", "Ej: Casa sin cama ni cofres activos", "");

  showFormSafely(admin, modal).then((mr) => {
    if (!mr || mr.canceled || !mr.formValues) { goBack(); return; }
    const ownerName = String(mr.formValues[0] || "").trim().slice(0, 32);
    const title = String(mr.formValues[1] || "").trim().slice(0, 48);
    const curIdx = Math.max(0, Math.min(CA_CURRENCIES.length - 1, Number(mr.formValues[2]) || 0));
    const price = parseInt(String(mr.formValues[3] || "").trim(), 10);
    const notes = String(mr.formValues[4] || "").trim().slice(0, 80);

    if (!ownerName || !title) {
      admin.sendMessage("§c[AVISO ABANDONO] Debes indicar el dueno y el nombre del lote.");
      goBack();
      return;
    }
    if (isNaN(price) || price < 1 || price > 10000) {
      admin.sendMessage("§c[AVISO ABANDONO] Precio base invalido (1 a 10000).");
      goBack();
      return;
    }

    const now = Date.now();
    const cur = CA_CURRENCIES[curIdx];
    const lot = {
      id: `ca_${now}_${Math.floor(Math.random() * 1000)}`,
      title,
      ownerName,
      notes,
      dimId: admin.dimension.id,
      x: lx,
      y: ly,
      z: lz,
      currencyId: cur.typeId,
      price,
      status: "notice",
      winner: "",
      escrows: [],
      noticeStartMs: now,
      noticeEndsMs: now + NOTICE_TOTAL_MS,
      lastNoticeMs: now,
      expiredNotified: false,
      createdAtMs: now
    };

    const lots = getLots();
    lots.unshift(lot);
    saveLots(lots);

    world.sendMessage(
      `\n§e§l[AVISO DE PROPIEDAD ABANDONADA]§r\n` +
      `§fDueno: §e${ownerName} §7| Lote: §f${title}\n` +
      `§fCoords: §bX:${lx}, Y:${ly}, Z:${lz}\n` +
      `§7Plazo: §e30 dias reales §7(recordatorio automatico a Discord cada 2 dias).\n`
    );
    if (caCtx && typeof caCtx.sendDiscordEvent === "function") {
      caCtx.sendDiscordEvent(
        "avisos",
        `Aviso de Propiedad Abandonada - ${ownerName}`,
        `**Dueno:** ${ownerName}\n**Lote:** ${title}\n**Coords (centro):** \`X:${lx}, Y:${ly}, Z:${lz}\`\n**Precio base sugerido:** ${price} ${cur.label}\n${notes ? `**Nota:** ${notes}\n` : ""}\n**Plazo:** **30 dias reales** para entrar o responder antes de pasar a Subasta Comunitaria.\n*Se enviara recordatorio automatico cada 2 dias reales hasta que el dueno aparezca o venza el plazo.*`,
        15844367
      );
    }
    try { admin.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
    goBack();
  });
}

function openCreateCommunityLotModal(admin, goBack) {
  const lx = Math.floor(admin.location.x);
  const ly = Math.floor(admin.location.y);
  const lz = Math.floor(admin.location.z);
  const modal = new ModalFormData()
    .title("§a[CREAR SUBASTA COMUNITARIA]§r")
    .textField(`Nombre del lote (Coords: ${lx}, ${ly}, ${lz})`, "Ej: Casa abandonada de Pedro", "")
    .dropdown("Moneda", CA_CURRENCIES.map((c) => c.label), 0)
    .textField("Precio exacto (entero >= 1)", "Ej: 16", "16")
    .textField("Nota opcional (cofres, detalles)", "Ej: Subasta hoy, cierre mismo dia", "");

  showFormSafely(admin, modal).then((mr) => {
    if (!mr || mr.canceled || !mr.formValues) {
      goBack();
      return;
    }
    const title = String(mr.formValues[0] || "").trim().slice(0, 48);
    const curIdx = Math.max(0, Math.min(CA_CURRENCIES.length - 1, Number(mr.formValues[1]) || 0));
    const price = parseInt(String(mr.formValues[2] || "").trim(), 10);
    const notes = String(mr.formValues[3] || "").trim().slice(0, 80);

    if (!title) {
      admin.sendMessage("§c[SUBASTA COMUNITARIA] Debes escribir un nombre para el lote.");
      goBack();
      return;
    }
    if (isNaN(price) || price < 1 || price > 10000) {
      admin.sendMessage("§c[SUBASTA COMUNITARIA] Precio invalido (1 a 10000).");
      goBack();
      return;
    }

    const cur = CA_CURRENCIES[curIdx];
    const lot = {
      id: `ca_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      title,
      notes,
      dimId: admin.dimension.id,
      x: lx,
      y: ly,
      z: lz,
      currencyId: cur.typeId,
      price,
      status: "open",
      winner: "",
      escrows: [],
      createdAtMs: Date.now()
    };

    const lots = getLots();
    lots.unshift(lot);
    saveLots(lots);

    world.sendMessage(
      `\n§6§l[SUBASTA COMUNITARIA ABIERTA]§r\n` +
      `§fLote: §e${title}\n` +
      `§fCoordenadas (centro): §bX:${lx}, Y:${ly}, Z:${lz}\n` +
      `§fPrecio: §a${price} ${cur.label}\n` +
      `§7Participa desde §eReloj > Parcelas y Comercio > Subasta Comunitaria§7!\n`
    );
    if (caCtx && typeof caCtx.sendDiscordEvent === "function") {
      caCtx.sendDiscordEvent(
        "anuncios",
        "Subasta Comunitaria Abierta!",
        `**Lote:** ${title}\n**Coords (centro):** \`X:${lx}, Y:${ly}, Z:${lz}\`\n**Precio:** ${price} ${cur.label}\n${notes ? `**Nota:** ${notes}\n` : ""}*Paga desde el Reloj > Parcelas y Comercio > Subasta Comunitaria. Cierre y veredicto hoy mismo.*`,
        15844367
      );
    }
    try { admin.playSound("random.levelup", { volume: 0.9, pitch: 1.2 }); } catch (e) {}
    goBack();
  });
}

function openAdminManageLotMenu(admin, lotId, goBack) {
  const lots = getLots();
  const lot = lots.find((l) => l.id === lotId);
  if (!lot) {
    goBack();
    return;
  }
  const cur = getCurrencyById(lot.currencyId);
  const escrows = Array.isArray(lot.escrows) ? lot.escrows : [];

  let body =
    `§fLote: §e${lot.title}\n` +
    (lot.ownerName ? `§fDueno: §e${lot.ownerName}\n` : "") +
    `§fEstado: ${formatStatus(lot)}\n` +
    `§fCoords: §bX:${lot.x}, Y:${lot.y}, Z:${lot.z}\n` +
    `§fPrecio: §a${lot.price} ${cur.label}\n`;
  if (lot.status === "notice") {
    body += `\n§7Recordatorios automaticos en #avisos-servidor cada 2 dias reales.`;
  } else if (escrows.length > 0) {
    body += `\n§ePagos retenidos (${escrows.length}):\n`;
    for (const e of escrows) {
      const ec = getCurrencyById(e.currencyId);
      body += `§7- §f${e.playerName}: §a${e.amount} ${ec.label}\n`;
    }
  } else {
    body += "\n§7Sin pagos todavia.";
  }

  const form = new ActionFormData()
    .title("§6[GESTIONAR LOTE]§r")
    .body(body);

  const actions = [];
  if (lot.status === "notice") {
    form.button("§a[Abrir Subasta Comunitaria Ahora]", "textures/items/emerald");
    actions.push({ kind: "start_auction" });
    form.button("§e[Editar Precio / Moneda]", "textures/items/gold_ingot");
    actions.push({ kind: "edit" });
    form.button("§c[Cancelar Aviso (El dueno aparecio)]", "textures/blocks/barrier");
    actions.push({ kind: "cancel_notice" });
  } else if (lot.status === "open") {
    form.button("§e[Editar Precio / Moneda]", "textures/items/gold_ingot");
    actions.push({ kind: "edit" });
    for (const e of escrows) {
      const ec = getCurrencyById(e.currencyId);
      form.button(`§a[Adjudicar y Liberar a ${e.playerName} (${e.amount} ${ec.label})]`, "textures/items/emerald");
      actions.push({ kind: "award", buyer: e.playerName });
    }
    form.button("§c[Cerrar: Demolicion (Reembolsar Todos)]", "textures/blocks/barrier");
    actions.push({ kind: "demolish" });
  } else {
    form.button("§c[Eliminar Registro de la Lista]", "textures/blocks/barrier");
    actions.push({ kind: "delete" });
  }
  form.button("§7[Volver]", "textures/items/arrow");
  actions.push({ kind: "back" });

  const back = () => openAdminManageLotMenu(admin, lotId, goBack);
  showFormSafely(admin, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    const act = actions[res.selection];

    if (act.kind === "start_auction") {
      const freshLots = getLots();
      const fresh = freshLots.find((l) => l.id === lotId);
      if (fresh && fresh.status === "notice") {
        fresh.status = "open";
        fresh.escrows = [];
        saveLots(freshLots);
        const fc = getCurrencyById(fresh.currencyId);
        world.sendMessage(
          `\n§6§l[SUBASTA COMUNITARIA ABIERTA]§r\n` +
          `§fLote: §e${fresh.title}\n` +
          `§fCoordenadas (centro): §bX:${fresh.x}, Y:${fresh.y}, Z:${fresh.z}\n` +
          `§fPrecio: §a${fresh.price} ${fc.label}\n` +
          `§7Participa desde §eReloj > Parcelas y Comercio > Subasta Comunitaria§7!\n`
        );
        if (caCtx && typeof caCtx.sendDiscordEvent === "function") {
          caCtx.sendDiscordEvent(
            "anuncios",
            "Subasta Comunitaria Abierta!",
            `**Lote:** ${fresh.title}\n**Coords (centro):** \`X:${fresh.x}, Y:${fresh.y}, Z:${fresh.z}\`\n**Precio:** ${fresh.price} ${fc.label}\n*Paga desde el Reloj > Parcelas y Comercio > Subasta Comunitaria. Cierre y veredicto hoy mismo.*`,
            15844367
          );
        }
      }
      back();
    } else if (act.kind === "cancel_notice") {
      const filtered = getLots().filter((l) => l.id !== lotId);
      saveLots(filtered);
      world.sendMessage(`§a[AVISO CANCELADO] §fSe detuvo el conteo de abandono para §e"${lot.title}"§f.`);
      if (caCtx && typeof caCtx.sendDiscordEvent === "function") {
        caCtx.sendDiscordEvent(
          "avisos",
          `Aviso de Abandono Cancelado - ${lot.ownerName || lot.title}`,
          `**Lote:** ${lot.title}\n**Motivo:** El dueno aparecio / caso gestionado por Administracion.\n*Se detienen los recordatorios automaticos.*`,
          3066993
        );
      }
      goBack();
    } else if (act.kind === "edit") {
      const curIdx = Math.max(0, CA_CURRENCIES.findIndex((c) => c.typeId === lot.currencyId));
      const modal = new ModalFormData()
        .title("§e[EDITAR PRECIO]§r")
        .dropdown("Nueva moneda", CA_CURRENCIES.map((c) => c.label), curIdx)
        .textField("Nuevo precio exacto", "Ej: 24", String(lot.price));
      showFormSafely(admin, modal).then((mr) => {
        if (mr && !mr.canceled && mr.formValues) {
          const newCur = CA_CURRENCIES[Math.max(0, Math.min(CA_CURRENCIES.length - 1, Number(mr.formValues[0]) || 0))];
          const newPrice = parseInt(String(mr.formValues[1] || "").trim(), 10);
          if (!isNaN(newPrice) && newPrice >= 1 && newPrice <= 10000) {
            const freshLots = getLots();
            const fresh = freshLots.find((l) => l.id === lotId);
            if (fresh && (fresh.status === "open" || fresh.status === "notice")) {
              fresh.currencyId = newCur.typeId;
              fresh.price = newPrice;
              saveLots(freshLots);
              world.sendMessage(
                `§6[SUBASTA COMUNITARIA] §fNuevo precio para §e"${fresh.title}"§f: §a${newPrice} ${newCur.label}§f!`
              );
            }
          } else {
            admin.sendMessage("§c[SUBASTA COMUNITARIA] Precio invalido.");
          }
        }
        back();
      });
    } else if (act.kind === "award") {
      const freshLots = getLots();
      const fresh = freshLots.find((l) => l.id === lotId);
      if (!fresh || fresh.status !== "open") {
        back();
        return;
      }
      const list = Array.isArray(fresh.escrows) ? fresh.escrows : [];
      const winEntry = list.find((e) => e.playerName === act.buyer);
      if (!winEntry) {
        admin.sendMessage("§c[SUBASTA COMUNITARIA] Ese comprador retiro su pago.");
        back();
        return;
      }

      // Winner's payment -> 100% into the 3D State Vault!
      if (caCtx && typeof caCtx.depositToVaultAsync === "function") {
        caCtx.depositToVaultAsync(winEntry.currencyId, winEntry.amount).catch(() => {});
      }
      // Refund 100% to every other buyer!
      for (const e of list) {
        if (e.playerName !== act.buyer) {
          refundBuyer(e.playerName, e.currencyId, e.amount, fresh.title);
        }
      }

      fresh.status = "sold";
      fresh.winner = act.buyer;
      fresh.escrows = [];
      saveLots(freshLots);

      const wc = getCurrencyById(winEntry.currencyId);
      world.sendMessage(
        `§a§l[SUBASTA ADJUDICADA!]§r §e${act.buyer} §fgano §f"${fresh.title}" §7(${winEntry.amount} ${wc.label} a la Boveda del Estado)!`
      );
      if (caCtx && typeof caCtx.sendDiscordEvent === "function") {
        caCtx.sendDiscordEvent(
          "anuncios",
          "Subasta Comunitaria Adjudicada",
          `**Lote:** ${fresh.title}\n**Ganador:** ${act.buyer}\n**Monto enviado a la Boveda:** ${winEntry.amount} ${wc.label}\n*(Todos los demas oferentes fueron reembolsados al 100%.)*`,
          3066993
        );
      }
      back();
    } else if (act.kind === "demolish") {
      const freshLots = getLots();
      const fresh = freshLots.find((l) => l.id === lotId);
      if (!fresh || fresh.status !== "open") {
        back();
        return;
      }
      for (const e of (fresh.escrows || [])) {
        refundBuyer(e.playerName, e.currencyId, e.amount, fresh.title);
      }
      fresh.status = "demolition";
      fresh.escrows = [];
      saveLots(freshLots);

      world.sendMessage(
        `§c§l[SUBASTA CERRADA - DEMOLICION]§r §f"${fresh.title}" §7(X:${fresh.x}, Y:${fresh.y}, Z:${fresh.z}) §fsera demolida y sus materiales guardados en la Boveda.`
      );
      if (caCtx && typeof caCtx.sendDiscordEvent === "function") {
        caCtx.sendDiscordEvent(
          "anuncios",
          "Subasta Cerrada - Veredicto de Demolicion",
          `**Lote:** ${fresh.title}\n**Coords:** \`X:${fresh.x}, Y:${fresh.y}, Z:${fresh.z}\`\nSin comprador adjudicado: pasa a **demolicion manual** y todo se guarda en la Boveda del Estado.`,
          15158332
        );
      }
      back();
    } else if (act.kind === "delete") {
      const filtered = getLots().filter((l) => l.id !== lotId);
      saveLots(filtered);
      admin.sendMessage("§a[SUBASTA COMUNITARIA] Registro eliminado de la lista.");
      goBack();
    } else {
      goBack();
    }
  });
}
