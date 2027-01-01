import { world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { openAALMenu } from "./aal/init.js";
import { openAdminVipMenu, canManageVip } from "./playtime.js";
import {
  startPregen,
  pausePregen,
  resumePregen,
  stopPregen,
  getPregenSummary
} from "./pregen.js";
import {
  getVaultChests,
  addVaultChestFromLook,
  removeVaultChestAt,
  getVaultZone,
  getVaultCornerA,
  setVaultCornerAFromPlayer,
  setVaultCornerBFromPlayer,
  clearVaultZone,
  transferPrisonStoneToVaultAsync,
  setPrisonChestsOriginFromPlayer,
  getPrisonChestsOrigin
} from "./escribanoUi.js";
import { openAdminBoxingMenu } from "./boxing.js";
import { openAdminFestivosMenu } from "./festivos.js";
import { openAdminAirdropMenu } from "./airdrop.js";
import { openAdminCoopMenu } from "./coopGoal.js";
import { openAdminVotingMenu } from "./voting.js";
import { publishChangelogNow } from "./changelog.js";
import { openAdminBossesMenu, getSavedAltar } from "./bosses.js";
import { openAdminTribunalMenu } from "./tribunal.js";
import { openAdminDiscotecaMenu } from "./discoteca.js";
import { openAdminSeasonsMenu } from "./seasons.js";
import { openAdminCommunityAuctionsMenu } from "./communityAuctions.js";

const PRISON_CHESTS_TP_PROP = "villa_admin_prison_chests_tp";
const VAULT_TP_PROP = "villa_admin_vault_tp";
const DEFAULT_PRISON_TP = { dimId: "minecraft:overworld", x: 1553.5, y: 69, z: -992.5 };

function getSavedTpPoint(propKey) {
  try {
    const raw = world.getDynamicProperty(propKey);
    if (!raw || typeof raw !== "string") return null;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj.x !== "number" || typeof obj.y !== "number" || typeof obj.z !== "number") return null;
    return obj;
  } catch (e) {
    return null;
  }
}

