import { world } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { openAALMenu } from "./aal/init.js";
import { openAdminVipMenu, canManageVip } from "./playtime.js";
import {
  startPregen,
  pausePregen,
  resumePregen,
  stopPregen,
  getPregenSummary
} from "./pregen.js";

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

    form.button("§a[Pagos y Limite 30m]", "textures/items/emerald");
    form.button("§c[Auditoria y Seguridad (AAL)]", "textures/items/compass_item");
    form.button("§e[Eventos: Luna Roja / Doble XP]", "textures/items/clock_item");
    form.button("§b[Pre-Generador de Chunks]", "textures/items/map_filled");
    form.button("§4[Prision de la Isla]", "textures/items/iron_pickaxe");
    form.button("§7[Volver al Menu Principal]", "textures/items/barrier");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      const goBack = () => openAdminMasterMenu(player, callbacks);
      if (res.selection === 0) {
        openAdminVipMenu(player, goBack);
      } else if (res.selection === 1) {
        openAALMenu(player, goBack);
      } else if (res.selection === 2) {
        openAdminEventsMenu(player, callbacks);
      } else if (res.selection === 3) {
        openAdminPregenMenu(player, callbacks);
      } else if (res.selection === 4) {
        openAdminPrisonMenu(player, callbacks);
      } else if (res.selection === 5) {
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
      `§fEclipse de Luna Roja: ${eclipseOn ? "§cACTIVO" : "§7Inactivo"}\n` +
      `§fFuria Maxima (Zenit): ${furiaOn ? "§4ACTIVO" : "§7Inactivo"}`
    );

    form.button(doubleOn ? "§c[Apagar] §fDoble XP y Esmeraldas" : "§a[Activar] §fDoble XP y Esmeraldas", "textures/items/emerald");
    form.button(eclipseOn ? "§c[Apagar] §fEclipse de Luna Roja" : "§4[Activar] §fEclipse de Luna Roja", "textures/items/redstone_dust");
    form.button(furiaOn ? "§c[Apagar] §fFuria Maxima (Zenit)" : "§4[Activar] §fFuria Maxima (Zenit)", "textures/items/blaze_powder");
    form.button("§7[Volver]", "textures/items/barrier");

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
    form.button("§c[Cancelar y Limpiar]", "textures/items/barrier");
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

    for (const p of players) {
      const jailed = Boolean(p.getDynamicProperty("jailed_active"));
      form.button(jailed ? `§c[PRESO] §f${p.name}` : `§f${p.name}`);
    }
    form.button("§7[Volver]", "textures/items/barrier");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection < players.length) {
        openAdminPrisonPlayerMenu(player, players[res.selection], callbacks);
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
