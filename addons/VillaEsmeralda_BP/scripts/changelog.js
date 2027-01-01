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
  id: "2027.01.01-v2",
  title: "Actualizacion Villa Esmeralda (Reloj Organizado + Faro Central + Optimizacion Movil!)",
  lines: [
    "El menu del Reloj paso de 23 botones a 5 categorias limpias (Mi Cuenta, Parcelas y Comercio, Eventos y Combate, Musica/Discoteca, Comunidad y Leyes) + alertas arriba solo cuando algo esta activo.",
    "Faro laser de NOMADIX mejorado: 1 rayo central de colores cuando la fiesta esta activa (modo normal) y 5 rayos (4 esquinas + 1 central) en HORA LOCA.",
    "Rendimiento optimizado para telefonos: ciclo visual de NOMADIX ajustado de 0.5s a 0.8s (16 ticks) con haces mas ligeros."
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