function saveTpPointHere(admin, propKey, label) {
  try {
    if (!admin || !admin.isValid() || !canManageVip(admin)) return;
    const loc = {
      dimId: admin.dimension.id,
      x: Number(admin.location.x.toFixed(1)),
      y: Number(admin.location.y.toFixed(1)),
      z: Number(admin.location.z.toFixed(1))
    };
    world.setDynamicProperty(propKey, JSON.stringify(loc));
    admin.sendMessage(`§a[TP ADMIN] Punto de §e${label} §afijado en X:${loc.x}, Y:${loc.y}, Z:${loc.z}.`);
    try { admin.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
  } catch (e) {}
}

function teleportAdminTo(admin, loc, label) {
  try {
    if (!admin || !admin.isValid() || !canManageVip(admin)) return false;
    const dim = world.getDimension(loc.dimId || "minecraft:overworld");
    admin.teleport({ x: loc.x, y: loc.y, z: loc.z }, { dimension: dim });
    admin.sendMessage(`§b[TP ADMIN] Teletransportado a §e${label}§b (X:${loc.x}, Y:${loc.y}, Z:${loc.z}).`);
    try { admin.playSound("mob.endermen.portal", { volume: 0.9, pitch: 1.1 }); } catch (e) {}
    return true;
  } catch (e) {
    try { admin.sendMessage(`§c[TP ADMIN] No se pudo teletransportar a ${label}.`); } catch (_) {}
    return false;
  }
}

function tpAdminToVault(admin) {
  const custom = getSavedTpPoint(VAULT_TP_PROP);
  if (custom) {
    teleportAdminTo(admin, custom, "Boveda");
    return;
  }
  const zone = getVaultZone();
  if (zone) {
    teleportAdminTo(
      admin,
      {
        dimId: zone.dim,
        x: Math.floor((zone.x1 + zone.x2) / 2) + 0.5,
        y: zone.y1,
        z: Math.floor((zone.z1 + zone.z2) / 2) + 0.5
      },
      "Zona de Boveda (centro)"
    );
    return;
  }
  const chests = getVaultChests();
  if (chests.length > 0) {
    const c = chests[0];
    teleportAdminTo(admin, { dimId: c.dim, x: c.x + 0.5, y: c.y + 1, z: c.z + 0.5 }, "Boveda (Cofre #1)");
    return;
  }
  admin.sendMessage("§c[TP ADMIN] No hay Boveda registrada. Fija la Zona (A -> B), registra un cofre o pulsa [Fijar TP Boveda Aqui].");
}

function tpAdminToPrisonChests(admin) {
  const custom = getSavedTpPoint(PRISON_CHESTS_TP_PROP);
  if (custom) {
    teleportAdminTo(admin, custom, "Cofres de Prision");
    return;
  }
  if (teleportAdminTo(admin, DEFAULT_PRISON_TP, "Prision (punto por defecto)")) {
    admin.sendMessage("§7[TIP] Parate frente a los cofres de piedra y pulsa [Fijar TP Cofres Prision Aqui] para guardar el punto exacto.");
  }
}

function openAdminQuickTpMenu(admin, callbacks) {
  try {
    if (!admin || !admin.isValid() || !canManageVip(admin)) return;
    const vaultPt = getSavedTpPoint(VAULT_TP_PROP);
    const zone = getVaultZone();
    const chests = getVaultChests();
    const origin = getPrisonChestsOrigin();
    const altar = getSavedAltar();

    const vaultLine = vaultPt
      ? `§aX:${vaultPt.x}, Y:${vaultPt.y}, Z:${vaultPt.z}`
      : zone
        ? `§aZona A->B (${Math.floor((zone.x1 + zone.x2) / 2)}, ${zone.y1}, ${Math.floor((zone.z1 + zone.z2) / 2)})`
        : chests.length > 0
          ? `§eCofre #1 (X:${chests[0].x}, Y:${chests[0].y}, Z:${chests[0].z})`
          : "§cSin fijar";
    const altarLine = altar
      ? `§aX:${altar.x}, Y:${altar.y}, Z:${altar.z}`
      : "§cSin fijar";

    const form = new ActionFormData();
    form.title("§b[TP RAPIDO ADMIN]§r");
    form.body(
      `§fSolo Administradores:\n\n` +
      `§fBoveda: ${vaultLine}\n` +
      `§fOrigen Piedra Prision: §7(X:${origin.x}, Y:${origin.y}, Z:${origin.z})\n` +
      `§fAltar de Jefes: ${altarLine}`
    );

    form.button("§e[TP a la Boveda]", "textures/items/gold_ingot");
    form.button("§a[Enviar Piedra de Prision a la Boveda]", "textures/items/emerald");
    form.button("§5[TP al Altar de Jefes]", "textures/items/nether_star");
    form.button("§a[Fijar TP Boveda Aqui]", "textures/items/compass_item");
    form.button("§7[Volver]", "textures/items/arrow");

    form.show(admin).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        tpAdminToVault(admin);
      } else if (res.selection === 1) {
        admin.sendMessage("§e[BOVEDA] Recolectando piedra y adoquines de la Prision...");
        transferPrisonStoneToVaultAsync(admin, callbacks.sendDiscordEvent);
      } else if (res.selection === 2) {
        if (altar) {
          teleportAdminTo(
            admin,
            { dimId: altar.dimId, x: altar.x + 0.5, y: altar.y + 1.5, z: altar.z + 0.5 },
            "Altar de Jefes"
          );
        } else {
          admin.sendMessage("§c[TP ADMIN] El Altar de Jefes aun no esta fijado.");
        }
      } else if (res.selection === 3) {
        saveTpPointHere(admin, VAULT_TP_PROP, "Boveda");
        openAdminQuickTpMenu(admin, callbacks);
      } else {
        openAdminMasterMenu(admin, callbacks);
      }
    }).catch(() => {});
  } catch (e) {}
}

/**
 * Unified Master Admin Panel launched from the Clock (minecraft:clock).
 * Plain Mojang text + vanilla Bedrock item icons (zero emojis).
 */
