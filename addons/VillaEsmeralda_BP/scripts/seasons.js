import { world, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - CLIMA Y ESTACIONES AMBIENTALES
// Gentle seasonal rotation (auto by real month or Admin override).
// +25% Emerald/XP bonus on matching Daily Quest category + soft
// ambient particles (no ice/snow griefing, zero difficulty spike).
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const SEASON_OVERRIDE_KEY = "villa_season_override";

export const SEASONS = {
  spring: {
    id: "spring",
    name: "Primavera (Cosecha)",
    color: "§a",
    category: "farm",
    bonusText: "+25% recompensa en Misiones Diarias de GRANJA y Tala.",
    ambientText: "Brisa suave con esporas florales en el Overworld."
  },
  summer: {
    id: "summer",
    name: "Verano (Aventura)",
    color: "§e",
    category: "explore",
    bonusText: "+25% recompensa en Misiones Diarias de RUTA (Exploracion).",
    ambientText: "Gracia de Delfin ligera al nadar en el agua."
  },
  autumn: {
    id: "autumn",
    name: "Otono (Mineria)",
    color: "§6",
    category: "mine",
    bonusText: "+25% recompensa en Misiones Diarias de MINA.",
    ambientText: "Polvo dorado ambiental sutil al aire libre."
  },
  winter: {
    id: "winter",
    name: "Invierno (Caza)",
    color: "§b",
    category: "hunt",
    bonusText: "+25% recompensa en Misiones Diarias de CAZA.",
    ambientText: "Copos suaves decorativos (no congela agua ni genera nieve)."
  }
};

function getAutoSeasonId() {
  const m = new Date().getMonth(); // 0=Jan .. 11=Dec
  if (m >= 2 && m <= 4) return "spring";
  if (m >= 5 && m <= 7) return "summer";
  if (m >= 8 && m <= 10) return "autumn";
  return "winter";
}

export function getSeasonOverride() {
  try {
    const raw = String(world.getDynamicProperty(SEASON_OVERRIDE_KEY) || "auto");
    if (raw === "spring" || raw === "summer" || raw === "autumn" || raw === "winter") return raw;
  } catch (e) {}
  return "auto";
}

export function getActiveSeason() {
  const ov = getSeasonOverride();
  const id = ov === "auto" ? getAutoSeasonId() : ov;
  return SEASONS[id] || SEASONS.spring;
}

export function getSeasonQuestBonus(category) {
  if (!category) return 1.0;
  const s = getActiveSeason();
  return s.category === category ? 1.25 : 1.0;
}

export function initSeasons() {
  // Very light ambient loop every 2 seconds (40 ticks)
  system.runInterval(() => {
    try {
      const s = getActiveSeason();
      for (const p of world.getAllPlayers()) {
        if (!p || !p.isValid() || p.dimension.id !== "minecraft:overworld") continue;
        const loc = p.location;
        if (s.id === "summer") {
          try {
            if (p.isInWater) {
              p.addEffect("dolphins_grace", 50, { amplifier: 0, showParticles: false });
            }
          } catch (e) {}
        } else if (s.id === "spring") {
          if (Math.random() < 0.45) {
            try {
              p.dimension.spawnParticle("minecraft:spore_blossom_ambient_particle", {
                x: loc.x + (Math.random() - 0.5) * 10,
                y: loc.y + 2 + Math.random() * 2,
                z: loc.z + (Math.random() - 0.5) * 10
              });
            } catch (e) {}
          }
        } else if (s.id === "autumn") {
          if (Math.random() < 0.35) {
            try {
              p.dimension.spawnParticle("minecraft:falling_dust_top_snow_particle", {
                x: loc.x + (Math.random() - 0.5) * 10,
                y: loc.y + 3 + Math.random() * 2,
                z: loc.z + (Math.random() - 0.5) * 10
              });
            } catch (e) {}
          }
        } else if (s.id === "winter") {
          if (Math.random() < 0.55) {
            try {
              p.dimension.spawnParticle("minecraft:white_smoke_particle", {
                x: loc.x + (Math.random() - 0.5) * 12,
                y: loc.y + 3.5 + Math.random() * 2,
                z: loc.z + (Math.random() - 0.5) * 12
              });
            } catch (e) {}
          }
        }
      }
    } catch (e) {}
  }, 40);
}

export function openSeasonInfoMenu(player, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const s = getActiveSeason();
    const ov = getSeasonOverride();
    const form = new ActionFormData();
    form.title("§b[ESTACION ACTUAL]§r");
    form.body(
      `${s.color}§l${s.name}§r §7(${ov === "auto" ? "Automatica" : "Fijada por Admin"})\n\n` +
      `§a[Bono Activo]\n§f${s.bonusText}\n\n` +
      `§b[Ambiente]\n§f${s.ambientText}\n\n` +
      `§8Las estaciones son suaves: no modifican bloques ni suben dificultad.`
    );
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
    showFormSafely(player, form).then(() => {
      if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

export function openAdminSeasonsMenu(admin, goBack) {
  try {
    if (!admin || !admin.isValid()) return;
    const s = getActiveSeason();
    const ov = getSeasonOverride();
    const form = new ActionFormData();
    form.title("§b[ESTACIONES DEL ANO]§r");
    form.body(
      `§fEstacion activa: ${s.color}${s.name}\n` +
      `§fModo: §e${ov === "auto" ? "Automatico (por mes real)" : "Manual (" + ov + ")"}`
    );
    form.button("§f[Automatico (Mes real)]", "textures/items/clock_item");
    form.button("§a[Primavera - Granja +25%]", "textures/items/wheat");
    form.button("§e[Verano - Ruta +25%]", "textures/items/compass_item");
    form.button("§6[Otono - Mina +25%]", "textures/items/iron_pickaxe");
    form.button("§b[Invierno - Caza +25%]", "textures/items/iron_sword");
    form.button("§7[Volver]", "textures/items/arrow");

    const map = ["auto", "spring", "summer", "autumn", "winter"];
    const back = () => openAdminSeasonsMenu(admin, goBack);
    showFormSafely(admin, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection < map.length) {
        const chosen = map[res.selection];
        world.setDynamicProperty(SEASON_OVERRIDE_KEY, chosen);
        const cur = getActiveSeason();
        admin.sendMessage(`§a[ESTACIONES] Configurado en §e${chosen}§a -> Activa: ${cur.color}${cur.name}`);
        back();
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}
