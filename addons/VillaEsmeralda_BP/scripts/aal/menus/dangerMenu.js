/**
 * menus/dangerMenu.js - Feature 2: Dangerous Activity Logs & TNT Alert Controls.
 */

import { world } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { loadDangerLogs, clearDangerLogs } from "../storage.js";
import { fmtCoords } from "../utils.js";
import { showMainMenu } from "./mainMenu.js";
import {
  isDangerDiscordEnabled,
  setDangerDiscordEnabled,
  isPlayerTntAuthorized
} from "../dangerTracker.js";

export function showDangerMenu(admin) {
  var logs = loadDangerLogs();
  var discordOn = isDangerDiscordEnabled();

  var form = new ActionFormData()
    .title("§c[ACTIVIDAD PELIGROSA - AAL]");

  var body = "§fAlertas TNT en Discord: " + (discordOn ? "§aACTIVO" : "§7SILENCIADO") + "\n";
  body += "§7(Llevar TNT/Sacos en inventario ya NO manda spam a Discord.)\n\n";
  body += logs.length === 0
    ? "§aNo hay eventos peligrosos registrados."
    : "§e" + logs.length + " §cevento(s) registrados. Selecciona uno para ver detalles:";
  form.body(body);

  form.button("§e[Volver]", "textures/items/arrow");
  form.button(
    discordOn ? "§a[Alertas Discord TNT: ON -> Silenciar]" : "§7[Alertas Discord TNT: OFF -> Activar]",
    "textures/items/redstone_dust"
  );
  form.button("§b[Autorizar TNT a Jugador]", "textures/items/name_tag");

  var logOffset = 3;
  if (logs.length > 0) {
    form.button("§c[Borrar Todos los Logs]", "textures/blocks/barrier");
    logOffset = 4;
    for (var i = 0; i < logs.length; i++) {
      var l = logs[i];
      form.button("§c[!] §e" + l.player + " §7- §c" + l.activity);
    }
  }

  form.show(admin).then(function(res) {
    if (res.canceled || res.selection === undefined) return;
    if (res.selection === 0) {
      showMainMenu(admin);
      return;
    }
    if (res.selection === 1) {
      var nextState = !discordOn;
      setDangerDiscordEnabled(nextState);
      admin.sendMessage("§6[AAL] §fAlertas TNT en Discord: " + (nextState ? "§aACTIVADAS" : "§7SILENCIADAS"));
      showDangerMenu(admin);
      return;
    }
    if (res.selection === 2) {
      showTntAuthMenu(admin);
      return;
    }
    if (logs.length > 0 && res.selection === 3) {
      clearDangerLogs();
      admin.sendMessage("§6[AAL] §aLogs de actividad peligrosa borrados.");
      showDangerMenu(admin);
      return;
    }
    var log = logs[res.selection - logOffset];
    if (!log) return;
    showDangerDetail(admin, log);
  }).catch(function() {});
}

function showTntAuthMenu(admin) {
  var players = world.getAllPlayers().filter(function(p) { return p && p.isValid(); });
  var form = new ActionFormData()
    .title("§b[AUTORIZAR TNT A JUGADORES]")
    .body("§fToca un jugador para activar o quitar su permiso de TNT.\n§7Los jugadores autorizados no generan alertas de peligro (ni siquiera al colocar TNT).");

  for (var i = 0; i < players.length; i++) {
    var p = players[i];
    var auth = isPlayerTntAuthorized(p);
    form.button(auth ? "§a[AUTORIZADO] §f" + p.name : "§7[Normal] §f" + p.name);
  }
  form.button("§e[Volver]", "textures/items/arrow");

  form.show(admin).then(function(res) {
    if (res.canceled || res.selection === undefined) return;
    if (res.selection >= players.length) {
      showDangerMenu(admin);
      return;
    }
    var target = players[res.selection];
    if (!target || !target.isValid()) {
      showTntAuthMenu(admin);
      return;
    }
    if (isPlayerTntAuthorized(target)) {
      target.removeTag("tnt_autorizado");
      target.removeTag("aal_ignorar_peligro");
      admin.sendMessage("§e[AAL] Permiso TNT quitado a §f" + target.name + "§e.");
    } else {
      target.addTag("tnt_autorizado");
      admin.sendMessage("§a[AAL] §f" + target.name + " §aahora esta autorizado para usar TNT sin alertas.");
    }
    showTntAuthMenu(admin);
  }).catch(function() {});
}

function showDangerDetail(admin, log) {
  var body = "";
  body += "§c[!] Actividad Peligrosa\n\n";
  body += "§6Jugador: §e"  + log.player   + "\n";
  body += "§6Evento: §c"   + log.activity + "\n";
  body += "§6Riesgo: "     + log.threat   + "\n";
  body += "§6Coords: "     + fmtCoords(log.coords) + "\n";
  body += "§6Fecha: §e"    + log.date     + "\n";
  body += "§6Hora: §e"     + log.time     + "\n";

  new ActionFormData()
    .title("§c[DETALLE DE PELIGRO]")
    .body(body)
    .button("§e[Volver]", "textures/items/arrow")
    .show(admin)
    .then(function() { showDangerMenu(admin); })
    .catch(function() {});
}