export function openAdminMasterMenu(player, callbacks) {
  try {
    if (!player || !player.isValid() || !canManageVip(player)) return;

    const form = new ActionFormData();
    form.title("§6[PANEL DE ADMINISTRACION]§r");
    form.body(
      `§fAdministrador: §e${player.name}\n` +
      `§7Gestiona pagos, auditoria AAL, eventos, pre-generador y prision desde un solo lugar.`
    );

    const actions = [];
    const addBtn = (label, icon, key) => {
      form.button(label, icon);
      actions.push(key);
    };

    addBtn("§a[Pagos y Limite 30m]", "textures/items/emerald", "vip");
    addBtn("§c[Auditoria y Seguridad (AAL)]", "textures/items/compass_item", "aal");
    addBtn("§e[Eventos: La Niebla / Doble XP]", "textures/items/clock_item", "events");
    addBtn("§b[Pre-Generador de Chunks]", "textures/items/map_filled", "pregen");
    addBtn("§4[Prision de la Isla]", "textures/items/iron_pickaxe", "prison");
    addBtn("§4[Tribunal y Juicios]", "textures/items/book_writable", "tribunal");
    addBtn("§d[Ajustar Stats / XP / Mobs]", "textures/items/experience_bottle", "stats");
    addBtn("§e[Boveda del Ministro (Cofres)]", "textures/items/gold_ingot", "vault");
    addBtn("§6[Subasta Comunitaria (Admin)]", "textures/items/emerald", "comm_auctions");
    addBtn("§c[Arena de Boxeo (1v1 / 2v2)]", "textures/items/leather_helmet", "boxing");
    addBtn("§d[Discoteca (Admin / Gerente DJ)]", "textures/items/record_cat", "disco");
    addBtn("§b[Estaciones del Ano]", "textures/items/wheat", "seasons");
    addBtn("§b[Eventos Festivos (Admin)]", "textures/items/fireworks", "festivos");
    addBtn("§6[Airdrop / Cofre del Cielo]", "textures/items/compass_item", "airdrop");
    addBtn("§a[Reto Cooperativo (Admin)]", "textures/items/emerald", "coop");
    addBtn("§d[Votaciones (Admin)]", "textures/items/book_writable", "voting");
    addBtn("§4[Jefes Custom / Altar]", "textures/items/nether_star", "bosses");
    addBtn("§b[TP Rapido (Boveda / Piedra / Altar)]", "textures/items/ender_pearl", "tp");
    addBtn("§b[Publicar Changelog a Discord]", "textures/items/paper", "changelog");
    addBtn("§7[Volver al Menu Principal]", "textures/items/arrow", "back");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];
      const goBack = () => openAdminMasterMenu(player, callbacks);
      if (act === "vip") openAdminVipMenu(player, goBack);
      else if (act === "aal") openAALMenu(player, goBack);
      else if (act === "events") openAdminEventsMenu(player, callbacks);
      else if (act === "pregen") openAdminPregenMenu(player, callbacks);
      else if (act === "prison") openAdminPrisonMenu(player, callbacks);
      else if (act === "tribunal") openAdminTribunalMenu(player, callbacks, goBack);
      else if (act === "stats") openAdminStatsPlayerList(player, callbacks);
      else if (act === "vault") openAdminVaultMenu(player, callbacks);
      else if (act === "comm_auctions") openAdminCommunityAuctionsMenu(player, goBack);
      else if (act === "boxing") openAdminBoxingMenu(player, callbacks, goBack);
      else if (act === "disco") openAdminDiscotecaMenu(player, callbacks, goBack);
      else if (act === "seasons") openAdminSeasonsMenu(player, goBack);
      else if (act === "festivos") openAdminFestivosMenu(player, callbacks, goBack);
      else if (act === "airdrop") openAdminAirdropMenu(player, callbacks, goBack);
      else if (act === "coop") openAdminCoopMenu(player, callbacks, goBack);
      else if (act === "voting") openAdminVotingMenu(player, callbacks, goBack);
      else if (act === "bosses") openAdminBossesMenu(player, callbacks, goBack);
      else if (act === "tp") openAdminQuickTpMenu(player, callbacks);
      else if (act === "changelog") {
        publishChangelogNow(player, callbacks);
        openAdminMasterMenu(player, callbacks);
      } else if (act === "back") {
        callbacks.openClockMainMenu(player);
      }
    }).catch(() => {});
  } catch (e) {}
}

function openAdminEventsMenu(player, callbacks) {
  try {
    if (!player || !player.isValid() || !canManageVip(player)) return;

    const doubleOn = callbacks.isDoubleEventActive();
    const eclipseOn = callbacks.isRedMoonEclipseActive();
    const furiaOn = callbacks.isRedMoonPhase2Active();

    const form = new ActionFormData();
    form.title("§6[EVENTOS DEL SERVIDOR]§r");
    form.body(
      `§fGran Festival (Doble XP): ${doubleOn ? "§aACTIVO" : "§7Inactivo"}\n` +
      `§fLa Niebla: ${eclipseOn ? "§cACTIVO" : "§7Inactivo"}\n` +
      `§fLa Niebla (Furia Maxima): ${furiaOn ? "§4ACTIVO" : "§7Inactivo"}`
    );

    form.button(doubleOn ? "§c[Apagar] §fDoble XP y Esmeraldas" : "§a[Activar] §fDoble XP y Esmeraldas", "textures/items/emerald");
    form.button(eclipseOn ? "§c[Apagar] §fLa Niebla" : "§4[Activar] §fLa Niebla", "textures/items/redstone_dust");
    form.button(furiaOn ? "§c[Apagar] §fLa Niebla (Furia Maxima)" : "§4[Activar] §fLa Niebla (Furia Maxima)", "textures/items/blaze_powder");
    form.button("§7[Volver]", "textures/items/arrow");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        callbacks.setDoubleEvent(!doubleOn);
        openAdminEventsMenu(player, callbacks);
      } else if (res.selection === 1) {
        callbacks.setRedMoonEclipse(!eclipseOn);
        openAdminEventsMenu(player, callbacks);
      } else if (res.selection === 2) {
        callbacks.setRedMoonFuria(!furiaOn);
        openAdminEventsMenu(player, callbacks);
      } else {
        openAdminMasterMenu(player, callbacks);
      }
    }).catch(() => {});
  } catch (e) {}
}

