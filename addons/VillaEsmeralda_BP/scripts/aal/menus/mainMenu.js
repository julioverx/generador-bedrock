/**
 * menus/mainMenu.js — Root menu for Advance Admin Log.
 */

import { ActionFormData } from "@minecraft/server-ui";
import { showPlayersMenu }     from "./playersMenu.js";
import { showDangerMenu }      from "./dangerMenu.js";
import { showBannedItemsMenu } from "./bannedItemsMenu.js";
import { showXrayMenu }        from "./xrayMenu.js";
import { showContainerMenu }   from "./containerMenu.js";
import { showAdminModeMenu }   from "./adminModeMenu.js";
import { showAccessMenu }      from "./accessMenu.js";
import { showBlockLogsMenu }   from "./blockLogsMenu.js";

export function showMainMenu(player, onBack = null) {
  var form = new ActionFormData()
    .title("§c§lAdvance Admin Log")
    .body("§eBienvenido, §b" + player.name + "§e.\n§6Selecciona un modulo de seguridad.")
    .button("§6[1] §ePlayer List")
    .button("§c[2] §eDangerous Activity Logs")
    .button("§4[3] §eBanned Items")
    .button("§b[4] §eX-Ray Risk Detection")
    .button("§d[5] §eContainer Logs")
    .button("§3[6] §eAdmin Mode")
    .button("§a[7] §eAccess Management")
    .button("§e[8] §eProtected Block Break Logs");

  if (typeof onBack === "function") {
    form.button("§7[Volver al Panel Admin]");
  }

  form.show(player)
    .then(function(res) {
      if (res.canceled) return;
      switch (res.selection) {
        case 0: showPlayersMenu(player);     break;
        case 1: showDangerMenu(player);      break;
        case 2: showBannedItemsMenu(player); break;
        case 3: showXrayMenu(player);        break;
        case 4: showContainerMenu(player);   break;
        case 5: showAdminModeMenu(player);   break;
        case 6: showAccessMenu(player);      break;
        case 7: showBlockLogsMenu(player);   break;
        case 8: if (typeof onBack === "function") onBack(player); break;
      }
    })
    .catch(function() {});
}
