import { world } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - MUSEO DE PRIMEROS LOGROS
// Permanent hall of "Server First" records stored in world DP.
// Announces once in chat + Discord #anuncios when claimed.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const MUSEUM_KEY = "villa_museum_firsts";
let museumCtx = null;

export const MUSEUM_MILESTONES = [
  { id: "first_dragon", label: "Primer Matadrakos (Ender Dragon)", icon: "textures/items/dragon_breath" },
  { id: "first_wither", label: "Primer Dios Wither", icon: "textures/items/nether_star" },
  { id: "first_guardian", label: "Primer Rey Poseidon (Elder Guardian)", icon: "textures/items/trident" },
  { id: "first_boss_1", label: "Primer Verdugo: Caballero Carmesi", icon: "textures/items/iron_sword" },
  { id: "first_boss_2", label: "Primer Verdugo: Guardian del Abismo", icon: "textures/items/amethyst_shard" },
  { id: "first_boss_3", label: "Primer Verdugo: Emperador Esmeralda", icon: "textures/items/emerald" },
  { id: "first_boxing", label: "Primer Campeon de Boxeo Oficial", icon: "textures/items/leather_helmet" },
  { id: "first_passport", label: "Primer Explorador Real (16/16)", icon: "textures/items/map_filled" },
  { id: "first_contract", label: "Primer Contratista Real (Mitico)", icon: "textures/items/gold_ingot" },
  { id: "first_10k_mine", label: "Primer Minero de 10,000 Bloques", icon: "textures/items/diamond_pickaxe" }
];

function loadRecords() {
  try {
    const raw = world.getDynamicProperty(MUSEUM_KEY);
    if (!raw || typeof raw !== "string") return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveRecords(records) {
  try {
    world.setDynamicProperty(MUSEUM_KEY, JSON.stringify(records));
  } catch (e) {}
}

export function initMuseum(ctx) {
  museumCtx = ctx;
}

export function recordServerFirst(milestoneId, playerName) {
  try {
    if (!milestoneId || !playerName) return false;
    const def = MUSEUM_MILESTONES.find((m) => m.id === milestoneId);
    if (!def) return false;
    const records = loadRecords();
    if (records[milestoneId]) return false;

    const day = Math.max(0, world.getDay());
    records[milestoneId] = { name: String(playerName), day };
    saveRecords(records);

    world.sendMessage(
      `\n§6§l===========================================§r\n` +
      `§e§l[MUSEO DE PRIMEROS LOGROS]§r\n` +
      `§a${playerName} §fhizo historia en Villa Esmeralda!\n` +
      `§7Record: §b${def.label} §8(Dia ${day})\n` +
      `§6===========================================§r\n`
    );

    if (museumCtx && typeof museumCtx.sendDiscordEvent === "function") {
      museumCtx.sendDiscordEvent(
        "anuncios",
        "Nuevo Record Historico en el Museo!",
        `**${playerName}** logro por primera vez en el servidor:\n**${def.label}** (Dia in-game ${day}).`,
        15844367
      );
    }
    return true;
  } catch (e) {
    return false;
  }
}

export function openMuseumMenu(player, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const records = loadRecords();
    const lines = [];
    let claimed = 0;

    for (const m of MUSEUM_MILESTONES) {
      const rec = records[m.id];
      if (rec) {
        claimed++;
        lines.push(`§a[x] §e${m.label}\n    §f${rec.name} §8(Dia ${rec.day})`);
      } else {
        lines.push(`§7[ ] §f${m.label}\n    §8Sin reclamar todavia`);
      }
    }

    const form = new ActionFormData();
    form.title("§6[MUSEO DE PRIMEROS LOGROS]§r");
    form.body(
      `§fRecords historicos reclamados: §a${claimed}/${MUSEUM_MILESTONES.length}\n\n` +
      lines.join("\n\n")
    );
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");

    showFormSafely(player, form).then(() => {
      if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}
