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
  id: "2026.12.29-v1",
  title: "Actualizacion Villa Esmeralda (Multi-Canal, Votaciones, Boxeo y Mas)",
  lines: [
    "Discord Multi-Canal y Changelog automatico (#anuncios, #avisos-servidor, #votaciones, #staff-log).",
    "Votaciones In-Game desde el Reloj conectadas directamente a #votaciones.",
    "Arena de Boxeo Oficial (1v1/2v2, Anunciador por round, marcador lateral y penalizaciones).",
    "La Niebla rebalanceada (latido del Warden, pulso Darkness en Fase 3, sin Creepers del cielo).",
    "Airdrop: Cofre del Cielo (1 cofre aleatorio en el Overworld cada 6 horas reales).",
    "Reto Cooperativo Global (meta comunitaria que activa 48h de Doble XP y bono colaborador).",
    "Pasaporte del Explorador (16 sellos + recompensa final y titulo [Explorador Real]).",
    "Eventos Festivos, Carta de Fin de Ano personalizada de Julio y Sistema de Bromas (Modo Prank).",
    "Ranking Oficial cada 6 horas reales y 100% fuente pixelada Mojang (sin emojis rotos)."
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