function openAdminPregenMenu(player, callbacks) {
  try {
    if (!player || !player.isValid() || !canManageVip(player)) return;

    const summary = getPregenSummary();
    const form = new ActionFormData();
    form.title("§6[PRE-GENERADOR DE CHUNKS]§r");
    form.body(summary);

    form.button("§a[Iniciar 1,500m] §7(Aqui)", "textures/items/map_empty");
    form.button("§a[Iniciar 2,500m] §7(Aqui)", "textures/items/map_filled");
    form.button("§a[Iniciar 3,500m] §7(Aqui)", "textures/items/map_filled");
    form.button("§e[Pausar]", "textures/items/clock_item");
    form.button("§b[Reanudar]", "textures/items/compass_item");
    form.button("§c[Cancelar y Limpiar]", "textures/blocks/barrier");
    form.button("§7[Volver]", "textures/items/arrow");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        startPregen(1500, player.location.x, player.location.z, player.dimension.id);
      } else if (res.selection === 1) {
        startPregen(2500, player.location.x, player.location.z, player.dimension.id);
      } else if (res.selection === 2) {
        startPregen(3500, player.location.x, player.location.z, player.dimension.id);
      } else if (res.selection === 3) {
        pausePregen();
      } else if (res.selection === 4) {
        resumePregen();
      } else if (res.selection === 5) {
        stopPregen();
      } else {
        openAdminMasterMenu(player, callbacks);
        return;
      }
      openAdminPregenMenu(player, callbacks);
    }).catch(() => {});
  } catch (e) {}
}

function openAdminPrisonMenu(player, callbacks) {
  try {
    if (!player || !player.isValid() || !canManageVip(player)) return;

    const players = world.getAllPlayers().filter((p) => p && p.isValid());
    const form = new ActionFormData();
    form.title("§6[PRISION DE LA ISLA]§r");
    form.body("§fSelecciona un jugador conectado para asignar o retirar condena:");

    form.button("§a[Enviar Piedra de Prision a la Boveda]", "textures/items/emerald");
    form.button("§e[Fijar Origen Cofres Prision (Aqui)]", "textures/items/compass_item");
    for (const p of players) {
      const jailed = Boolean(p.getDynamicProperty("jailed_active"));
      form.button(jailed ? `§c[PRESO] §f${p.name}` : `§f${p.name}`);
    }
    form.button("§7[Volver]", "textures/items/arrow");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        player.sendMessage("§e[BOVEDA] Recolectando piedra y adoquines de la Prision...");
        transferPrisonStoneToVaultAsync(player, callbacks.sendDiscordEvent);
      } else if (res.selection === 1) {
        const r = setPrisonChestsOriginFromPlayer(player);
        if (r.ok) {
          player.sendMessage(`§a[PRISION] Origen de cofres fijado en X:${r.loc.x}, Y:${r.loc.y}, Z:${r.loc.z}.`);
        } else {
          player.sendMessage(`§c[PRISION] ${r.reason}`);
        }
        openAdminPrisonMenu(player, callbacks);
      } else if (res.selection - 2 < players.length) {
        openAdminPrisonPlayerMenu(player, players[res.selection - 2], callbacks);
      } else {
        openAdminMasterMenu(player, callbacks);
      }
    }).catch(() => {});
  } catch (e) {}
}

function openAdminPrisonPlayerMenu(admin, target, callbacks) {
  try {
    if (!admin || !admin.isValid() || !canManageVip(admin)) return;
    if (!target || !target.isValid()) {
      admin.sendMessage("§c[PRISION] Ese jugador ya se desconecto.");
      openAdminPrisonMenu(admin, callbacks);
      return;
    }

    const levelKeys = Object.keys(callbacks.prisonLevels);
    const form = new ActionFormData();
    form.title(`§6[CONDENA: ${target.name}]§r`);
    form.body("§fElige el nivel de condena o libera al jugador:");

    for (const tag of levelKeys) {
      const info = callbacks.prisonLevels[tag];
      form.button(`§c[${tag.replace("preso_", "").toUpperCase()}] §f${info.name}`);
    }
    form.button("§a[Liberar Ahora]");
    form.button("§7[Volver]");

    form.show(admin).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection < levelKeys.length) {
        callbacks.jailPlayer(admin, target, levelKeys[res.selection]);
      } else if (res.selection === levelKeys.length) {
        callbacks.releasePlayer(admin, target);
      }
      openAdminPrisonMenu(admin, callbacks);
    }).catch(() => {});
  } catch (e) {}
}

