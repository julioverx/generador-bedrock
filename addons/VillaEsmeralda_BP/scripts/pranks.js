import { world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - SISTEMA DE BROMAS LEGALES (MODO PRANK)
// Opt-in toggle, 5 Golden Rules, Approved Catalog, Active Log.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const PRANK_TAG = "modo_prank";
const PRANK_LOG_KEY = "villa_active_pranks";

const PRANK_CATALOG = [
  { id: "hojas", name: "Hojas Waterlogged", desc: "Llenar patio/pasillo con hojas de arbol inundadas. No tocar redstone." },
  { id: "foso", name: "Foso / Vacio Temporal", desc: "Quitar tierra/piedra alrededor guardando los bloques en cofres etiquetados." },
  { id: "deco", name: "Decoracion Tematica", desc: "Cubrir exterior con lana rosa, calabazas, nieve o andamios sin romper la casa." },
  { id: "animales", name: "Invasion de Entidades", desc: "Gallinas, ovejas de colores o barcos (MAXIMO 20 entidades anti-lag)." },
  { id: "laberinto", name: "Oficina / Laberinto", desc: "Pequeno laberinto de tierra o impuesto gracioso sin bloquear caminos ni Spawn." }
];

export function isPrankOptIn(player) {
  try {
    if (!player) return false;
    return player.hasTag(PRANK_TAG) || player.getDynamicProperty("prank_opt_in") === true;
  } catch (e) {
    return false;
  }
}

function getActivePranks() {
  try {
    const raw = world.getDynamicProperty(PRANK_LOG_KEY);
    if (!raw || typeof raw !== "string") return {};
    return JSON.parse(raw);
  } catch (e) {
    return {};
  }
}

function saveActivePranks(map) {
  try {
    world.setDynamicProperty(PRANK_LOG_KEY, JSON.stringify(map));
  } catch (e) {}
}

export function openPranksMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const opted = isPrankOptIn(player);
    const active = getActivePranks();
    const myPending = active[player.name];

    const form = new ActionFormData();
    form.title("§6[BROMAS LEGALES - MODO PRANK]§r");
    form.body(
      `§fTu Modo Prank: ${opted ? "§aACTIVO (Acepto bromas)" : "§7DESACTIVADO (Sin bromas)"}\n` +
      (myPending ? `§eTienes una broma activa de: §f${myPending.by} §7(${myPending.type})\n` : "") +
      `§7Solo se permiten bromas no destructivas a jugadores con Modo Prank ACTIVO.`
    );

    form.button(opted ? "§c[Desactivar Mi Modo Prank]" : "§a[Activar Mi Modo Prank]", "textures/items/egg");
    form.button("§e[Ver Quienes Aceptan Bromas]", "textures/items/name_tag");
    form.button("§b[Las 5 Reglas de Oro]", "textures/items/book_normal");
    form.button("§d[Catalogo de Bromas Aprobadas]", "textures/items/book_writable");
    form.button("§a[Registrar Broma Realizada]", "textures/items/paper");
    if (myPending) {
      form.button("§6[Marcar Broma Limpiada]", "textures/items/emerald");
    }
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");

    const back = () => openPranksMenu(player, ctx, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        if (opted) {
          player.removeTag(PRANK_TAG);
          player.setDynamicProperty("prank_opt_in", false);
          player.sendMessage("§e[PRANKS] Desactivaste el Modo Prank. Nadie puede hacerte bromas.");
        } else {
          player.addTag(PRANK_TAG);
          player.setDynamicProperty("prank_opt_in", true);
          player.sendMessage("§a[PRANKS] Activaste el Modo Prank! Recuerda respetar las 5 Reglas de Oro.");
        }
        back();
      } else if (res.selection === 1) {
        openOptInPlayersList(player, back);
      } else if (res.selection === 2) {
        openPrankRulesMenu(player, back);
      } else if (res.selection === 3) {
        openPrankCatalogMenu(player, back);
      } else if (res.selection === 4) {
        openRegisterPrankMenu(player, ctx, back);
      } else if (myPending && res.selection === 5) {
        const map = getActivePranks();
        delete map[player.name];
        saveActivePranks(map);
        player.sendMessage("§a[PRANKS] Marcaste la broma como limpiada. Ya puedes recibir otra.");
        back();
      } else if (goBack) {
        goBack();
      }
    });
  } catch (e) {}
}

