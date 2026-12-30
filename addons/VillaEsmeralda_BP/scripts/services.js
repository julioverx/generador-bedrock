import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - TABLON DE SERVICIOS (CUSTODIA 0% IMP.)
// Offer jobs/services (building, farms, boss help, etc.).
// Client deposits Emeralds into anti-scam escrow when hiring
// and releases 100% (0% tax) once the work is delivered.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const SERVICES_KEY = "villa_services_list";
const CONTRACTS_KEY = "villa_service_contracts";
const PAYOUTS_KEY = "villa_service_payouts";
const MAX_SERVICES_GLOBAL = 20;
const MAX_SERVICES_PER_PLAYER = 2;

let servicesCtx = null;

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

function payOrQueue(playerName, amount, reasonMsg) {
  const online = world.getAllPlayers().find((p) => p && p.isValid() && p.name === playerName);
  if (online) {
    giveEmeraldsSafe(online, amount);
    if (reasonMsg) online.sendMessage(reasonMsg);
  } else {
    const map = loadJson(PAYOUTS_KEY, {});
    map[playerName] = (map[playerName] || 0) + amount;
    saveJson(PAYOUTS_KEY, map);
  }
}

export function initServices(ctx) {
  servicesCtx = ctx;

  world.afterEvents.playerSpawn.subscribe((event) => {
    system.runTimeout(() => {
      try {
        const p = event.player;
        if (!p || !p.isValid()) return;
        const map = loadJson(PAYOUTS_KEY, {});
        const due = Math.floor(Number(map[p.name] || 0));
        if (due > 0) {
          delete map[p.name];
          saveJson(PAYOUTS_KEY, map);
          giveEmeraldsSafe(p, due);
          p.sendMessage(`§a[SERVICIOS] Recibiste §e${due} Esmeraldas §ade contratos/reembolsos!`);
        }
      } catch (e) {}
    }, 60);
  });
}

export function openServicesMenu(player, isAdmin, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const services = loadJson(SERVICES_KEY, []);
    const contracts = loadJson(CONTRACTS_KEY, []);
    const myActive = contracts.filter(
      (c) => c.status === "activo" && (c.clientName === player.name || c.providerName === player.name || isAdmin)
    );

    const form = new ActionFormData()
      .title("§b[TABLON DE SERVICIOS]§r")
      .body(
        `§fServicios disponibles: §a${services.length}/${MAX_SERVICES_GLOBAL}\n` +
        `§fContratos activos (en custodia): §e${myActive.length}\n\n` +
        `§7Sin impuestos (0%). Al contratar, las Esmeraldas quedan retenidas en custodia hasta que el cliente confirme la entrega.`
      )
      .button(`§a[Ver Servicios (${services.length})]`, "textures/items/paper")
      .button("§e[Ofrecer un Servicio]", "textures/items/book_writable")
      .button(`§b[Mis Contratos / Custodia (${myActive.length})]`, "textures/items/emerald")
      .button("§c[Mis Anuncios]", "textures/items/gold_ingot")
      .button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");

    const back = () => openServicesMenu(player, isAdmin, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) openBrowseServices(player, back);
      else if (res.selection === 1) openOfferServiceModal(player, back);
      else if (res.selection === 2) openContractsMenu(player, isAdmin, back);
      else if (res.selection === 3) openMyServiceAds(player, back);
      else if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

function openBrowseServices(player, goBack) {
  const services = loadJson(SERVICES_KEY, []);
  const form = new ActionFormData().title("§a[SERVICIOS DISPONIBLES]§r");
  if (services.length === 0) {
    form.body("§7Nadie ofrece servicios todavia. Se el primero en publicar!");
    form.button("§7[Volver]", "textures/items/arrow");
    showFormSafely(player, form).then(() => goBack());
    return;
  }
  form.body(`§fTienes §a${countPlainEmeralds(player)} Esmeraldas§f.\nElige un servicio:`);
  for (const s of services) {
    form.button(`§e${s.title}\n§a${s.price} Em §8| ${s.providerName}`, "textures/items/paper");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openBrowseServices(player, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection < services.length) {
      openServiceDetail(player, services[res.selection].id, back);
    } else {
      goBack();
    }
  });
}