// ============================================================
// ADMIN STATS / XP / MOBS ADJUSTMENT TOOL
// ============================================================

function applyOpValue(current, opIndex, amount) {
  if (opIndex === 0) return Math.max(0, current - amount); // Restar (-)
  if (opIndex === 1) return Math.max(0, current + amount); // Sumar (+)
  return Math.max(0, amount);                              // Valor Exacto (=)
}

function logAdminAdjustment(admin, target, fieldLabel, beforeVal, afterVal, callbacks) {
  try {
    admin.sendMessage(`§a[AJUSTE ADMIN] §f${target.name} | §e${fieldLabel}: §7${beforeVal} -> §a${afterVal}`);
    try { admin.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
    if (typeof callbacks.sendDiscordEvent === "function") {
      callbacks.sendDiscordEvent(
        "staff",
        "Ajuste Admin de Stats/XP",
        `Admin: **${admin.name}**\nJugador: **${target.name}**\nCampo: **${fieldLabel}**\nCambio: **${beforeVal}** -> **${afterVal}**`,
        15844367
      );
    }
  } catch (e) {}
}

function openAdminStatsPlayerList(admin, callbacks) {
  try {
    if (!admin || !admin.isValid() || !canManageVip(admin)) return;

    const players = world.getAllPlayers().filter((p) => p && p.isValid());
    const form = new ActionFormData();
    form.title("§6[AJUSTAR STATS / XP / MOBS]§r");
    form.body("§fSelecciona el jugador conectado al que deseas ajustar estadisticas, racha o niveles de XP:");

    for (const p of players) {
      const mobs = callbacks.getScore(p, "MobsKilled");
      const xp = p.level ?? 0;
      form.button(`§e${p.name} §7(Mobs: ${mobs} | ${xp}L)`, "textures/items/paper");
    }
    form.button("§7[Volver]", "textures/items/arrow");

    form.show(admin).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection < players.length) {
        openAdminStatsPlayerMenu(admin, players[res.selection], callbacks);
      } else {
        openAdminMasterMenu(admin, callbacks);
      }
    }).catch(() => {});
  } catch (e) {}
}

function openAdminStatsPlayerMenu(admin, target, callbacks) {
  try {
    if (!admin || !admin.isValid() || !canManageVip(admin)) return;
    if (!target || !target.isValid()) {
      admin.sendMessage("§c[ADMIN] Ese jugador ya se desconecto.");
      openAdminStatsPlayerList(admin, callbacks);
      return;
    }

    const mobs = callbacks.getScore(target, "MobsKilled");
    const streak = callbacks.getStreak(target);
    const bloques = callbacks.getScore(target, "BloquesPicados");
    const granja = callbacks.getScore(target, "GranjaTotal");
    const pvp = callbacks.getScore(target, "PvPKills");
    const bosses = callbacks.getScore(target, "BossesKilled");
    const muertes = callbacks.getScore(target, "MuertesTotal");
    const xpLevel = target.level ?? 0;
    const qHunt = Math.floor(target.getDynamicProperty("q_hunt_cnt") ?? 0);
    const qWeekly = Math.floor(target.getDynamicProperty("q_weekly_cnt") ?? 0);

    const form = new ActionFormData();
    form.title(`§6[STATS: ${target.name}]§r`);
    form.body(
      `§fNiveles XP: §b${xpLevel}L\n` +
      `§fMobsKilled: §c${mobs} §7| Racha: §e${streak}\n` +
      `§fBloquesPicados: §e${bloques} §7| GranjaTotal: §a${granja}\n` +
      `§fPvPKills: §4${pvp} §7| Jefes: §5${bosses} §7| Muertes: §8${muertes}\n` +
      `§fCaza Diaria: §f${qHunt} §7| Contrato Semanal: §f${qWeekly}`
    );

    form.button("§c[Ajustar MobsKilled (+ Racha)]", "textures/items/iron_sword");
    form.button("§b[Ajustar Niveles de XP]", "textures/items/experience_bottle");
    form.button("§e[Ajustar BloquesPicados]", "textures/items/iron_pickaxe");
    form.button("§a[Ajustar GranjaTotal]", "textures/items/wheat");
    form.button("§4[Ajustar PvP / Jefes / Muertes]", "textures/items/diamond_sword");
    form.button("§6[Ajustar Racha / Caza / Contrato]", "textures/items/blaze_powder");
    form.button("§7[Volver]", "textures/items/arrow");

    form.show(admin).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        openScoreAdjustModal(admin, target, callbacks, "MobsKilled", "Mobs Asesinados", true);
      } else if (res.selection === 1) {
        openXpAdjustModal(admin, target, callbacks);
      } else if (res.selection === 2) {
        openScoreAdjustModal(admin, target, callbacks, "BloquesPicados", "Bloques Picados", false);
      } else if (res.selection === 3) {
        openScoreAdjustModal(admin, target, callbacks, "GranjaTotal", "Granja y Tala", false);
      } else if (res.selection === 4) {
        openMultiStatAdjustModal(admin, target, callbacks);
      } else if (res.selection === 5) {
        openProgressAdjustModal(admin, target, callbacks);
      } else {
        openAdminStatsPlayerList(admin, callbacks);
      }
    }).catch(() => {});
  } catch (e) {}
}