function openOptInPlayersList(player, goBack) {
  const active = getActivePranks();
  const opted = world.getAllPlayers().filter((p) => p && p.isValid() && isPrankOptIn(p));
  const lines = opted.length > 0
    ? opted.map((p) => {
        const pending = active[p.name];
        return `  §a- ${p.name} ${pending ? `§e[Broma activa de ${pending.by}]` : "§7[Disponible]"}`;
      }).join("\n")
    : "  §7Nadie conectado tiene el Modo Prank activo ahora.";

  const form = new ActionFormData()
    .title("§e[JUGADORES CON MODO PRANK]§r")
    .body(`§fConectados que aceptan bromas:\n\n${lines}`)
    .button("§7[Volver]", "textures/items/arrow");
  showFormSafely(player, form).then(() => goBack());
}

function openPrankRulesMenu(player, goBack) {
  const form = new ActionFormData()
    .title("§b[5 REGLAS DE ORO - PRANKS]§r")
    .body(
      `§a1. §f100% reversible y NO destructiva.\n` +
      `§a2. §fCero robo y cero dano a cofres, mascotas, aldeanos o granjas.\n` +
      `§a3. §fCero fuego, lava, TNT, Withers, Creepers o trampas mortales.\n` +
      `§a4. §fFirma obligatoria con cartel visible: §ePRANK OFICIAL DE [TuNombre]\n` +
      `§a5. §fSolo 1 broma activa por victima. Si algo se rompe, lo reparas.\n\n` +
      `§cSin firma, con robo o con dano = GRIEFING sancionable.`
    )
    .button("§7[Volver]", "textures/items/arrow");
  showFormSafely(player, form).then(() => goBack());
}

function openPrankCatalogMenu(player, goBack) {
  const body = PRANK_CATALOG.map((p) => `§e- ${p.name}\n  §7${p.desc}`).join("\n\n");
  const form = new ActionFormData()
    .title("§d[CATALOGO DE BROMAS]§r")
    .body(body)
    .button("§7[Volver]", "textures/items/arrow");
  showFormSafely(player, form).then(() => goBack());
}

function openRegisterPrankMenu(player, ctx, goBack) {
  const active = getActivePranks();
  const targets = world.getAllPlayers().filter((p) => p && p.isValid() && p.id !== player.id && isPrankOptIn(p));
  if (targets.length === 0) {
    player.sendMessage("§e[PRANKS] No hay otros jugadores conectados con Modo Prank activo.");
    goBack();
    return;
  }

  const form = new ModalFormData()
    .title("§a[REGISTRAR BROMA LEGAL]§r")
    .dropdown("Victima (con Modo Prank activo)", targets.map((t) => t.name), 0)
    .dropdown("Tipo de broma", PRANK_CATALOG.map((c) => c.name), 0);

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || !res.formValues) {
      goBack();
      return;
    }
    const target = targets[Number(res.formValues[0]) || 0];
    const prank = PRANK_CATALOG[Number(res.formValues[1]) || 0];
    if (active[target.name]) {
      player.sendMessage(`§c[PRANKS] ${target.name} ya tiene una broma activa pendiente de ${active[target.name].by}. Espera a que la limpie!`);
      goBack();
      return;
    }
    active[target.name] = { by: player.name, type: prank.name, at: Date.now() };
    saveActivePranks(active);
    player.sendMessage(`§a[PRANKS] Broma registrada (${prank.name} a ${target.name}). No olvides dejar el cartel firmado!`);
    if (ctx && typeof ctx.sendDiscordEvent === "function") {
      ctx.sendDiscordEvent(
        "staff",
        "Broma Legal Registrada",
        `Autor: **${player.name}**\nVictima: **${target.name}**\nTipo: **${prank.name}**`,
        10181046
      );
    }
    goBack();
  });
}
