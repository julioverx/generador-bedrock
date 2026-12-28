import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { sendDiscordEvent } from "./discordBridge.js";

// ============================================================
// MONTHLY PAID MEMBERSHIP (VIP) & 30-MIN DAILY PLAYTIME LIMIT
// - Cycle resets on the 16th of each month at 12:00 AM (UTC-4)
// - Daily 30-min quota resets every day at 12:00 AM (UTC-4)
// - Warnings at 15m, 20m, 25m played (+1m final & 10s countdown)
// - Managed via Clock HUD (Admin) or Console scriptevent villa:vip
// ============================================================

const PLAYTIME_CONFIG_KEY = "villa_playtime_config";
const PLAYTIME_DAILY_KEY = "villa_playtime_daily";
const PLAYTIME_LIMIT_SECONDS = 1800; // 30 minutes
const PLAYTIME_UTC_OFFSET_MS = -4 * 60 * 60 * 1000; // UTC-4
export const PLAYTIME_OWNER_NAMES = new Set(["teoremasine", "amerot3665"]);
export const PLAYTIME_MANAGERS = new Set(["teoremasine", "amerot3665", "gllysel5913"]);
const INITIAL_PAID_VIPS = ["teoremasine", "amerot3665", "mmg4054", "RoyAVL14", "danix2410", "Gllysel5913"];
const PLAYTIME_KICK_REASON = "Tu tiempo gratuito de 30 min por hoy terminó. Vuelve mañana a las 12:00 AM o colabora en Discord para acceso ilimitado 24/7.";

let playtimeConfigCache = null;
let playtimeDailyCache = null;
let playtimeLoaded = false;
let playtimeTickCounter = 0;
const playtimeKickCooldown = new Map(); // lowerName -> timestamp ms