function openScoreAdjustModal(admin, target, callbacks, objId, label, allowStreakSync) {
  try {
    if (!admin || !admin.isValid() || !target || !target.isValid()) return;
    const current = callbacks.getScore(target, objId);

    const form = new ModalFormData();
    form.title(`§6[${label}: ${target.name}]§r`);
    form.dropdown(`Operacion (Actual: ${current})`, ["Restar (-)", "Sumar (+)", "Valor Exacto (=)"], 0);
    form.textField("Cantidad (numero entero >= 0)", "Ej: 250", "0");
    if (allowStreakSync) {
      form.toggle("Ajustar tambien la Racha de Mobs (Streak)", true);
    }

    form.show(admin).then((res) => {
      if (res.canceled || !res.formValues) {
        openAdminStatsPlayerMenu(admin, target, callbacks);
        return;
      }
      const opIndex = Number(res.formValues[0]) || 0;
      const amount = parseInt(String(res.formValues[1] ?? "").trim(), 10);
      const syncStreak = allowStreakSync ? Boolean(res.formValues[2]) : false;

      if (isNaN(amount) || amount < 0) {
        admin.sendMessage("§c[ADMIN] Ingresa un numero entero valido (>= 0).");
        openAdminStatsPlayerMenu(admin, target, callbacks);
        return;
      }

      const nextVal = applyOpValue(current, opIndex, amount);
      callbacks.setScore(target, objId, nextVal);
      logAdminAdjustment(admin, target, objId, current, nextVal, callbacks);

      if (syncStreak) {
        const curStreak = callbacks.getStreak(target);
        const nextStreak = applyOpValue(curStreak, opIndex, amount);
        callbacks.setStreak(target, nextStreak);
        logAdminAdjustment(admin, target, "Racha Mobs (current_streak)", curStreak, nextStreak, callbacks);
      }

      openAdminStatsPlayerMenu(admin, target, callbacks);
    }).catch(() => {});
  } catch (e) {}
}

function openXpAdjustModal(admin, target, callbacks) {
  try {
    if (!admin || !admin.isValid() || !target || !target.isValid()) return;
    const current = target.level ?? 0;

    const form = new ModalFormData();
    form.title(`§6[NIVELES XP: ${target.name}]§r`);
    form.dropdown(`Operacion (Actual: ${current}L)`, ["Restar (-)", "Sumar (+)", "Valor Exacto (=)"], 0);
    form.textField("Niveles de XP (entero >= 0)", "Ej: 50", "0");

    form.show(admin).then((res) => {
      if (res.canceled || !res.formValues) {
        openAdminStatsPlayerMenu(admin, target, callbacks);
        return;
      }
      const opIndex = Number(res.formValues[0]) || 0;
      const amount = parseInt(String(res.formValues[1] ?? "").trim(), 10);

      if (isNaN(amount) || amount < 0) {
        admin.sendMessage("§c[ADMIN] Ingresa un numero entero valido (>= 0).");
        openAdminStatsPlayerMenu(admin, target, callbacks);
        return;
      }

      const nextLevel = applyOpValue(current, opIndex, amount);
      const delta = nextLevel - current;
      if (delta !== 0) {
        try {
          if (typeof target.addLevels === "function") {
            target.addLevels(delta);
          } else {
            target.runCommandAsync(`xp ${delta}L @s`).catch(() => {});
          }
        } catch (e) {
          target.runCommandAsync(`xp ${delta}L @s`).catch(() => {});
        }
      }
      logAdminAdjustment(admin, target, "Niveles XP", `${current}L`, `${nextLevel}L`, callbacks);
      openAdminStatsPlayerMenu(admin, target, callbacks);
    }).catch(() => {});
  } catch (e) {}
}