function openServiceDetail(player, serviceId, goBack) {
  const services = loadJson(SERVICES_KEY, []);
  const s = services.find((x) => x.id === serviceId);
  if (!s) {
    player.sendMessage("§e[SERVICIOS] Ese servicio ya no esta publicado.");
    goBack();
    return;
  }
  const form = new ActionFormData()
    .title("§b[DETALLE DEL SERVICIO]§r")
    .body(
      `§e${s.title}\n` +
      `§fProveedor: §e${s.providerName}\n` +
      `§fPrecio: §a${s.price} Esmeraldas §7(0% impuesto, en custodia)\n\n` +
      `§7${s.desc}`
    );

  if (s.providerName !== player.name) {
    form.button(`§a[Contratar (${s.price} Em en Custodia)]`, "textures/items/emerald");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || s.providerName === player.name || res.selection !== 0) {
      goBack();
      return;
    }
    if (!removePlainEmeralds(player, s.price)) {
      player.sendMessage(`§c[SERVICIOS] Necesitas §a${s.price} Esmeraldas§c.`);
      goBack();
      return;
    }
    const contracts = loadJson(CONTRACTS_KEY, []);
    const c = {
      id: `SV${Date.now().toString().slice(-5)}`,
      serviceTitle: s.title,
      providerName: s.providerName,
      clientName: player.name,
      price: s.price,
      status: "activo",
      createdAt: Date.now()
    };
    contracts.unshift(c);
    if (contracts.length > 30) contracts.length = 30;
    saveJson(CONTRACTS_KEY, contracts);

    player.sendMessage(`§a[SERVICIOS] Contrataste "${s.title}" (#${c.id}). §e${s.price} Em §aquedan en custodia hasta que confirmes la entrega.`);
    const prov = world.getAllPlayers().find((p) => p && p.isValid() && p.name === s.providerName);
    if (prov) {
      prov.sendMessage(`§b[SERVICIOS] §e${player.name} §fte contrato para "${s.title}" (#${c.id}) con §a${s.price} Em en custodia§f!`);
    }
    if (servicesCtx && typeof servicesCtx.sendDiscordEvent === "function") {
      servicesCtx.sendDiscordEvent(
        "avisos",
        `Nuevo Contrato de Servicio (#${c.id})`,
        `**Cliente:** ${player.name}\n**Proveedor:** ${s.providerName}\n**Servicio:** ${s.title}\n**En custodia:** ${s.price} Esmeraldas (0% impuesto)`,
        3447003
      );
    }
    goBack();
  });
}

function openOfferServiceModal(player, goBack) {
  const services = loadJson(SERVICES_KEY, []);
  if (services.length >= MAX_SERVICES_GLOBAL) {
    player.sendMessage("§c[SERVICIOS] Limite global alcanzado.");
    goBack();
    return;
  }
  const mine = services.filter((s) => s.providerName === player.name);
  if (mine.length >= MAX_SERVICES_PER_PLAYER) {
    player.sendMessage(`§c[SERVICIOS] Maximo ${MAX_SERVICES_PER_PLAYER} anuncios activos por jugador.`);
    goBack();
    return;
  }

  const modal = new ModalFormData()
    .title("§e[OFRECER SERVICIO]§r")
    .textField("Titulo del servicio", "Ej: Construccion / Granja / Ayuda Boss", "")
    .textField("Precio en Esmeraldas (1 a 5000)", "Ej: 64", "32")
    .textField("Descripcion breve", "Que incluye tu servicio", "");

  showFormSafely(player, modal).then((res) => {
    if (!res || res.canceled || !res.formValues) { goBack(); return; }
    const title = String(res.formValues[0] || "").trim().slice(0, 40);
    const price = parseInt(String(res.formValues[1] || "").trim(), 10);
    const desc = String(res.formValues[2] || "").trim().slice(0, 140) || "Acordar detalles con el proveedor.";
    if (!title || isNaN(price) || price < 1 || price > 5000) {
      player.sendMessage("§c[SERVICIOS] Indica un titulo y precio valido (1 a 5000 Em).");
      goBack();
      return;
    }

    const fresh = loadJson(SERVICES_KEY, []);
    fresh.push({
      id: `S${Date.now().toString().slice(-6)}`,
      providerName: player.name,
      title,
      price,
      desc,
      createdAt: Date.now()
    });
    saveJson(SERVICES_KEY, fresh);
    world.sendMessage(`§b[SERVICIOS] §e${player.name} §fofrece: §a"${title}" §fpor §a${price} Esmeraldas§f!`);
    goBack();
  });
}