function pad2(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

function getUtc4DateParts(nowMs = Date.now()) {
  const d = new Date(nowMs + PLAYTIME_UTC_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds()
  };
}

function getDailyDateKey(nowMs = Date.now()) {
  const p = getUtc4DateParts(nowMs);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

function getBillingCycleKey(nowMs = Date.now()) {
  const p = getUtc4DateParts(nowMs);
  if (p.day >= 16) {
    return `${p.year}-${pad2(p.month)}-16`;
  }
  const prevYear = p.month === 1 ? p.year - 1 : p.year;
  const prevMonth = p.month === 1 ? 12 : p.month - 1;
  return `${prevYear}-${pad2(prevMonth)}-16`;
}

function getNextMonthlyResetLabel(nowMs = Date.now()) {
  const p = getUtc4DateParts(nowMs);
  if (p.day >= 16) {
    const nextYear = p.month === 12 ? p.year + 1 : p.year;
    const nextMonth = p.month === 12 ? 1 : p.month + 1;
    return `16/${pad2(nextMonth)}/${nextYear}`;
  }
  return `16/${pad2(p.month)}/${p.year}`;
}

function savePlaytimeConfig(cfg) {
  try {
    world.setDynamicProperty(PLAYTIME_CONFIG_KEY, JSON.stringify(cfg));
  } catch (e) {}
}

function savePlaytimeDaily(daily) {
  try {
    world.setDynamicProperty(PLAYTIME_DAILY_KEY, JSON.stringify(daily));
  } catch (e) {}
}

function ensurePlaytimeLoaded() {
  if (playtimeLoaded && playtimeConfigCache && playtimeDailyCache) return;
  playtimeLoaded = true;

  try {
    const rawCfg = world.getDynamicProperty(PLAYTIME_CONFIG_KEY);
    if (typeof rawCfg === "string" && rawCfg.length > 0) {
      const parsed = JSON.parse(rawCfg);
      if (parsed && Array.isArray(parsed.vipList) && typeof parsed.billingCycle === "string") {
        playtimeConfigCache = {
          enabled: parsed.enabled !== false,
          billingCycle: parsed.billingCycle,
          vipList: parsed.vipList,
          previousVipList: Array.isArray(parsed.previousVipList) ? parsed.previousVipList : []
        };
      }
    }
  } catch (e) {}

  if (!playtimeConfigCache) {
    playtimeConfigCache = {
      enabled: true,
      billingCycle: getBillingCycleKey(),
      vipList: [...INITIAL_PAID_VIPS],
      previousVipList: []
    };
    savePlaytimeConfig(playtimeConfigCache);
  }

  const todayKey = getDailyDateKey();
  try {
    const rawDaily = world.getDynamicProperty(PLAYTIME_DAILY_KEY);
    if (typeof rawDaily === "string" && rawDaily.length > 0) {
      const parsedDaily = JSON.parse(rawDaily);
      if (parsedDaily && parsedDaily.dateKey === todayKey && parsedDaily.usage && typeof parsedDaily.usage === "object") {
        playtimeDailyCache = parsedDaily;
      }
    }
  } catch (e) {}

  if (!playtimeDailyCache) {
    playtimeDailyCache = {
      dateKey: todayKey,
      usage: {}
    };
    savePlaytimeDaily(playtimeDailyCache);
  }
}

function notifyVipConsole(msg) {
  try {
    console.warn(msg.replace(/§./g, ""));
  } catch (e) {}
}

function findOnlinePlayerByName(name) {
  const lower = String(name || "").toLowerCase();
  for (const p of world.getAllPlayers()) {
    try {
      if (p.isValid() && p.name.toLowerCase() === lower) return p;
    } catch (e) {}
  }
  return null;
}

function cleanGamertag(raw) {
  return String(raw || "").trim().replace(/^["']+|["']+$/g, "").trim();
}

function formatMinutesSeconds(sec) {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}m ${pad2(s)}s`;
}

function checkPlaytimeRollovers() {
  ensurePlaytimeLoaded();
  const currentCycle = getBillingCycleKey();
  if (playtimeConfigCache.billingCycle !== currentCycle) {
    const nonOwners = playtimeConfigCache.vipList.filter(
      (n) => !PLAYTIME_OWNER_NAMES.has(String(n).toLowerCase())
    );
    if (nonOwners.length > 0) {
      playtimeConfigCache.previousVipList = nonOwners;
    }
    playtimeConfigCache.vipList = ["teoremasine", "amerot3665"];
    playtimeConfigCache.billingCycle = currentCycle;
    savePlaytimeConfig(playtimeConfigCache);

    const msg = `§6§l[CORTE MENSUAL - DIA 16]§r §fNuevo ciclo mensual (§e${currentCycle}§f). La lista de pagados se ha reiniciado. Confirma tu pago con administracion para recuperar acceso ilimitado.`;
    notifyVipConsole(msg);
    sendDiscordEvent("staff", "Corte Mensual - Dia 16", msg, 15844367);
    try {
      world.sendMessage(`\n${msg}\n`);
    } catch (e) {}
  }

  const todayKey = getDailyDateKey();
  if (playtimeDailyCache.dateKey !== todayKey) {
    playtimeDailyCache = {
      dateKey: todayKey,
      usage: {}
    };
    playtimeKickCooldown.clear();
    savePlaytimeDaily(playtimeDailyCache);

    for (const p of world.getAllPlayers()) {
      try {
        if (p.isValid() && !isPlayerPaidVip(p.name)) {
          p.sendMessage("§a[TIEMPO DIARIO] §fEs medianoche (12:00 AM). Tus 30 minutos gratuitos diarios se han reiniciado.");
        }
      } catch (e) {}
    }
  }
}

export function canManageVip(player) {
  try {
    if (!player || !player.name) return false;
    return PLAYTIME_MANAGERS.has(player.name.toLowerCase()) || player.hasTag("admin_vip");
  } catch (e) {
    return false;
  }
}

export function isPlayerPaidVip(name) {
  ensurePlaytimeLoaded();
  const lower = String(name || "").toLowerCase();
  if (PLAYTIME_OWNER_NAMES.has(lower)) return true;
  return playtimeConfigCache.vipList.some((v) => String(v).toLowerCase() === lower);
}

function getOrCreateDailyRecord(playerName) {
  ensurePlaytimeLoaded();
  const lower = String(playerName || "").toLowerCase();
  let rec = playtimeDailyCache.usage[lower];
  if (!rec || typeof rec !== "object") {
    rec = {
      name: playerName,
      seconds: 0,
      warned15: false,
      warned20: false,
      warned25: false,
      warned29: false
    };
    playtimeDailyCache.usage[lower] = rec;
  } else {
    rec.name = playerName;
  }
  return rec;
}

export function getPlaytimeStatusBadge(playerName) {
  ensurePlaytimeLoaded();
  checkPlaytimeRollovers();
  if (!playtimeConfigCache.enabled) {
    return "§7[Limite 30m: Pausado]";
  }
  if (isPlayerPaidVip(playerName)) {
    return "§a[Membresia: PAGADO - Ilimitado]";
  }
  const rec = getOrCreateDailyRecord(playerName);
  const rem = Math.max(0, PLAYTIME_LIMIT_SECONDS - rec.seconds);
  return `§e[Membresia: Gratuito - Restan ${formatMinutesSeconds(rem)} hoy]`;
}

function addVipPlayer(rawName) {
  ensurePlaytimeLoaded();
  const name = cleanGamertag(rawName);
  if (!name) return { ok: false, msg: "§c[PAGOS] Gamertag invalido." };

  const lower = name.toLowerCase();
  const exists = playtimeConfigCache.vipList.some((v) => String(v).toLowerCase() === lower);
  if (exists) {
    return { ok: false, msg: `§e[PAGOS] ${name} ya estaba en la lista de PAGADOS.` };
  }

  playtimeConfigCache.vipList.push(name);
  savePlaytimeConfig(playtimeConfigCache);
  playtimeKickCooldown.delete(lower);

  const online = findOnlinePlayerByName(name);
  if (online) {
    try {
      online.sendMessage("§a[MEMBRESIA] §fTu pago ha sido confirmado. Ahora tienes acceso ilimitado 24/7.");
      online.playSound("random.levelup", { volume: 1.0, pitch: 1.2 });
    } catch (e) {}
  }

  const msg = `§a[PAGOS] ${name} agregado a PAGADOS (acceso ilimitado).`;
  notifyVipConsole(msg);
  return { ok: true, msg };
}

function removeVipPlayer(rawName) {
  ensurePlaytimeLoaded();
  const name = cleanGamertag(rawName);
  if (!name) return { ok: false, msg: "§c[PAGOS] Gamertag invalido." };

  const lower = name.toLowerCase();
  if (PLAYTIME_OWNER_NAMES.has(lower)) {
    return { ok: false, msg: `§c[PAGOS] No se puede quitar al propietario (${name}).` };
  }

  const prevLen = playtimeConfigCache.vipList.length;
  playtimeConfigCache.vipList = playtimeConfigCache.vipList.filter((v) => String(v).toLowerCase() !== lower);
  if (playtimeConfigCache.vipList.length === prevLen) {
    return { ok: false, msg: `§e[PAGOS] ${name} no estaba en la lista de PAGADOS.` };
  }

  savePlaytimeConfig(playtimeConfigCache);
  const online = findOnlinePlayerByName(name);
  if (online) {
    try {
      online.sendMessage("§e[MEMBRESIA] §fTu acceso ha pasado a modo gratuito (30 minutos diarios).");
    } catch (e) {}
  }

  const msg = `§e[PAGOS] ${name} removido de PAGADOS (ahora tiene limite de 30m/dia).`;
  notifyVipConsole(msg);
  return { ok: true, msg };
}

function resetPlayerDailyQuota(rawName) {
  ensurePlaytimeLoaded();
  const name = cleanGamertag(rawName);
  if (!name) return { ok: false, msg: "§c[PAGOS] Gamertag invalido." };

  const lower = name.toLowerCase();
  playtimeDailyCache.usage[lower] = {
    name,
    seconds: 0,
    warned15: false,
    warned20: false,
    warned25: false,
    warned29: false
  };
  savePlaytimeDaily(playtimeDailyCache);
  playtimeKickCooldown.delete(lower);

  const online = findOnlinePlayerByName(name);
  if (online) {
    try {
      online.sendMessage("§a[TIEMPO DIARIO] §fUn administrador ha reiniciado tus 30 minutos gratuitos de hoy.");
    } catch (e) {}
  }

  const msg = `§a[PAGOS] Se reiniciaron los 30 minutos diarios de ${name}.`;
  notifyVipConsole(msg);
  return { ok: true, msg };
}

function setPlaytimeEnabled(enabled) {
  ensurePlaytimeLoaded();
  playtimeConfigCache.enabled = Boolean(enabled);
  savePlaytimeConfig(playtimeConfigCache);
  const msg = playtimeConfigCache.enabled
    ? "§a[PAGOS] Limite diario de 30 minutos ACTIVADO."
    : "§e[PAGOS] Limite diario de 30 minutos PAUSADO (acceso libre temporal).";
  notifyVipConsole(msg);
  return { ok: true, msg };
}

function forceMonthlyReset() {
  ensurePlaytimeLoaded();
  const nonOwners = playtimeConfigCache.vipList.filter(
    (n) => !PLAYTIME_OWNER_NAMES.has(String(n).toLowerCase())
  );
  if (nonOwners.length > 0) {
    playtimeConfigCache.previousVipList = nonOwners;
  }
  playtimeConfigCache.vipList = ["teoremasine", "amerot3665"];
  playtimeConfigCache.billingCycle = getBillingCycleKey();
  savePlaytimeConfig(playtimeConfigCache);
  playtimeKickCooldown.clear();

  const msg = `§6§l[CORTE MENSUAL MANUAL]§r §fLa lista de pagados ha sido reiniciada. Mes anterior respaldado (${playtimeConfigCache.previousVipList.length} jugadores).`;
  notifyVipConsole(msg);
    sendDiscordEvent("staff", "Corte Mensual - Dia 16", msg, 15844367);
    try {
      world.sendMessage(`\n${msg}\n`);
    } catch (e) {}
  return { ok: true, msg };
}

function kickPlayerForQuota(player) {
  try {
    if (!player || !player.isValid()) return;
    const lower = player.name.toLowerCase();
    const now = Date.now();
    const lastKick = playtimeKickCooldown.get(lower) ?? 0;
    if (now - lastKick < 15000) return;
    playtimeKickCooldown.set(lower, now);

    const safeName = player.name.replace(/"/g, "");
    const dim = world.getDimension("overworld");
    dim.runCommandAsync(`kick "${safeName}" ${PLAYTIME_KICK_REASON}`).catch(() => {
      notifyVipConsole(`[PAGOS] No se pudo expulsar a ${safeName}. Verifica que no sea OP en permissions.json (deop "${safeName}").`);
    });
  } catch (e) {}
}


// --- ADMIN HUD MENUS (PLAIN MOJANG TEXT, NO EMOJIS) ---

let lastVipOnBack = null;
export function openAdminVipMenu(player, onBack = undefined) {
  if (onBack !== undefined) lastVipOnBack = onBack;
  try {
    if (!player || !player.isValid() || !canManageVip(player)) return;
    ensurePlaytimeLoaded();
    checkPlaytimeRollovers();

    const stateLabel = playtimeConfigCache.enabled ? "§aACTIVO" : "§ePAUSADO";
    const nextReset = getNextMonthlyResetLabel();
    const vipText = playtimeConfigCache.vipList.length > 0
      ? playtimeConfigCache.vipList.join(", ")
      : "Ninguno";

    const form = new ActionFormData();
    form.title("§6[GESTION DE PAGOS - 30M]§r");
    form.body(
      `§fEstado del limite: ${stateLabel}\n` +
      `§fCiclo actual: §e${playtimeConfigCache.billingCycle}\n` +
      `§fProximo corte (dia 16): §b${nextReset}\n` +
      `§fPagados (${playtimeConfigCache.vipList.length}): §a${vipText}`
    );

    form.button("§a[+] Marcar como PAGADO (VIP)");
    form.button("§c[-] Quitar de PAGADOS (30m)");
    form.button("§b[Ver Tiempos de Hoy / Reiniciar 30m]");
    form.button("§e[Renovar VIPs del Mes Pasado]");
    form.button("§d[Pausar / Activar Limite 30m]");
    form.button("§7[Volver]");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        openAdminAddVipMenu(player);
      } else if (res.selection === 1) {
        openAdminRemoveVipMenu(player);
      } else if (res.selection === 2) {
        openAdminDailyUsageMenu(player);
      } else if (res.selection === 3) {
        openAdminRenewPrevVipMenu(player);
      } else if (res.selection === 4) {
        const result = setPlaytimeEnabled(!playtimeConfigCache.enabled);
        player.sendMessage(result.msg);
        openAdminVipMenu(player);
      } else if (res.selection === 5) {
        if (typeof lastVipOnBack === "function") lastVipOnBack(player);
      }
    }).catch(() => {});
  } catch (e) {}
}

function openAdminAddVipMenu(player) {
  try {
    if (!player || !player.isValid() || !canManageVip(player)) return;
    ensurePlaytimeLoaded();

    const onlineNonVips = world.getAllPlayers().filter((p) => p.isValid() && !isPlayerPaidVip(p.name));

    const form = new ActionFormData();
    form.title("§6[MARCAR COMO PAGADO]§r");
    form.body("§fSelecciona un jugador conectado o escribe su Gamertag manualmente:");
    form.button("§e[Escribir Gamertag Manual]");
    for (const p of onlineNonVips) {
      form.button(`§a[+] §f${p.name}`);
    }
    form.button("§7[Volver]");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        const modal = new ModalFormData();
        modal.title("§6[AGREGAR PAGADO]§r");
        modal.textField("Gamertag exacto de Minecraft:", "Ej: Steve123");
        modal.show(player).then((mRes) => {
          if (mRes.canceled || !mRes.formValues) return;
          const typed = String(mRes.formValues[0] || "").trim();
          const result = addVipPlayer(typed);
          player.sendMessage(result.msg);
          openAdminVipMenu(player);
        }).catch(() => {});
      } else if (res.selection <= onlineNonVips.length) {
        const chosen = onlineNonVips[res.selection - 1];
        const result = addVipPlayer(chosen.name);
        player.sendMessage(result.msg);
        openAdminVipMenu(player);
      } else {
        openAdminVipMenu(player);
      }
    }).catch(() => {});
  } catch (e) {}
}

function openAdminRemoveVipMenu(player) {
  try {
    if (!player || !player.isValid() || !canManageVip(player)) return;
    ensurePlaytimeLoaded();

    const removable = playtimeConfigCache.vipList.filter(
      (n) => !PLAYTIME_OWNER_NAMES.has(String(n).toLowerCase())
    );

    const form = new ActionFormData();
    form.title("§6[QUITAR DE PAGADOS]§r");
    if (removable.length === 0) {
      form.body("§eNo hay jugadores para quitar (el propietario siempre es inmune).");
      form.button("§7[Volver]");
      form.show(player).then(() => openAdminVipMenu(player)).catch(() => {});
      return;
    }

    form.body("§fSelecciona el jugador al que deseas pasar a limite de 30m/dia:");
    for (const name of removable) {
      form.button(`§c[-] §f${name}`);
    }
    form.button("§7[Volver]");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection < removable.length) {
        const result = removeVipPlayer(removable[res.selection]);
        player.sendMessage(result.msg);
      }
      openAdminVipMenu(player);
    }).catch(() => {});
  } catch (e) {}
}

function openAdminDailyUsageMenu(player) {
  try {
    if (!player || !player.isValid() || !canManageVip(player)) return;
    ensurePlaytimeLoaded();
    checkPlaytimeRollovers();

    const entries = Object.values(playtimeDailyCache.usage || {}).filter(
      (rec) => rec && rec.name && !isPlayerPaidVip(rec.name)
    );
    entries.sort((a, b) => (b.seconds || 0) - (a.seconds || 0));

    const form = new ActionFormData();
    form.title("§6[TIEMPOS DE HOY]§r");
    if (entries.length === 0) {
      form.body(`§7Fecha (UTC-4): ${playtimeDailyCache.dateKey}\n§fNingun jugador gratuito ha jugado hoy todavia.`);
      form.button("§7[Volver]");
      form.show(player).then(() => openAdminVipMenu(player)).catch(() => {});
      return;
    }

    form.body(`§7Fecha (UTC-4): ${playtimeDailyCache.dateKey}\n§fToca un jugador para reiniciar sus 30 minutos de hoy:`);
    for (const rec of entries) {
      const rem = Math.max(0, PLAYTIME_LIMIT_SECONDS - (rec.seconds || 0));
      const color = rem === 0 ? "§c" : "§e";
      form.button(`${color}${rec.name} §7(${formatMinutesSeconds(rec.seconds || 0)} usados / ${formatMinutesSeconds(rem)} rest.)`);
    }
    form.button("§7[Volver]");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection < entries.length) {
        const result = resetPlayerDailyQuota(entries[res.selection].name);
        player.sendMessage(result.msg);
      }
      openAdminVipMenu(player);
    }).catch(() => {});
  } catch (e) {}
}

function openAdminRenewPrevVipMenu(player) {
  try {
    if (!player || !player.isValid() || !canManageVip(player)) return;
    ensurePlaytimeLoaded();

    const prevPending = (playtimeConfigCache.previousVipList || []).filter(
      (n) => !isPlayerPaidVip(n)
    );

    const form = new ActionFormData();
    form.title("§6[RENOVAR MES PASADO]§r");
    if (prevPending.length === 0) {
      form.body("§7No hay jugadores pendientes de renovar del ciclo anterior.");
      form.button("§7[Volver]");
      form.show(player).then(() => openAdminVipMenu(player)).catch(() => {});
      return;
    }

    form.body("§fToca un jugador del mes pasado para renovarlo en este ciclo:");
    for (const name of prevPending) {
      form.button(`§e[Renovar] §f${name}`);
    }
    form.button("§7[Volver]");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection < prevPending.length) {
        const result = addVipPlayer(prevPending[res.selection]);
        player.sendMessage(result.msg);
        openAdminRenewPrevVipMenu(player);
      } else {
        openAdminVipMenu(player);
      }
    }).catch(() => {});
  } catch (e) {}
}


let playtimeInitialized = false;
export function initPlaytime() {
  if (playtimeInitialized) return;
  playtimeInitialized = true;
  ensurePlaytimeLoaded();
  checkPlaytimeRollovers();

world.afterEvents.playerSpawn.subscribe((event) => {
  try {
    if (!event.initialSpawn) return;
    const player = event.player;
    if (!player || !player.isValid()) return;

    ensurePlaytimeLoaded();
    checkPlaytimeRollovers();

    if (!playtimeConfigCache.enabled || isPlayerPaidVip(player.name)) return;

    const rec = getOrCreateDailyRecord(player.name);
    if (rec.seconds >= PLAYTIME_LIMIT_SECONDS) {
      system.runTimeout(() => {
        try {
          if (player.isValid() && playtimeConfigCache.enabled && !isPlayerPaidVip(player.name)) {
            kickPlayerForQuota(player);
          }
        } catch (e) {}
      }, 20);
    } else {
      const rem = PLAYTIME_LIMIT_SECONDS - rec.seconds;
      system.runTimeout(() => {
        try {
          if (player.isValid() && playtimeConfigCache.enabled && !isPlayerPaidVip(player.name)) {
            player.sendMessage(`§e[TIEMPO DIARIO] §fModo gratuito: te quedan §a${formatMinutesSeconds(rem)} §fhoy (reinicio 12:00 AM UTC-4).`);
          }
        } catch (e) {}
      }, 40);
    }
  } catch (e) {}
});

world.afterEvents.playerLeave.subscribe(() => {
  try {
    if (playtimeLoaded && playtimeDailyCache) {
      savePlaytimeDaily(playtimeDailyCache);
    }
  } catch (e) {}
});

system.runInterval(() => {
  try {
    ensurePlaytimeLoaded();
    checkPlaytimeRollovers();
    if (!playtimeConfigCache.enabled) return;

    let anyUnpaidOnline = false;
    for (const player of world.getAllPlayers()) {
      try {
        if (!player || !player.isValid()) continue;
        if (isPlayerPaidVip(player.name)) continue;

        anyUnpaidOnline = true;
        const rec = getOrCreateDailyRecord(player.name);
        rec.seconds++;

        if (rec.seconds >= 900 && !rec.warned15) {
          rec.warned15 = true;
          player.sendMessage("§e[TIEMPO DIARIO] §fLlevas §e15 minutos §fjugados hoy. Te quedan §a15 minutos§f.");
          try { player.playSound("note.pling", { volume: 0.9, pitch: 1.0 }); } catch (e) {}
          savePlaytimeDaily(playtimeDailyCache);
        } else if (rec.seconds >= 1200 && !rec.warned20) {
          rec.warned20 = true;
          player.sendMessage("§6[TIEMPO DIARIO] §fLlevas §620 minutos §fjugados hoy. Te quedan §e10 minutos§f.");
          try { player.playSound("note.pling", { volume: 0.9, pitch: 1.1 }); } catch (e) {}
          savePlaytimeDaily(playtimeDailyCache);
        } else if (rec.seconds >= 1500 && !rec.warned25) {
          rec.warned25 = true;
          player.sendMessage("§c[TIEMPO DIARIO] §fLlevas §c25 minutos §fjugados hoy. Te quedan §c5 minutos§f. Ve poniendote a salvo.");
          try { player.playSound("note.pling", { volume: 1.0, pitch: 0.9 }); } catch (e) {}
          savePlaytimeDaily(playtimeDailyCache);
        } else if (rec.seconds >= 1740 && !rec.warned29) {
          rec.warned29 = true;
          player.sendMessage("§c§l[AVISO FINAL]§r §fTe queda §c1 minuto §fde juego gratuito hoy. Guarda tus cosas en un lugar seguro.");
          try { player.playSound("random.orb", { volume: 1.0, pitch: 0.8 }); } catch (e) {}
          savePlaytimeDaily(playtimeDailyCache);
        }

        if (rec.seconds >= 1790 && rec.seconds < PLAYTIME_LIMIT_SECONDS) {
          const left = PLAYTIME_LIMIT_SECONDS - rec.seconds;
          try {
            player.onScreenDisplay.setActionBar(`§c§l[DESCONEXION EN ${left}s] §fPonte a salvo!`);
          } catch (e) {}
        }

        if (rec.seconds >= PLAYTIME_LIMIT_SECONDS) {
          savePlaytimeDaily(playtimeDailyCache);
          kickPlayerForQuota(player);
        }
      } catch (e) {}
    }

    playtimeTickCounter++;
    if (anyUnpaidOnline && playtimeTickCounter >= 15) {
      playtimeTickCounter = 0;
      savePlaytimeDaily(playtimeDailyCache);
    }
  } catch (e) {}
}, 20);


// --- CONSOLE / SCHEDULED TASK COMMANDS: scriptevent villa:vip ... ---

system.afterEvents.scriptEventReceive.subscribe((event) => {
  try {
    if (event.id !== "villa:vip") return;
    ensurePlaytimeLoaded();
    checkPlaytimeRollovers();

    const rawMsg = (event.message || "").trim();
    const match = rawMsg.match(/^(\S+)(?:\s+([\s\S]+))?$/);
    const action = match ? match[1].toLowerCase() : "list";
    const arg = match && match[2] ? cleanGamertag(match[2]) : "";

    if (action === "add" || action === "agregar") {
      if (!arg) {
        notifyVipConsole("[PAGOS] Uso: scriptevent villa:vip add <Gamertag>");
        return;
      }
      addVipPlayer(arg);
    } else if (action === "remove" || action === "quitar") {
      if (!arg) {
        notifyVipConsole("[PAGOS] Uso: scriptevent villa:vip remove <Gamertag>");
        return;
      }
      removeVipPlayer(arg);
    } else if (action === "reset" || action === "reiniciar") {
      if (!arg) {
        notifyVipConsole("[PAGOS] Uso: scriptevent villa:vip reset <Gamertag>");
        return;
      }
      resetPlayerDailyQuota(arg);
    } else if (action === "toggle") {
      const val = arg.toLowerCase();
      if (val === "on" || val === "true" || val === "activar") {
        setPlaytimeEnabled(true);
      } else if (val === "off" || val === "false" || val === "pausar") {
        setPlaytimeEnabled(false);
      } else {
        setPlaytimeEnabled(!playtimeConfigCache.enabled);
      }
    } else if (action === "resetmonth" || action === "corte") {
      forceMonthlyReset();
    } else if (action === "list" || action === "lista" || action === "status") {
      const status = playtimeConfigCache.enabled ? "ACTIVO" : "PAUSADO";
      notifyVipConsole(`[PAGOS] Estado: ${status} | Ciclo: ${playtimeConfigCache.billingCycle} | Proximo corte: ${getNextMonthlyResetLabel()}`);
      notifyVipConsole(`[PAGOS] Pagados (${playtimeConfigCache.vipList.length}): ${playtimeConfigCache.vipList.join(", ")}`);
      const usageEntries = Object.values(playtimeDailyCache.usage || {});
      if (usageEntries.length === 0) {
        notifyVipConsole(`[PAGOS] Uso hoy (${playtimeDailyCache.dateKey}): Ningun jugador gratuito registrado hoy.`);
      } else {
        const summary = usageEntries.map((r) => `${r.name}=${formatMinutesSeconds(r.seconds || 0)}`).join(", ");
        notifyVipConsole(`[PAGOS] Uso hoy (${playtimeDailyCache.dateKey}): ${summary}`);
      }
    } else {
      notifyVipConsole("[PAGOS] Uso: scriptevent villa:vip <add|remove|list|reset|toggle on/off|resetmonth>");
    }
  } catch (e) {}
});
}