function openMultiStatAdjustModal(admin, target, callbacks) {
  try {
    if (!admin || !admin.isValid() || !target || !target.isValid()) return;
    const statList = [
      { objId: "PvPKills", label: "PvPKills" },
      { objId: "BossesKilled", label: "BossesKilled (Jefes)" },
      { objId: "MuertesTotal", label: "MuertesTotal" }
    ];

    const form = new ModalFormData();
    form.title(`§6[COMBAT STATS: ${target.name}]§r`);
    form.dropdown("Estadistica a modificar", statList.map((s) => `${s.label} (Actual: ${callbacks.getScore(target, s.objId)})`), 0);
    form.dropdown("Operacion", ["Restar (-)", "Sumar (+)", "Valor Exacto (=)"], 0);
    form.textField("Cantidad (entero >= 0)", "Ej: 5", "0");

    form.show(admin).then((res) => {
      if (res.canceled || !res.formValues) {
        openAdminStatsPlayerMenu(admin, target, callbacks);
        return;
      }
      const stat = statList[Number(res.formValues[0]) || 0];
      const opIndex = Number(res.formValues[1]) || 0;
      const amount = parseInt(String(res.formValues[2] ?? "").trim(), 10);

      if (isNaN(amount) || amount < 0) {
        admin.sendMessage("§c[ADMIN] Ingresa un numero entero valido (>= 0).");
        openAdminStatsPlayerMenu(admin, target, callbacks);
        return;
      }

      const current = callbacks.getScore(target, stat.objId);
      const nextVal = applyOpValue(current, opIndex, amount);
      callbacks.setScore(target, stat.objId, nextVal);
      logAdminAdjustment(admin, target, stat.objId, current, nextVal, callbacks);
      openAdminStatsPlayerMenu(admin, target, callbacks);
    }).catch(() => {});
  } catch (e) {}
}

function openProgressAdjustModal(admin, target, callbacks) {
  try {
    if (!admin || !admin.isValid() || !target || !target.isValid()) return;
    const fields = [
      { key: "streak", label: `Racha de Mobs (Actual: ${callbacks.getStreak(target)})` },
      { key: "q_hunt_cnt", label: `Caza Diaria (Actual: ${Math.floor(target.getDynamicProperty("q_hunt_cnt") ?? 0)})` },
      { key: "q_weekly_cnt", label: `Contrato Semanal (Actual: ${Math.floor(target.getDynamicProperty("q_weekly_cnt") ?? 0)})` }
    ];

    const form = new ModalFormData();
    form.title(`§6[PROGRESO: ${target.name}]§r`);
    form.dropdown("Campo a modificar", fields.map((f) => f.label), 0);
    form.dropdown("Operacion", ["Restar (-)", "Sumar (+)", "Valor Exacto (=)"], 0);
    form.textField("Cantidad (entero >= 0)", "Ej: 100", "0");

    form.show(admin).then((res) => {
      if (res.canceled || !res.formValues) {
        openAdminStatsPlayerMenu(admin, target, callbacks);
        return;
      }
      const field = fields[Number(res.formValues[0]) || 0];
      const opIndex = Number(res.formValues[1]) || 0;
      const amount = parseInt(String(res.formValues[2] ?? "").trim(), 10);

      if (isNaN(amount) || amount < 0) {
        admin.sendMessage("§c[ADMIN] Ingresa un numero entero valido (>= 0).");
        openAdminStatsPlayerMenu(admin, target, callbacks);
        return;
      }

      if (field.key === "streak") {
        const cur = callbacks.getStreak(target);
        const nextVal = applyOpValue(cur, opIndex, amount);
        callbacks.setStreak(target, nextVal);
        logAdminAdjustment(admin, target, "Racha Mobs (current_streak)", cur, nextVal, callbacks);
      } else {
        const cur = Math.floor(target.getDynamicProperty(field.key) ?? 0);
        const nextVal = applyOpValue(cur, opIndex, amount);
        try { target.setDynamicProperty(field.key, nextVal); } catch (e) {}
        logAdminAdjustment(admin, target, field.key, cur, nextVal, callbacks);
      }

      openAdminStatsPlayerMenu(admin, target, callbacks);
    }).catch(() => {});
  } catch (e) {}
}

// ============================================================
// BOVEDA DEL MINISTRO (Vault Chest Manager)
// ============================================================