function openContractsMenu(player, isAdmin, goBack) {
  const contracts = loadJson(CONTRACTS_KEY, []).filter(
    (c) => c.status === "activo" && (c.clientName === player.name || c.providerName === player.name || isAdmin)
  );
  const form = new ActionFormData().title("§b[CONTRATOS EN CUSTODIA]§r");
  if (contracts.length === 0) {
    form.body("§7No tienes contratos activos en este momento.");
    form.button("§7[Volver]", "textures/items/arrow");
    showFormSafely(player, form).then(() => goBack());
    return;
  }
  form.body("§fSelecciona un contrato para gestionar:");
  for (const c of contracts) {
    form.button(`§e#${c.id} ${c.serviceTitle}\n§8${c.clientName} -> ${c.providerName} (${c.price} Em)`, "textures/items/emerald");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openContractsMenu(player, isAdmin, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection >= contracts.length) { goBack(); return; }
    const c = contracts[res.selection];
    const isClient = c.clientName === player.name;
    const isProvider = c.providerName === player.name;

    const detail = new ActionFormData()
      .title(`§b[CONTRATO #${c.id}]§r`)
      .body(
        `§e${c.serviceTitle}\n` +
        `§fCliente: §e${c.clientName}\n` +
        `§fProveedor: §e${c.providerName}\n` +
        `§fEn custodia: §a${c.price} Esmeraldas`
      );
    const actions = [];
    if (isClient || isAdmin) {
      detail.button("§a[Entregado -> Liberar Pago al Proveedor]", "textures/items/emerald");
      actions.push("release");
    }
    if (isProvider || isAdmin) {
      detail.button("§c[Cancelar -> Reembolsar al Cliente]", "textures/blocks/barrier");
      actions.push("refund");
    }
    detail.button("§7[Volver]", "textures/items/arrow");
    actions.push("back");

    showFormSafely(player, detail).then((dRes) => {
      if (!dRes || dRes.canceled || dRes.selection === undefined) { back(); return; }
      const act = actions[dRes.selection];
      if (act === "back") { back(); return; }

      const fresh = loadJson(CONTRACTS_KEY, []);
      const target = fresh.find((x) => x.id === c.id && x.status === "activo");
      if (!target) { player.sendMessage("§e[SERVICIOS] Ese contrato ya fue cerrado."); back(); return; }

      if (act === "release") {
        target.status = "completado";
        saveJson(CONTRACTS_KEY, fresh);
        payOrQueue(
          target.providerName,
          target.price,
          `§a[SERVICIOS] Contrato #${target.id} completado! Recibiste §e${target.price} Esmeraldas§a.`
        );
        player.sendMessage(`§a[SERVICIOS] Liberaste §e${target.price} Em §apara ${target.providerName}.`);
        if (servicesCtx && typeof servicesCtx.sendDiscordEvent === "function") {
          servicesCtx.sendDiscordEvent(
            "avisos",
            `Contrato Completado (#${target.id})`,
            `**Servicio:** ${target.serviceTitle}\n**Cliente:** ${target.clientName}\n**Proveedor:** ${target.providerName}\n**Pago liberado:** ${target.price} Em (0% impuesto)`,
            3066993
          );
        }
      } else if (act === "refund") {
        target.status = "cancelado";
        saveJson(CONTRACTS_KEY, fresh);
        payOrQueue(
          target.clientName,
          target.price,
          `§e[SERVICIOS] Contrato #${target.id} cancelado. Se te reembolsaron §a${target.price} Esmeraldas§e.`
        );
        player.sendMessage(`§e[SERVICIOS] Contrato #${target.id} cancelado y reembolsado.`);
      }
      back();
    });
  });
}

function openMyServiceAds(player, goBack) {
  const mine = loadJson(SERVICES_KEY, []).filter((s) => s.providerName === player.name);
  const form = new ActionFormData().title("§c[MIS ANUNCIOS]§r");
  if (mine.length === 0) {
    form.body("§7No tienes servicios publicados.");
    form.button("§7[Volver]", "textures/items/arrow");
    showFormSafely(player, form).then(() => goBack());
    return;
  }
  form.body("§fPulsa un anuncio para retirarlo:");
  for (const s of mine) {
    form.button(`§c[Retirar] §e${s.title} (${s.price} Em)`, "textures/items/paper");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openMyServiceAds(player, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection >= mine.length) { goBack(); return; }
    const remId = mine[res.selection].id;
    const fresh = loadJson(SERVICES_KEY, []).filter((s) => s.id !== remId);
    saveJson(SERVICES_KEY, fresh);
    player.sendMessage("§e[SERVICIOS] Anuncio retirado.");
    back();
  });
}
