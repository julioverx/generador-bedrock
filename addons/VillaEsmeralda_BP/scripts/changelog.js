import { world, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - CHANGELOG AUTOMATICO & NOVEDADES IN-GAME
// Auto-publishes once to #anuncios on server boot when release id changes.
// Also supports manual publish via Admin Panel or scriptevent villa:changelog.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const CHANGELOG_LAST_ID_KEY = "villa_last_changelog_id";

export const CURRENT_RELEASE = {
  id: "2026.12.31-v6",
  title: "Actualizacion Villa Esmeralda (NOMADIX: Laseres, Cohetes de Techo, Pista LED y Propina!)",
  lines: [
    "Laseres de colores en movimiento dentro de NOMADIX + Faro laser en el techo (visible desde lejos mientras suena musica).",
    "Cohetes BOOM! desde el techo del club con selector [Techo / Adentro / Ambos] y esferas gigantes de colores (sin dano a jugadores ni bloques).",
    "Nueva Pista LED que cambia de color (hasta 10x10 o auto 6x6 en piso 1) con respaldo y restauracion automatica de los bloques originales.",
    "Propina al DJ por 1 stack (64 Esmeraldas) con dedicatoria, laseres arcoiris y 3 cohetes desde el techo.",
    "Nuevo reparto universal (precios desde 2 Em): jugador normal ~2/3 Gerente / resto Boveda (2->1/1, 3->2/1); Gerente o Admin siempre 50/50."
  ]
};

function formatDiscordBody() {
  return (
    `**Version:** \`${CURRENT_RELEASE.id}\`\n\n` +
    CURRENT_RELEASE.lines.map((l) => `- ${l}`).join("\n") +
    `\n\n*Tambien puedes ver este recuento dentro del juego en **Reloj > Novedades del Servidor**.*`
  );
}

export function publishChangelogNow(admin = null, ctx = null) {
  try {
    world.setDynamicProperty(CHANGELOG_LAST_ID_KEY, CURRENT_RELEASE.id);
    if (ctx && typeof ctx.sendDiscordEvent === "function") {
      ctx.sendDiscordEvent("anuncios", CURRENT_RELEASE.title, formatDiscordBody(), 15844367);
    }
    const msg = "§a[CHANGELOG] Recuento de actualizacion enviado a Discord (#anuncios).";
    if (admin && typeof admin.sendMessage === "function" && admin.isValid()) {
      admin.sendMessage(msg);
    } else {
      console.warn(`[CHANGELOG] Publicado ${CURRENT_RELEASE.id} en #anuncios.`);
    }
    return true;
  } catch (e) {
    return false;
  }
}

export function initChangelog(ctx) {
  // Wait 20s after boot so webhooks and world systems are fully ready
  system.runTimeout(() => {
    try {
      const lastId = String(world.getDynamicProperty(CHANGELOG_LAST_ID_KEY) || "");
      if (lastId === CURRENT_RELEASE.id) return;
      world.setDynamicProperty(CHANGELOG_LAST_ID_KEY, CURRENT_RELEASE.id);
      if (ctx && typeof ctx.sendDiscordEvent === "function") {
        ctx.sendDiscordEvent("anuncios", CURRENT_RELEASE.title, formatDiscordBody(), 15844367);
        console.warn(`[CHANGELOG] Auto-publicado ${CURRENT_RELEASE.id} en #anuncios.`);
      }
    } catch (e) {}
  }, 400);
}

export function openChangelogMenu(player, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const body =
      `§6${CURRENT_RELEASE.title}\n` +
      `§7Version: §e${CURRENT_RELEASE.id}\n\n` +
      CURRENT_RELEASE.lines.map((l) => `§a- §f${l}`).join("\n");

    const form = new ActionFormData();
    form.title("§b[NOVEDADES DEL SERVIDOR]§r");
    form.body(body);
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
    showFormSafely(player, form).then(() => {
      if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}