function openAdminVaultMenu(admin, callbacks) {
  try {
    if (!admin || !admin.isValid() || !canManageVip(admin)) return;

    const zone = getVaultZone();
    const cornerA = getVaultCornerA();
    const chests = getVaultChests();

    let zoneLine = "§cSin Zona (A -> B)";
    if (zone) {
      const w = zone.x2 - zone.x1 + 1;
      const h = zone.y2 - zone.y1 + 1;
      const d = zone.z2 - zone.z1 + 1;
      zoneLine = `§aX:${zone.x1}..${zone.x2}, Y:${zone.y1}..${zone.y2}, Z:${zone.z1}..${zone.z2} §7(${w}x${h}x${d})`;
    }
    const cornerLine = cornerA
      ? `§eEsquina A pendiente: X:${cornerA.x}, Y:${cornerA.y}, Z:${cornerA.z}\n`
      : "";

    const form = new ActionFormData();
    form.title("§6[BOVEDA DEL MINISTRO]§r");
    form.body(
      `§fZona 3D (A -> B): ${zoneLine}\n` +
      cornerLine +
      `§fCofres manuales: §e${chests.length}/12\n\n` +
      `§7Auto-Filtro: deja §e1 bloque de muestra §7dentro de cada §aCofre (NO barriles) §7en la Zona A -> B.\n` +
      `§7Todo lo que coloques dentro queda §eblindado solo para Admins§7.`
    );

    const actions = [];
    form.button("§b[TP a la Boveda]", "textures/items/ender_pearl");
    actions.push({ type: "tp" });
    form.button("§e[Fijar TP Boveda Aqui]", "textures/items/compass_item");
    actions.push({ type: "set_tp" });
    form.button("§a[Fijar Esquina A (Aqui)]", "textures/items/compass_item");
    actions.push({ type: "corner_a" });
    form.button("§a[Fijar Esquina B (Aqui)]", "textures/items/compass_item");
    actions.push({ type: "corner_b" });
    if (zone) {
      form.button("§c[Borrar Zona de Boveda]", "textures/blocks/barrier");
      actions.push({ type: "clear_zone" });
    }
    form.button("§e[+ Agregar Cofre Manual (Opcional)]", "textures/items/emerald");
    actions.push({ type: "add_manual" });
    for (let i = 0; i < chests.length; i++) {
      const c = chests[i];
      form.button(`§e[Cofre #${i + 1}] §7(${c.x}, ${c.y}, ${c.z}) [Quitar]`, "textures/items/paper");
      actions.push({ type: "del_manual", idx: i });
    }
    form.button("§7[Volver]", "textures/items/arrow");
    actions.push({ type: "back" });

    form.show(admin).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];
      if (!act) return;

      if (act.type === "tp") {
        tpAdminToVault(admin);
      } else if (act.type === "set_tp") {
        saveTpPointHere(admin, VAULT_TP_PROP, "Boveda");
        openAdminVaultMenu(admin, callbacks);
      } else if (act.type === "corner_a") {
        const r = setVaultCornerAFromPlayer(admin);
        if (r.ok) {
          admin.sendMessage(`§a[BOVEDA] Esquina A fijada en X:${r.loc.x}, Y:${r.loc.y}, Z:${r.loc.z}. Ahora ve a la esquina opuesta y pulsa [Fijar Esquina B (Aqui)].`);
          try { admin.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
        } else {
          admin.sendMessage(`§c[BOVEDA] ${r.reason}`);
        }
        openAdminVaultMenu(admin, callbacks);
      } else if (act.type === "corner_b") {
        const r = setVaultCornerBFromPlayer(admin);
        if (r.ok) {
          admin.sendMessage(
            `§a[BOVEDA] Zona 3D guardada (${r.dims})! Cofres/barriles detectados ahora: §e${r.containerCount}§a. Todos los que pongas dentro quedaran protegidos y con Auto-Filtro.`
          );
          try { admin.playSound("random.orb", { volume: 1.0, pitch: 1.3 }); } catch (e) {}
        } else {
          admin.sendMessage(`§c[BOVEDA] ${r.reason}`);
          try { admin.playSound("random.fizz", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
        }
        openAdminVaultMenu(admin, callbacks);
      } else if (act.type === "clear_zone") {
        clearVaultZone();
        admin.sendMessage("§e[BOVEDA] Zona de Boveda (A -> B) borrada.");
        openAdminVaultMenu(admin, callbacks);
      } else if (act.type === "add_manual") {
        const result = addVaultChestFromLook(admin);
        if (result.ok) {
          admin.sendMessage(`§a[BOVEDA] Cofre manual registrado en X:${result.loc.x}, Y:${result.loc.y}, Z:${result.loc.z}.`);
          try { admin.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
        } else {
          admin.sendMessage(`§c[BOVEDA] ${result.reason}`);
          try { admin.playSound("random.fizz", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
        }
        openAdminVaultMenu(admin, callbacks);
      } else if (act.type === "del_manual") {
        removeVaultChestAt(act.idx);
        admin.sendMessage(`§e[BOVEDA] Cofre #${act.idx + 1} quitado de la lista.`);
        openAdminVaultMenu(admin, callbacks);
      } else {
        openAdminMasterMenu(admin, callbacks);
      }
    }).catch(() => {});
  } catch (e) {}
}
