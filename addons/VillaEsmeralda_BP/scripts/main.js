import { world, system, ItemStack, EnchantmentType, BlockPermutation } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { initAAL } from "./aal/init.js";
import { sendDiscordEvent } from "./discordBridge.js";
import {
  initPregen,
  startPregen,
  pausePregen,
  resumePregen,
  stopPregen,
  reportPregenStatus
} from "./pregen.js";
import {
  PLAYTIME_OWNER_NAMES,
  initPlaytime,
  canManageVip,
  getPlaytimeStatusBadge
} from "./playtime.js";
import { openAdminMasterMenu } from "./adminHub.js";
import {
  openEscribanoMenu,
  openMinistroMenu,
  openMissionsAndContractHub,
  openDailyQuestsMenu,
  openWeeklyContractMenu,
  openProfileMenu,
  openRulesMenu,
  openHallOfFameMenu,
  toggleAfkEscribano,
  checkAndAnnounceUrgentRequest,
  buildWeeklySummaryDescription,
  isVaultChestAt,
  isInVaultZone,
  transferPrisonStoneToVaultAsync,
  depositToVaultAsync
} from "./escribanoUi.js";
import { initBoxing, isBoxingActive, isBoxingBettingOpen, openBoxingBetMenu } from "./boxing.js";
import { initFestivos, openFestivosPlayerMenu } from "./festivos.js";
import { openPranksMenu } from "./pranks.js";
import { initAirdrop, spawnAirdropNow, getAirdropState, openAirdropStatusMenu } from "./airdrop.js";
import { initCoopGoal, recordCoopProgress, openCoopGoalMenu } from "./coopGoal.js";
import { initPassport, openPassportMenu, removePlayerStamp } from "./passport.js";
import { initChangelog, publishChangelogNow, openChangelogMenu } from "./changelog.js";
import { isPollOpen, openVotingPlayerMenu } from "./voting.js";
import { initDuels, hasPendingInvite, handlePvpKillCheck, openDuelMenu, isPlayerInActiveDuel } from "./duels.js";
import { initMusic, openMusicMenu, handleJukeboxClockInteract, isClockSuppressed } from "./music.js";
import { initBosses, handleBossAltarInteract, isBossActive, openBossesInfoMenu } from "./bosses.js";
import { initMuseum, recordServerFirst, openMuseumMenu } from "./museum.js";
import { initSeasons, getActiveSeason, getSeasonQuestBonus, openSeasonInfoMenu } from "./seasons.js";
import { initAuctions, openAuctionMenu } from "./auctions.js";
import { initCommunityAuctions, openCommunityAuctionsMenu, hasActiveCommunityAuction } from "./communityAuctions.js";
import { initTribunal, openTribunalPlayerMenu, openTribunalBailMenu } from "./tribunal.js";
import {
  initDiscoteca,
  isDiscoManager,
  openDiscotecaMenu,
  setDiscoLoc,
  openDiscoPorteroEntradaMenu,
  openDiscoPorteroSalidaMenu,
  openDiscoDjNpcMenu,
  openDiscoBarNpcMenu,
  rehabilitateBorrachoPlayer
} from "./discoteca.js";
import {
  initShops,
  isChestShopAt,
  getStoreZoneAt,
  getOverlappingStoreZone2D,
  handleChestShopInteract,
  openShopsHubMenu
} from "./shops.js";
import { initServices, openServicesMenu } from "./services.js";

// Initialize unified modules once
initAAL();
initPregen();
initPlaytime();
initMuseum({ sendDiscordEvent });
initSeasons();
initAuctions({ depositToVaultAsync, sendDiscordEvent });
initCommunityAuctions({ depositToVaultAsync, sendDiscordEvent });
initTribunal({ depositToVaultAsync, releasePlayer: releasePlayerFromHub, sendDiscordEvent });
initDiscoteca({ depositToVaultAsync, sendDiscordEvent, isBoxingActive, isPlayerInActiveDuel });
initShops({ sendDiscordEvent, isClaimAdmin });
initServices({ sendDiscordEvent });
initBoxing({
  giveEnchantedBookItem,
  sendDiscordEvent,
  recordServerFirst
});
initFestivos({
  getScore,
  sendDiscordEvent
});
initAirdrop({
  getClaimAt,
  sendDiscordEvent
});
initCoopGoal({
  setDoubleEvent,
  sendDiscordEvent
});
initPassport({
  isPlayerIgnored,
  getClaimAt,
  sendDiscordEvent,
  recordServerFirst
});
initChangelog({
  sendDiscordEvent
});
initDuels({
  sendDiscordEvent,
  isBoxingActive,
  isBossActive
});
initMusic();
initBosses({
  givePreEnchantedItem,
  giveEnchantedBookItem,
  incrementScore,
  checkMilestones,
  sendDiscordEvent,
  isBoxingActive,
  recordServerFirst
});

// Clean up any leftover temporary tickingareas from an interrupted restart
system.runTimeout(() => {
  try {
    world.getDimension("overworld").runCommandAsync("tickingarea remove villa_vault_tmp").catch(() => {});
    world.getDimension("overworld").runCommandAsync("tickingarea remove villa_airdrop_tmp").catch(() => {});
    world.getDimension("overworld").runCommandAsync("tickingarea remove villa_prison_tmp").catch(() => {});
  } catch (e) {}
}, 60);

// Dynamic Smart Sleep: 1 solo in Overworld -> 1 sleeps; 2+ in Overworld -> ALWAYS exact 2 sleep
let lastSmartSleepPct = -1;

function syncSmartSleepRule() {
  try {
    let owCount = 0;
    for (const p of world.getAllPlayers()) {
      if (!p || !p.isValid()) continue;
      if (p.dimension.id !== "minecraft:overworld") continue;
      try {
        if (typeof p.getGameMode === "function" && String(p.getGameMode()).toLowerCase() === "spectator") continue;
      } catch (e) {}
      owCount++;
    }
    const targetPct = owCount <= 1 ? 100 : Math.max(1, Math.floor(200 / owCount));
    if (targetPct === lastSmartSleepPct) return;
    lastSmartSleepPct = targetPct;
    try {
      world.gameRules.playersSleepingPercentage = targetPct;
    } catch (e) {
      world.getDimension("overworld").runCommandAsync(`gamerule playerssleepingpercentage ${targetPct}`).catch(() => {});
    }
  } catch (e) {}
}

system.runTimeout(syncSmartSleepRule, 60);
system.runInterval(syncSmartSleepRule, 100);
world.afterEvents.playerSpawn.subscribe(() => { system.runTimeout(syncSmartSleepRule, 10); });
world.afterEvents.playerLeave.subscribe(() => { system.runTimeout(syncSmartSleepRule, 10); });
try {
  world.afterEvents.playerDimensionChange.subscribe(() => { system.runTimeout(syncSmartSleepRule, 10); });
} catch (e) {}

const redMoonFogPlayers = new Set();
let nieblaMusicActive = false;
let nieblaStormActive = false;
let nieblaAmbientTimerSec = 0;
let nieblaPhase2AlertedDay = -1;
let nieblaStage3AlertedDay = -1;
let nieblaStage3WaveCount = 0;
const NIEBLA_AMBIENT_SOUNDS = [
  "ambient.cave",
  "ambient.crimson_forest.mood",
  "ambient.soulsand_valley.mood",
  "ambient.nether_wastes.mood"
];

function startNieblaMusic() {
  if (nieblaMusicActive) return;
  nieblaMusicActive = true;
  try {
    world.getDimension("overworld").runCommandAsync("music play music.game.nether 0.85 2 loop").catch(() => {});
  } catch (e) {}
}

function stopNieblaMusic() {
  if (!nieblaMusicActive) return;
  nieblaMusicActive = false;
  nieblaAmbientTimerSec = 0;
  try {
    world.getDimension("overworld").runCommandAsync("music stop 2").catch(() => {});
  } catch (e) {}
}

function startNieblaStorm() {
  if (nieblaStormActive) return;
  nieblaStormActive = true;
  try {
    world.getDimension("overworld").runCommandAsync("weather thunder 1200").catch(() => {});
  } catch (e) {}
}

function stopNieblaStorm() {
  if (!nieblaStormActive) return;
  nieblaStormActive = false;
  try {
    world.getDimension("overworld").runCommandAsync("weather clear").catch(() => {});
  } catch (e) {}
}

world.afterEvents.playerLeave.subscribe((event) => {
  try { redMoonFogPlayers.delete(event.playerId); } catch (e) {}
});

function clearRedMoonFog(player) {
  try {
    if (!player) return;
    redMoonFogPlayers.delete(player.id);
    if (player.isValid()) {
      player.runCommandAsync('fog @s remove "villa_red_moon"').catch(() => {});
    }
  } catch (e) {}
}

function applyRedMoonFog(player) {
  try {
    if (!player || !player.isValid()) return;
    redMoonFogPlayers.add(player.id);
    startNieblaMusic();
    player.runCommandAsync('fog @s remove "villa_red_moon"').catch(() => {}).then(() => {
      try {
        if (!player.isValid() || !isRedMoonEclipseActive()) {
          redMoonFogPlayers.delete(player.id);
          return;
        }
        player.runCommandAsync('fog @s push "villa:red_moon_fog" "villa_red_moon"').catch(() => {
          try {
            if (!player.isValid()) return;
            player.runCommandAsync('fog @s push "minecraft:fog_crimson_forest" "villa_red_moon"').catch((fallbackErr) => {
              redMoonFogPlayers.delete(player.id);
              console.warn(`[Villa Esmeralda] No se pudo aplicar La Niebla a ${player.name}: ${fallbackErr}`);
            });
          } catch (e2) {
            redMoonFogPlayers.delete(player.id);
          }
        });
        player.runCommandAsync("camera @s fade time 0.3 0.25 1.1 color 175 10 10").catch(() => {});
        player.playSound("ambient.cave", { volume: 0.9, pitch: 0.85 });
      } catch (e) {
        redMoonFogPlayers.delete(player.id);
      }
    });
  } catch (e) {
    try { redMoonFogPlayers.delete(player.id); } catch (_) {}
  }
}

// ============================================================
// VILLA ESMERALDA - ESCRIBANO REAL (Behavior Pack v3.0)
// Kill Streaks, Milestones, Dynamic Nametags, Rankings, K/D
// ============================================================

const DISCORD_RULES_LINK = "https://discord.gg/aYm58cDb8";
const playersInOffice = new Set();
let sidebarTimer = null;

// Strictly Hostile Mobs Filter (Excludes passive farm animals)
const HOSTILE_MOBS = new Set([
  "minecraft:zombie", "minecraft:zombie_villager", "minecraft:husk", "minecraft:drowned", "minecraft:zombified_piglin",
  "minecraft:skeleton", "minecraft:stray", "minecraft:wither_skeleton",
  "minecraft:creeper", "minecraft:spider", "minecraft:cave_spider",
  "minecraft:phantom", "minecraft:enderman", "minecraft:witch",
  "minecraft:slime", "minecraft:magma_cube", "minecraft:blaze", "minecraft:ghast",
  "minecraft:silverfish", "minecraft:endermite", "minecraft:guardian", "minecraft:elder_guardian",
  "minecraft:piglin", "minecraft:piglin_brute", "minecraft:hoglin", "minecraft:zoglin",
  "minecraft:pillager", "minecraft:vindicator", "minecraft:evoker", "minecraft:ravager", "minecraft:vex",
  "minecraft:shulker", "minecraft:warden", "minecraft:wither", "minecraft:ender_dragon", "minecraft:breeze"
]);

function isHostileMob(entity) {
  if (!entity || !entity.typeId) return false;
  return HOSTILE_MOBS.has(entity.typeId);
}

// Kill Streak tracking (resets on death)
const killStreaks = new Map();

const VILLA_TIPS = [
  "Respeta siempre las construcciones ajenas y las zonas comunes.",
  "Comercia de forma justa en el Spawn y evita las estafas.",
  "Visita la Oficina del Escribano Real para ver tus titulos.",
  "El respeto entre ciudadanos es la ley suprema de Villa Esmeralda.",
  "Demuestra tu valor derrotando a los Jefes Supremos del reino."
];

// Milestone thresholds
const MILESTONES = {
  MobsKilled: [
    { at: 50, label: "[LOGRO]", msg: "ha asesinado 50 mobs hostiles", color: "§e" },
    { at: 100, label: "[LOGRO RARO]", msg: "alcanzo los 100 mobs eliminados", color: "§6" },
    { at: 250, label: "[LOGRO EPICO]", msg: "ha destruido 250 criaturas hostiles", color: "§5" },
    { at: 500, label: "[LOGRO LEGENDARIO]", msg: "supero las 500 bajas de mobs", color: "§d" },
    { at: 1000, label: "[LOGRO MITICO]", msg: "alcanzo las 1000 bajas de mobs", color: "§4" }
  ],
  BloquesPicados: [
    { at: 100, label: "[LOGRO]", msg: "ha picado 100 bloques", color: "§e" },
    { at: 500, label: "[LOGRO RARO]", msg: "alcanzo los 500 bloques picados", color: "§6" },
    { at: 1000, label: "[LOGRO EPICO]", msg: "supero los 1000 bloques picados", color: "§5" },
    { at: 5000, label: "[LOGRO LEGENDARIO]", msg: "alcanzo los 5000 bloques picados", color: "§d" }
  ],
  PvPKills: [
    { at: 1, label: "[PRIMERA SANGRE]", msg: "cobro su primera victima en PvP", color: "§4" },
    { at: 10, label: "[LOGRO RARO]", msg: "alcanzo 10 bajas en PvP", color: "§6" },
    { at: 25, label: "[LOGRO EPICO]", msg: "supero las 25 bajas en PvP", color: "§5" },
    { at: 50, label: "[LOGRO LEGENDARIO]", msg: "alcanzo 50 bajas en PvP", color: "§d" }
  ],
  BossesKilled: [
    { at: 1, label: "[LOGRO EPICO]", msg: "derroto a su primer Jefe Supremo", color: "§5" },
    { at: 5, label: "[LOGRO LEGENDARIO]", msg: "ha derrotado 5 Jefes Supremos", color: "§d" },
    { at: 10, label: "[LOGRO MITICO]", msg: "ha destruido 10 Jefes Supremos", color: "§4" }
  ]
};

// Kill Streak thresholds
const STREAK_THRESHOLDS = [
  { at: 3, label: "RACHA", color: "§c", msg: "lleva 3 bajas seguidas" },
  { at: 5, label: "MASACRE", color: "§4", msg: "esta imparable con 5 bajas" },
  { at: 10, label: "LEYENDA", color: "§5", msg: "ha alcanzado 10 bajas sin caer" },
  { at: 15, label: "DIOS DE LA GUERRA", color: "§d", msg: "tiene 15 bajas consecutivas" },
  { at: 20, label: "INMORTAL", color: "§6", msg: "20 bajas sin morir, es indetenible" },
  { at: 25, label: "MITICO", color: "§e", msg: "ha logrado 25 bajas consecutivas" },
  { at: 30, label: "SEÑOR DE LA DESTRUCCION", color: "§4", msg: "ha aniquilado a 30 sin ser tocado" },
  { at: 40, label: "TITAN", color: "§5", msg: "alcanzo 40 bajas seguidas... ¡Una locura!" },
  { at: 50, label: "SEMI-DIOS", color: "§b", msg: "¡MEDIO CENTENAR DE BAJAS! 50 kills sin morir" },
  { at: 100, label: "DIOS SUPREMO", color: "§3", msg: "¡100 BAJAS! Una deidad camina entre nosotros" },
  { at: 200, label: "HERALDO DE LA MUERTE", color: "§4", msg: "ha alcanzado las 200 bajas. ¡Corran por sus vidas!" },
  { at: 300, label: "EXTERMINADOR", color: "§c", msg: "lleva 300 bajas. No tiene piedad." },
  { at: 400, label: "VERDUGO IMPLACABLE", color: "§5", msg: "ya sumo 400 bajas a su cuenta." },
  { at: 500, label: "PESADILLA VIVIENTE", color: "§d", msg: "¡500 BAJAS! Medio millar de almas devoradas." },
  { at: 600, label: "APOCALIPSIS", color: "§6", msg: "¡600 BAJAS! El fin del mundo tiene nombre." },
  { at: 700, label: "DEMONIO PRIMORDIAL", color: "§e", msg: "¡700 BAJAS! Un ser de pura maldad." },
  { at: 800, label: "COLOSO", color: "§b", msg: "¡800 BAJAS! Imparable. Inmortal. Invencible." },
  { at: 900, label: "DESTRUCTOR DE MUNDOS", color: "§4", msg: "¡900 BAJAS! Solo cenizas quedan a su paso." },
  { at: 1000, label: "ASESINO EN SERIE", color: "§3", msg: "ha alcanzado 1000 Mobs Kills y es el Asesino en Serie oficial!" }
];

// ============================================================
// SCOREBOARDS INITIALIZATION
// ============================================================

function initializeScoreboards() {
  try {
    const sb = world.scoreboard;
    const list = [
      { id: "MobsKilled", name: "§c§lMobs Asesinados" },
      { id: "PvPKills", name: "§4§lBajas en Duelos" },
      { id: "BloquesPicados", name: "§e§lBloques Picados" },
      { id: "GranjaTotal", name: "§a§lGranja y Cosecha" },
      { id: "BossesKilled", name: "§5§lJefes Derrotados" },
      { id: "MuertesTotal", name: "§8§lMuertes Totales" }
    ];
    for (const o of list) {
      if (!sb.getObjective(o.id)) sb.addObjective(o.id, o.name);
    }
  } catch (e) {}
}

initializeScoreboards();
world.afterEvents.worldInitialize.subscribe(() => initializeScoreboards());

function isPlayerIgnored(player) {
  try {
    if (!player || !player.isValid()) return true;
    if (player.hasTag("ignorar_escribano") || player.hasTag("ignorar_sistema") || player.hasTag("ignorar_escribano_temp")) return true;
  } catch (e) {}
  return false;
}

function incrementScore(player, objId) {
  try {
    if (isPlayerIgnored(player)) return;
    let obj = world.scoreboard.getObjective(objId);
    if (!obj) obj = world.scoreboard.addObjective(objId, objId);
    if (player) {
      player.runCommandAsync("scoreboard players add @s " + objId + " 1");
    }
  } catch (e) {}
}

function givePreEnchantedItem(player, itemTypeId, enchantments, customName = null, isMythicRelic = false) {
  try {
    if (!player || !player.isValid()) return;
    const item = new ItemStack(itemTypeId, 1);
    if (customName) item.nameTag = customName;
    if (isMythicRelic) {
      try { item.setLore(["§6Reliquia Mitica Oficial - Villa Esmeralda"]); } catch (e) {}
      try { item.setDynamicProperty("villa_mythic_relic", true); } catch (e) {}
    }
    const enchantComp = item.getComponent("minecraft:enchantable");
    if (enchantComp) {
      for (const enc of enchantments) {
        try {
          enchantComp.addEnchantment({
            type: new EnchantmentType(enc.id),
            level: enc.level
          });
        } catch (err) {}
      }
    }
    const inv = player.getComponent("inventory")?.container;
    if (inv) {
      inv.addItem(item);
    }
  } catch (e) {}
}

function isAuthenticMythicRelic(player, item) {
  if (!item) return false;
  try {
    if (item.getDynamicProperty("villa_mythic_relic") === true) return true;
  } catch (e) {}
  try {
    const lore = item.getLore();
    if (Array.isArray(lore) && lore.some(l => l.includes("Reliquia Mitica Oficial"))) return true;
  } catch (e) {}
  // Legacy compatibility for genuine relics earned before the anti-anvil patch
  try {
    const name = item.nameTag ?? "";
    if (
      name.startsWith("§c") &&
      name.endsWith("§r") &&
      (name.includes("Mítico") || name.includes("Mítica")) &&
      player &&
      player.hasTag("tag_contratista_real")
    ) {
      return true;
    }
  } catch (e) {}
  return false;
}

function giveEnchantedBookItem(player, enchantments) {
  try {
    if (!player || !player.isValid()) return;
    const book = new ItemStack("minecraft:enchanted_book", 1);
    const enchantComp = book.getComponent("minecraft:enchantable");
    if (enchantComp) {
      for (const enc of enchantments) {
        try {
          enchantComp.addEnchantment({
            type: new EnchantmentType(enc.id),
            level: enc.level
          });
        } catch (err) {}
      }
    }
    const inv = player.getComponent("inventory")?.container;
    if (inv) {
      inv.addItem(book);
    }
  } catch (e) {}
}

function getCitizenRank(player) {
  try {
    let specialBadges = 0;
    if (player.hasTag("tag_rey_guerra")) specialBadges++;
    if (player.hasTag("tag_leyenda_minera")) specialBadges++;
    if (player.hasTag("tag_lider_granjero")) specialBadges++;
    if (player.hasTag("tag_contratista_real")) specialBadges++;
    if (player.hasTag("tag_asesino_serie")) specialBadges++;
    if (player.hasTag("leyenda_500")) specialBadges++;
    if (player.getDynamicProperty("custom_ach_matadrakos") || player.hasTag("tag_matadrakos")) specialBadges++;
    if (player.getDynamicProperty("custom_ach_dios_wither") || player.hasTag("tag_dios_wither")) specialBadges++;
    if (player.getDynamicProperty("custom_ach_rey_poseidon") || player.hasTag("tag_rey_poseidon")) specialBadges++;

    if (specialBadges >= 3) return "§6[Leyenda de la Villa]§r ";
    if (specialBadges >= 1) return "§5[Veterano]§r ";

    const bloques = getScore(player, "BloquesPicados");
    const questsDone = player.getDynamicProperty("total_quests_completed") ?? 0;
    if (bloques >= 1000 || questsDone >= 1) return "§e[Residente]§r ";

    return "§7[Novato]§r ";
  } catch (e) {
    return "§7[Novato]§r ";
  }
}

const QUEST_POOLS = {
  mining: [
    { id: 0, title: "Picar 150 Bloques", target: 150, desc: "150 bloques", em: 10, xp: 10 },
    { id: 1, title: "Picar 300 Bloques", target: 300, desc: "300 bloques", em: 10, xp: 10 },
    { id: 2, title: "Picar 250 Bloques de Piedra", target: 250, desc: "250 bloques", em: 10, xp: 10, typeCheck: "stone_strict" },
    { id: 3, title: "Picar 50 Minerales (Menas)", target: 50, desc: "50 minerales", em: 10, xp: 10, typeCheck: "ore_strict" },
    { id: 4, title: "Picar 1,000 Bloques (Difícil)", target: 1000, desc: "1,000 bloques", em: 30, xp: 25 },
    { id: 5, title: "Picar 100 Minerales (Difícil)", target: 100, desc: "100 minerales", em: 30, xp: 25, typeCheck: "ore_strict" },
    { id: 6, title: "Picar 600 Bloques Profundos (Difícil)", target: 600, desc: "600 bloques de pizarra", em: 30, xp: 25, typeCheck: "deepslate_strict" },
    { id: 7, title: "Picar 2,500 Bloques (Extrema)", target: 2500, desc: "2,500 bloques", em: 70, xp: 50 },
    { id: 8, title: "Picar 4,000 Bloques (Extrema)", target: 4000, desc: "4,000 bloques", em: 70, xp: 50 },
    { id: 9, title: "Gran Minería del Reino (ULTRA EXTREMA)", target: 7500, desc: "7,500 bloques (Eficiencia V + Faro)", em: 250, xp: 100 }
  ],
  hunting: [
    { id: 0, title: "Cazar 25 Monstruos Hostiles", target: 25, desc: "25 monstruos", em: 10, xp: 10 },
    { id: 1, title: "Cazar 40 Mobs Hostiles", target: 40, desc: "40 mobs hostiles", em: 10, xp: 10 },
    { id: 2, title: "Cazar 20 Creepers o Arañas", target: 20, desc: "20 creepers o arañas", em: 10, xp: 10, typeCheck: "creeper_spider" },
    { id: 3, title: "Cazar 30 Monstruos Nocturnos", target: 30, desc: "30 monstruos", em: 10, xp: 10 },
    { id: 4, title: "Cazar 40 Esqueletos o Zombis (Difícil)", target: 40, desc: "40 monstruos", em: 30, xp: 25, typeCheck: "skeleton_zombie" },
    { id: 5, title: "Cazar 50 Criaturas de Sombras (Difícil)", target: 50, desc: "50 criaturas de sombras", em: 30, xp: 25, typeCheck: "shadow_creatures" },
    { id: 6, title: "Cazar 80 Mobs Hostiles (Difícil)", target: 80, desc: "80 mobs hostiles", em: 30, xp: 25 },
    { id: 7, title: "Cazar 120 Mobs Hostiles (Extrema)", target: 120, desc: "120 mobs hostiles", em: 70, xp: 50 },
    { id: 8, title: "Cazar 160 Mobs Hostiles (Extrema)", target: 160, desc: "160 mobs hostiles", em: 70, xp: 50 },
    { id: 9, title: "Cacería Mítica del Reino (ULTRA EXTREMA)", target: 350, desc: "350 mobs hostiles (Filo V)", em: 250, xp: 100 }
  ],
  exploration: [
    { id: 0, title: "Recorrer 3,000 Bloques", target: 3000, desc: "3,000 bloques", em: 10, xp: 10 },
    { id: 1, title: "Recorrer 4,500 Bloques", target: 4500, desc: "4,500 bloques", em: 10, xp: 10 },
    { id: 2, title: "Recorrer 5,000 Bloques", target: 5000, desc: "5,000 bloques", em: 10, xp: 10 },
    { id: 3, title: "Recorrer 6,000 Bloques (Difícil)", target: 6000, desc: "6,000 bloques", em: 30, xp: 25 },
    { id: 4, title: "Recorrer 8,000 Bloques (Difícil)", target: 8000, desc: "8,000 bloques", em: 30, xp: 25 },
    { id: 5, title: "Recorrer 10,000 Bloques (Difícil)", target: 10000, desc: "10,000 bloques", em: 30, xp: 25 },
    { id: 6, title: "Recorrer 12,000 Bloques (Difícil)", target: 12000, desc: "12,000 bloques", em: 30, xp: 25 },
    { id: 7, title: "Recorrer 15,000 Bloques (Extrema)", target: 15000, desc: "15,000 bloques", em: 70, xp: 50 },
    { id: 8, title: "Recorrer 20,000 Bloques (Extrema)", target: 20000, desc: "20,000 bloques", em: 70, xp: 50 },
    { id: 9, title: "Gran Travesía del Reino (ULTRA EXTREMA)", target: 35000, desc: "35,000 bloques (Elytra/Caballo)", em: 250, xp: 100 }
  ],
  farming: [
    { id: 0, title: "Cosechar 50 Cultivos", target: 50, desc: "50 cultivos", em: 10, xp: 10, typeCheck: "crop_harvest" },
    { id: 1, title: "Plantar 25 Retoños de Árboles", target: 25, desc: "25 retoños", em: 10, xp: 10, typeCheck: "sapling_plant" },
    { id: 2, title: "Talar 50 Troncos de Madera", target: 50, desc: "50 troncos", em: 10, xp: 10, typeCheck: "log_chop" },
    { id: 3, title: "Cosechar 150 Cultivos (Difícil)", target: 150, desc: "150 cultivos", em: 30, xp: 25, typeCheck: "crop_harvest" },
    { id: 4, title: "Talar 200 Troncos de Madera (Difícil)", target: 200, desc: "200 troncos", em: 30, xp: 25, typeCheck: "log_chop" },
    { id: 5, title: "Plantar 60 Retoños de Árboles (Difícil)", target: 60, desc: "60 retoños", em: 30, xp: 25, typeCheck: "sapling_plant" },
    { id: 6, title: "Cosechar 400 Cultivos (Extrema)", target: 400, desc: "400 cultivos", em: 70, xp: 50, typeCheck: "crop_harvest" },
    { id: 7, title: "Talar 500 Troncos de Madera (Extrema)", target: 500, desc: "500 troncos", em: 70, xp: 50, typeCheck: "log_chop" },
    { id: 8, title: "Gran Cosecha y Tala (ULTRA EXTREMA)", target: 700, desc: "700 cultivos/troncos (Eficiencia V)", em: 250, xp: 100, typeCheck: "farm_ultra" }
  ]
};

const WEEKLY_CONTRACTS = [
  { id: 0, title: "Devorador de Titanes", desc: "Eliminar 1,000 Mobs Hostiles", target: 1000, relicType: "guerrero", relicName: "Espada Mítica Divina (Fuerza II Pasiva)", typeCheck: "contract_mobs" },
  { id: 1, title: "El Infierno de Netherite", desc: "Picar 100 Escombros Ancestrales (Ancient Debris)", target: 100, relicType: "herrero", relicName: "Pico Mítico Divino (Prisa II Pasiva)", typeCheck: "contract_debris" },
  { id: 2, title: "El Granero Imperial", desc: "Cosechar 3,000 Cultivos y 2,000 Troncos de Madera", target: 5000, relicType: "agricola", relicName: "Azada Mítica Divina + Hacha Mítica Divina (Prisa II Pasiva)", typeCheck: "contract_farm" },
  { id: 3, title: "La Odisea Dimensional", desc: "Recorrer 75,000 Bloques en el mundo", target: 75000, relicType: "armadura", relicName: "Botas Míticas Divinas (Velocidad II + Regeneración I) + 8 Notch Apples", typeCheck: "contract_explore" },
  { id: 4, title: "Señor de la Guerra Total", desc: "Eliminar 800 Mobs Hostiles o Bajas PvP", target: 800, relicType: "guerrero", relicName: "Pechera Mítica Divina (Resistencia II) + Espada Mítica Divina", typeCheck: "contract_war" },
  { id: 5, title: "Buscador de Mitos Submarinos", desc: "Extraer / Cepillar 25 Arenas o Gravas Sospechosas", target: 25, relicType: "armadura", relicName: "Casco Mítico Divino (Visión Nocturna + Gracia de Delfín) + Tridente Mítico Divino", typeCheck: "contract_ocean" },
  { id: 6, title: "Fiebre de Pizarra Profunda", desc: "Picar 8,000 Bloques Profundos (Deepslate)", target: 8000, relicType: "herrero", relicName: "Pico Mítico Divino (Prisa II Pasiva)", typeCheck: "contract_deepslate" },
  { id: 7, title: "La Prueba del Rey (La Cumbre)", desc: "2 Withers + 1 Ender Dragon + 50 Ancient Debris", target: 53, relicType: "trilogia", relicName: "Set Mítico Divino (Espada + Pico + Polainas)", typeCheck: "contract_king" }
];

function getWeeklyContractConfig(dayNumber) {
  const currentWeek = Math.floor(Math.max(0, dayNumber || 0) / 7);
  const idx = currentWeek % WEEKLY_CONTRACTS.length;
  return WEEKLY_CONTRACTS[idx];
}

function checkAndUpdateWeeklyContract(player) {
  try {
    if (!player || !player.isValid()) return;
    const currentWeek = Math.floor(Math.max(0, world.getDay() || 0) / 7);
    const lastWeek = player.getDynamicProperty("last_contract_week") ?? -1;

    if (lastWeek !== currentWeek) {
      player.setDynamicProperty("last_contract_week", currentWeek);
      player.setDynamicProperty("q_weekly_cnt", 0);
      player.setDynamicProperty("q_farm_crops_cnt", 0);
      player.setDynamicProperty("q_farm_logs_cnt", 0);
      player.setDynamicProperty("q_king_withers_cnt", 0);
      player.setDynamicProperty("q_king_dragon_cnt", 0);
      player.setDynamicProperty("q_king_debris_cnt", 0);
      player.setDynamicProperty("q_weekly_done", false);

      // Title Screen Alert & Private Chat Announcement on start of new Weekly Contract!
      const contract = getWeeklyContractConfig(world.getDay());
      try {
        player.onScreenDisplay.setTitle("§6§l[CONTRATO SEMANAL MÍTICO]§r", {
          subtitle: `§e${contract.title} §7- Ve a donde el Ministro`,
          fadeInDuration: 5,
          stayDuration: 50,
          fadeOutDuration: 15
        });
        player.playSound("random.levelup", { volume: 1.0, pitch: 0.8 });
      } catch (e) {}

      try {
        player.sendMessage(
          `\n§6§l===========================================§r\n` +
          `§e§l[NUEVO CONTRATO SEMANAL MÍTICO DISPONIBLE]§r\n` +
          `§f¡Ha comenzado una nueva Semana Mítica! Ve a donde el §a§lMinistro§r §7a revisar el nuevo desafío:\n` +
          `§6Desafío: §e"${contract.title}"\n` +
          `§7Objetivo: §f${contract.desc}\n` +
          `§7Recompensas: §a${contract.relicName} + 256 Bloques Esmeralda + 8 Netherite + 500L XP\n` +
          `§6===========================================§r\n`
        );
      } catch (e) {}
    }
  } catch (e) {}
}

function processWeeklyContractReward(player, contract) {
  try {
    if (isPlayerIgnored(player)) return;

    const rewardKey = `reward_contract_${contract.id}`;
    const alreadyRewarded = player.getDynamicProperty(rewardKey) ?? false;

    if (alreadyRewarded) {
      // Repeatable "Loop" Veteran Contract Reward: 1 Netherite Ingot + 500L XP
      player.runCommandAsync("xp 500L @s");
      player.runCommandAsync("give @s netherite_ingot 1");
      player.setDynamicProperty("q_weekly_done", true);
      world.sendMessage(
        `\n§6§l===========================================§r\n` +
        `§c§l[RECOMPENSA VETERANA DE CONTRATO]§r\n` +
        `§f¡${player.name} §7ha vuelto a completar el Contrato Semanal: §e"${contract.title}"!§r\n` +
        `§7Como Héroe Veterano recibe §e1 Lingote de Netherite §7y §b500L XP!\n` +
        `§6===========================================§r\n`
      );
      for (const p of world.getAllPlayers()) {
        try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
      }
      return;
    }

    player.setDynamicProperty(rewardKey, true);
    player.setDynamicProperty("q_weekly_done", true);
    player.addTag("tag_contratista_real");
    grantCustomAchievement(player, "contratista_real", "Contratista Real");
    recordServerFirst("first_contract", player.name);

    // Full Screen Title Broadcast to ALL players on the server!
    for (const p of world.getAllPlayers()) {
      try {
        p.onScreenDisplay.setTitle("§c§l[CONTRATISTA REAL]§r");
        p.onScreenDisplay.setSubtitle(`§f¡${player.name} §7ha completado: §e"${contract.title}"!§r`);
        p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 });
        p.playSound("ambient.weather.thunder", { volume: 0.8, pitch: 1.0 });
      } catch (e) {}
    }

    world.sendMessage(
      `\n§6§l===========================================§r\n` +
      `§c§l[CONTRATO MÍTICO COMPLETADO POR UN HÉROE]§r\n` +
      `§f¡${player.name} §7ha logrado lo imposible completando el Contrato Semanal: §e"${contract.title}"!§r\n` +
      `§7Ha sido coronado como §c[Contratista Real] §7y recibe sus Reliquias Míticas Supremas!\n` +
      `§6===========================================§r\n`
    );
    sendDiscordEvent(
      "public",
      "Contrato Mitico Completado",
      `**${player.name}** ha completado el Contrato Semanal **"${contract.title}"** y obtuvo el titulo **[Contratista Real]**!`,
      15844367
    );

    // Give Relic Rewards (Common base rewards: Emerald Blocks, Netherite Ingots, XP - NO ANVILS!)
    if (contract.id === 7) {
      player.runCommandAsync("xp 1000L @s");
      player.runCommandAsync("give @s emerald_block 512");
      player.runCommandAsync("give @s netherite_ingot 16");
    } else {
      player.runCommandAsync("xp 500L @s");
      player.runCommandAsync("give @s emerald_block 256");
      player.runCommandAsync("give @s netherite_ingot 8");
    }

    if (contract.id === 0) { // Devorador de Titanes
      givePreEnchantedItem(player, "minecraft:netherite_sword", [{id:"sharpness",level:5},{id:"fire_aspect",level:2},{id:"looting",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cEspada Mítica Divina§r", true);
    } else if (contract.id === 1) { // El Infierno de Netherite
      givePreEnchantedItem(player, "minecraft:netherite_pickaxe", [{id:"efficiency",level:5},{id:"fortune",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cPico Mítico Divino§r", true);
    } else if (contract.id === 2) { // El Granero Imperial
      givePreEnchantedItem(player, "minecraft:netherite_hoe", [{id:"efficiency",level:5},{id:"fortune",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cAzada Mítica Divina§r", true);
      givePreEnchantedItem(player, "minecraft:netherite_axe", [{id:"efficiency",level:5},{id:"sharpness",level:5},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cHacha Mítica Divina§r", true);
    } else if (contract.id === 3) { // La Odisea Dimensional
      givePreEnchantedItem(player, "minecraft:netherite_boots", [{id:"protection",level:4},{id:"feather_falling",level:4},{id:"depth_strider",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cBotas Míticas Divinas§r", true);
      player.runCommandAsync("give @s enchanted_golden_apple 8");
    } else if (contract.id === 4) { // Señor de la Guerra Total
      givePreEnchantedItem(player, "minecraft:netherite_chestplate", [{id:"protection",level:4},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cPechera Mítica Divina§r", true);
      givePreEnchantedItem(player, "minecraft:netherite_sword", [{id:"sharpness",level:5},{id:"fire_aspect",level:2},{id:"looting",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cEspada Mítica Divina§r", true);
    } else if (contract.id === 5) { // Buscador de Mitos Submarinos
      givePreEnchantedItem(player, "minecraft:netherite_helmet", [{id:"protection",level:4},{id:"respiration",level:3},{id:"aqua_affinity",level:1},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cCasco Mítico Divino§r", true);
      givePreEnchantedItem(player, "minecraft:trident", [{id:"channeling",level:1},{id:"loyalty",level:3},{id:"impaling",level:5},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cTridente Mítico Divino§r", true);
    } else if (contract.id === 6) { // Fiebre de Esmeraldas Intactas
      givePreEnchantedItem(player, "minecraft:netherite_pickaxe", [{id:"efficiency",level:5},{id:"fortune",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cPico Mítico Divino§r", true);
    } else if (contract.id === 7) { // La Prueba del Rey
      givePreEnchantedItem(player, "minecraft:netherite_leggings", [{id:"protection",level:4},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cPolainas Míticas Divinas§r", true);
      givePreEnchantedItem(player, "minecraft:netherite_sword", [{id:"sharpness",level:5},{id:"fire_aspect",level:2},{id:"looting",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cEspada Mítica Divina§r", true);
      givePreEnchantedItem(player, "minecraft:netherite_pickaxe", [{id:"efficiency",level:5},{id:"fortune",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§cPico Mítico Divino§r", true);
    }
  } catch (e) {}
}

function getDailyQuestConfig(dayNumber) {
  const safeDay = Math.max(0, dayNumber || 0);
  const hash1 = Math.floor(Math.abs(Math.sin(safeDay * 12.9898 + 78.233)) * 43758.5453);
  const hash2 = Math.floor(Math.abs(Math.sin(safeDay * 43.1415 + 12.871)) * 23421.6312);
  const hash3 = Math.floor(Math.abs(Math.sin(safeDay * 93.3142 + 45.123)) * 65432.1234);
  const hash4 = Math.floor(Math.abs(Math.sin(safeDay * 57.1932 + 31.984)) * 87654.3210);

  const mineIdx = hash1 % QUEST_POOLS.mining.length;
  const huntIdx = hash2 % QUEST_POOLS.hunting.length;
  const expIdx = hash3 % QUEST_POOLS.exploration.length;
  const farmIdx = hash4 % QUEST_POOLS.farming.length;

  return {
    mine: QUEST_POOLS.mining[mineIdx],
    hunt: QUEST_POOLS.hunting[huntIdx],
    explore: QUEST_POOLS.exploration[expIdx],
    farm: QUEST_POOLS.farming[farmIdx]
  };
}

function checkAndUpdateDailyQuests(player) {
  try {
    if (!player || !player.isValid()) return;
    const currentDay = world.getDay();
    const lastDay = player.getDynamicProperty("last_quest_day") ?? -1;

    if (lastDay !== currentDay) {
      player.setDynamicProperty("last_quest_day", currentDay);
      player.setDynamicProperty("q_mine_cnt", 0);
      player.setDynamicProperty("q_hunt_cnt", 0);
      player.setDynamicProperty("q_explore_cnt", 0);
      player.setDynamicProperty("q_farm_cnt", 0);
      player.setDynamicProperty("q_mine_done", false);
      player.setDynamicProperty("q_hunt_done", false);
      player.setDynamicProperty("q_explore_done", false);
      player.setDynamicProperty("q_farm_done", false);
      player.setDynamicProperty("last_loc_x", Math.floor(player.location.x));
      player.setDynamicProperty("last_loc_z", Math.floor(player.location.z));
    }
  } catch (e) {}
}

function isDoubleEventActive() {
  try {
    if (world.getDynamicProperty("evento_doble_xp") === true) return true;
    const currentDay = world.getDay();
    if (
      currentDay >= 100 &&
      currentDay % 100 === 0 &&
      world.getDynamicProperty("evento_doble_xp_cancel_day") !== currentDay
    ) {
      return true;
    }
  } catch (e) {}
  return false;
}

function isRedMoonEclipseActive() {
  try {
    const timeOfDay = world.getTimeOfDay();
    // End at 22050 so La Niebla dissipates BEFORE dawn sky brightening turns fog neon red
    const isNight = timeOfDay >= 13200 && timeOfDay <= 22050;

    // SAFETY OVERRIDE: If sun is rising / up, LA NIEBLA ENDS IMMEDIATELY and resets manual tags!
    if (!isNight) {
      if (world.getDynamicProperty("evento_luna_roja") === true || world.getDynamicProperty("evento_luna_roja_furia") === true) {
        world.setDynamicProperty("evento_luna_roja", false);
        world.setDynamicProperty("evento_luna_roja_furia", false);
        world.setDynamicProperty("evento_luna_roja_furia_cancel_day", -1);
        stopNieblaMusic();
        stopNieblaStorm();
        world.sendMessage("\n§a§l[LA NIEBLA DISIPADA]§r §7El horizonte comienza a clarear y La Niebla se retira por completo.\n");
      }
      return false;
    }

    // Manual activation (lasts ONLY for the current night)
    if (world.getDynamicProperty("evento_luna_roja") === true) return true;

    // Automatic Calendar Activation: Day 30, 60, 90, 120... (Day 0 excluded, respects manual cancel)
    const currentDay = world.getDay();
    if (
      currentDay >= 30 &&
      currentDay % 30 === 0 &&
      world.getDynamicProperty("evento_luna_roja_cancel_day") !== currentDay
    ) {
      return true;
    }
  } catch (e) {}
  return false;
}

function isRedMoonPhase2Active() {
  try {
    if (!isRedMoonEclipseActive()) return false;
    if (world.getDynamicProperty("evento_luna_roja_furia") === true) return true;
    const currentDay = world.getDay();
    if (world.getDynamicProperty("evento_luna_roja_furia_cancel_day") === currentDay) return false;
    return world.getTimeOfDay() >= 18000;
  } catch (e) {
    return false;
  }
}

function getNieblaStage() {
  try {
    if (!isRedMoonEclipseActive()) return 0;
    if (isRedMoonPhase2Active()) {
      if (world.getTimeOfDay() >= 20500) return 3;
      return 2;
    }
    return 1;
  } catch (e) {
    return 0;
  }
}

function setDoubleEvent(enabled) {
  const active = Boolean(enabled);
  try {
    if (active) {
      world.setDynamicProperty("evento_doble_xp_cancel_day", -1);
      world.setDynamicProperty("evento_doble_xp", true);
    } else {
      world.setDynamicProperty("evento_doble_xp", false);
      world.setDynamicProperty("evento_doble_xp_cancel_day", world.getDay());
    }
  } catch (e) {}
  if (active) {
    world.sendMessage(`\n§6§l===========================================§r\n§e§l[¡GRAN FESTIVAL DE LA VILLA ACTIVADO!]§r\n§f¡Se ha activado el evento de §eDOBLE ESMERALDAS Y DOBLE XP §fen todas las misiones y contratos!\n§6===========================================§r\n`);
    sendDiscordEvent("anuncios", "Gran Festival Doble XP Activado", "Todas las Misiones Diarias y Contratos entregan **DOBLE ESMERALDAS Y DOBLE XP**.", 15844367);
    for (const p of world.getAllPlayers()) {
      try {
        p.onScreenDisplay.setTitle("§6§l[DOBLE XP & ESMERALDAS]§r");
        p.onScreenDisplay.setSubtitle("§e¡Gran Festival Activado!");
        p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 });
      } catch (e) {}
    }
  } else {
    world.sendMessage(`\n§e§l[FESTIVAL FINALIZADO]§r §7Las recompensas de misiones y contratos vuelven a la normalidad.\n`);
    sendDiscordEvent("avisos", "Gran Festival Finalizado", "Las recompensas de misiones y contratos han vuelto a la normalidad.", 9807270);
  }
}

function setRedMoonEclipse(enabled) {
  const active = Boolean(enabled);
  if (active) {
    try {
      world.setDynamicProperty("evento_luna_roja_cancel_day", -1);
      world.setDynamicProperty("evento_luna_roja_furia_cancel_day", -1);
      world.setDynamicProperty("evento_luna_roja", true);
    } catch (e) {}
    const timeOfDay = world.getTimeOfDay();
    const isNight = timeOfDay >= 13200 && timeOfDay <= 22050;
    world.sendMessage(`\n§c§l===========================================§r\n§4§l[¡LA NIEBLA HA CAIDO!]§r\n§f¡Una espesa niebla carmesi y una tormenta envuelven el mundo! Las criaturas se acercan y se vuelven feroces. ¡Sobrevive hasta el amanecer!\n§c===========================================§r\n`);
    if (!isNight) {
      world.sendMessage("§e[LA NIEBLA] Es de dia: ejecuta /time set night para que descienda La Niebla.\n");
    } else {
      startNieblaMusic();
      startNieblaStorm();
    }
    sendDiscordEvent("avisos", "La Niebla Activada", "Una espesa niebla carmesi y tormenta envuelven el servidor. Sobrevive para ganar **Esmeraldas extra y Doble XP**.", 15158332);
    for (const p of world.getAllPlayers()) {
      try {
        p.onScreenDisplay.setTitle("§c§l[LA NIEBLA]§r");
        p.onScreenDisplay.setSubtitle("§4¡Furia de las Sombras!");
        p.playSound("ambient.weather.thunder", { volume: 1.0, pitch: 0.8 });
        p.playSound("ambient.cave", { volume: 0.9, pitch: 0.85 });
      } catch (e) {}
    }
  } else {
    try {
      world.setDynamicProperty("evento_luna_roja", false);
      world.setDynamicProperty("evento_luna_roja_furia", false);
      world.setDynamicProperty("evento_luna_roja_cancel_day", world.getDay());
      world.setDynamicProperty("evento_luna_roja_furia_cancel_day", -1);
    } catch (e) {}
    stopNieblaMusic();
    stopNieblaStorm();
    for (const p of world.getAllPlayers()) {
      clearRedMoonFog(p);
    }
    world.sendMessage(`\n§a§l[LA NIEBLA DISIPADA]§r §7El aire se despeja y La Niebla se ha retirado.\n`);
    sendDiscordEvent("avisos", "La Niebla Disipada", "La niebla carmesi se ha retirado y la noche vuelve a la normalidad.", 3066993);
  }
}

function setRedMoonFuria(enabled) {
  const active = Boolean(enabled);
  try {
    if (active) {
      world.setDynamicProperty("evento_luna_roja_furia", true);
      world.setDynamicProperty("evento_luna_roja_furia_cancel_day", -1);
      world.setDynamicProperty("evento_luna_roja_cancel_day", -1);
      world.setDynamicProperty("evento_luna_roja", true);
    } else {
      world.setDynamicProperty("evento_luna_roja_furia", false);
      world.setDynamicProperty("evento_luna_roja_furia_cancel_day", world.getDay());
    }
  } catch (e) {}
  if (active) {
    const timeOfDay = world.getTimeOfDay();
    const isNight = timeOfDay >= 13200 && timeOfDay <= 22050;
    if (isNight) {
      startNieblaMusic();
      startNieblaStorm();
    }
    world.sendMessage(`\n§4§l[LA NIEBLA: FURIA MAXIMA]§r §c¡La tormenta se intensifica! Oleadas cada 16s, Velocidad II, Fuerza I y Resistencia I.\n`);
    sendDiscordEvent("avisos", "La Niebla: Furia Maxima", "La niebla alcanza su furia maxima. **+3 Esmeraldas y Doble XP** por baja.", 10038562);
    for (const p of world.getAllPlayers()) {
      try {
        p.playSound("ambient.weather.thunder", { volume: 1.0, pitch: 0.7 });
        p.playSound("ambient.crimson_forest.mood", { volume: 0.9, pitch: 0.85 });
        p.runCommandAsync("camera @s fade time 0.25 0.3 1.0 color 190 0 0").catch(() => {});
      } catch (e) {}
    }
  } else {
    world.sendMessage(`\n§e[LA NIEBLA] §fFuria Maxima desactivada.\n`);
  }
}

// Console & PebbleHost Scheduled Tasks controller:
//   scriptevent villa:evento doble on|off
//   scriptevent villa:evento niebla on|off  (alias: luna, eclipse)
//   scriptevent villa:evento furia on|off
//   scriptevent villa:resumen_semanal
function getEscribanoContext() {
  return {
    getScore,
    getRank,
    getCitizenRank,
    getDailyQuestConfig,
    checkAndUpdateDailyQuests,
    getWeeklyContractConfig,
    checkAndUpdateWeeklyContract,
    isDoubleEventActive,
    isRedMoonEclipseActive,
    getNieblaStage,
    killStreaks,
    openTitleMenu,
    openMyClaimsMenu,
    openClockMainMenu,
    openCoopGoalMenu: (p, back) => openCoopGoalMenu(p, getEscribanoContext(), back),
    openMuseumMenu,
    openTribunalBailMenu,
    rehabilitateBorrachoPlayer,
    sendDiscordEvent,
    DISCORD_RULES_LINK,
    getTopPlayer
  };
}

function sendWeeklySummaryToDiscord() {
  try {
    const desc = buildWeeklySummaryDescription(getEscribanoContext());
    sendDiscordEvent("avisos", "Resumen de Villa Esmeralda", desc, 3447003);
    world.sendMessage("§b[MINISTRO] §fResumen enviado al canal #avisos-servidor de Discord.");
  } catch (e) {}
}

system.afterEvents.scriptEventReceive.subscribe((event) => {
  try {
    if (event.id === "villa:resumen_semanal") {
      sendWeeklySummaryToDiscord();
      return;
    }
    if (event.id === "villa:airdrop") {
      spawnAirdropNow(null, { getClaimAt, sendDiscordEvent });
      return;
    }
    if (event.id === "villa:changelog") {
      publishChangelogNow(null, { sendDiscordEvent });
      return;
    }
    if (
      event.id === "villa:disco" ||
      event.id === "villa:disco_dj" ||
      event.id === "villa:disco_bar" ||
      event.id === "villa:disco_entrada" ||
      event.id === "villa:disco_portero" ||
      event.id === "villa:disco_salida"
    ) {
      let target = event.sourceEntity && event.sourceEntity.typeId === "minecraft:player" ? event.sourceEntity : null;
      if (!target) {
        const players = world.getAllPlayers().filter((p) => p && p.isValid());
        if (players.length > 0) target = players[0];
      }
      if (target) {
        const id = event.id;
        system.run(() => {
          const adm = canManageVip(target);
          if (id === "villa:disco_entrada" || id === "villa:disco_portero") {
            openDiscoPorteroEntradaMenu(target, adm);
          } else if (id === "villa:disco_salida") {
            openDiscoPorteroSalidaMenu(target, adm);
          } else if (id === "villa:disco_bar") {
            openDiscoBarNpcMenu(target, adm);
          } else {
            openDiscoDjNpcMenu(target, adm);
          }
        });
      }
      return;
    }
    if (event.id === "villa:passport_remove") {
      const parts = (event.message || "").trim().split(/\s+/);
      if (parts.length >= 2) {
        removePlayerStamp(parts[0], parts[1]);
      } else {
        console.warn("[PASAPORTE] Uso: scriptevent villa:passport_remove <jugador> <selloId>");
      }
      return;
    }
    if (event.id !== "villa:evento") return;
    const parts = (event.message || "").trim().toLowerCase().split(/\s+/);
    const evName = parts[0] || "";
    const evState = parts[1] || "";
    const enable = evState === "on" || evState === "true" || evState === "activar" || evState === "1";

    if (evName === "doble" || evName === "festival") {
      setDoubleEvent(enable);
    } else if (evName === "niebla" || evName === "luna" || evName === "eclipse") {
      setRedMoonEclipse(enable);
    } else if (evName === "furia" || evName === "zenit") {
      setRedMoonFuria(enable);
    } else {
      console.warn("[EVENTO] Uso: scriptevent villa:evento <doble|niebla|furia> <on|off>");
    }
  } catch (e) {}
});

function processQuestReward(player, questName, emeralds = 10, xpLevel = 10, category = "") {
  try {
    const seasonMult = getSeasonQuestBonus(category);
    const mult = (isDoubleEventActive() ? 2 : 1) * seasonMult;
    const finalEm = Math.round(emeralds * mult);
    const finalXp = Math.round(xpLevel * mult);

    player.runCommandAsync(`give @s emerald ${finalEm}`);
    player.runCommandAsync(`xp ${finalXp}L @s`);
    const totalQuests = (player.getDynamicProperty("total_quests_completed") ?? 0) + 1;
    player.setDynamicProperty("total_quests_completed", totalQuests);

    const eventTag = isDoubleEventActive() ? " §6[¡FESTIVAL DOBLE ACTIVADO!]" : "";
    const seasonTag = seasonMult > 1 ? ` §b[Bono Estacion +25%]` : "";

    world.sendMessage(`\n§a§l[MISIÓN COMPLETADA]§r${eventTag}${seasonTag}\n§f${player.name} §7completó la Misión Diaria §e${questName} §7y recibió §a${finalEm} Esmeraldas §7y §b${finalXp} Niveles de XP!\n`);

    for (const p of world.getAllPlayers()) {
      try { p.playSound("random.levelup", { volume: 0.8, pitch: 1.2 }); } catch (e) {}
    }
  } catch (e) {}
}

// ============================================================
// HELPER FUNCTIONS
// ============================================================

function getScore(player, objId) {
  try {
    const obj = world.scoreboard.getObjective(objId);
    if (!obj) return 0;
    return obj.getScore(player) ?? 0;
  } catch (e) { return 0; }
}

function getRank(player, objId) {
  try {
    const obj = world.scoreboard.getObjective(objId);
    if (!obj) return "-";
    const scores = obj.getScores();
    scores.sort((a, b) => b.score - a.score);
    const idx = scores.findIndex(s => s.participant.displayName === player.name);
    return idx === -1 ? "Sin Rango" : `#${idx + 1}`;
  } catch (e) { return "-"; }
}

function getTopPlayer(objId) {
  try {
    const obj = world.scoreboard.getObjective(objId);
    if (!obj) return null;
    const scores = obj.getScores();
    if (scores.length === 0) return null;
    scores.sort((a, b) => b.score - a.score);

    const topScore = scores[0].score;

    // Check if any online player matching top score has a valid Gamertag
    for (const s of scores) {
      if (s.score === topScore) {
        const dName = s.participant.displayName;
        if (dName && !dName.includes("commands.scoreboard.players")) {
          try {
            if (world.getDynamicProperty("top_name_" + objId) !== dName) {
              world.setDynamicProperty("top_name_" + objId, dName);
            }
          } catch (e) {}
          return { name: dName, score: topScore };
        }
      }
    }

    // Fallback to cached Gamertag if player is offline
    const cachedName = world.getDynamicProperty("top_name_" + objId);
    if (cachedName) {
      return { name: `${cachedName} (Offline)`, score: topScore };
    }

    return { name: "Lider Leyenda", score: topScore };
  } catch (e) { return null; }
}

function showSidebarWithTimer(objectiveId) {
  try {
    const dim = world.getDimension("overworld");
    dim.runCommandAsync(`scoreboard objectives setdisplay sidebar ${objectiveId}`);
    if (sidebarTimer) system.clearRun(sidebarTimer);
    sidebarTimer = system.runTimeout(() => {
      try {
        dim.runCommandAsync("scoreboard objectives setdisplay sidebar");
        sidebarTimer = null;
      } catch (e) {}
    }, 300);
  } catch (e) {}
}

/**
 * Check and announce milestones for a player in a given objective.
 * Uses dynamic properties to avoid re-announcing.
 */
function checkMilestones(player, objId) {
  try {
    if (isPlayerIgnored(player)) return;
    const milestones = MILESTONES[objId];
    if (!milestones) return;

    const score = getScore(player, objId);

    for (const m of milestones) {
      if (score >= m.at) {
        const propKey = `milestone_${objId}_${m.at}`;
        const alreadyAnnounced = player.getDynamicProperty(propKey);
        if (!alreadyAnnounced) {
          player.setDynamicProperty(propKey, true);
          // Announce to entire server
          world.sendMessage(`\n${m.color}${m.label} §f${player.name} §7${m.msg}\n`);
          // Play achievement sound for everyone
          for (const p of world.getAllPlayers()) {
            try {
              p.playSound("random.levelup", { volume: 0.6, pitch: 1.2 });
            } catch (e) {}
          }
        }
      }
    }
  } catch (e) {}
}

/**
 * Process a kill for streak tracking and announce thresholds.
 */
function processKillStreak(player) {
  try {
    if (isPlayerIgnored(player)) return;
    const mobs = getScore(player, "MobsKilled");
    const savedCurrent = player.getDynamicProperty("current_streak") ?? 0;
    const memoryCurrent = killStreaks.get(player.id) ?? 0;
    let base = Math.max(savedCurrent, memoryCurrent);

    // Sanity check: if streak exceeds mobs killed due to farm or score edit, reset base
    if (base > mobs + 5) {
      base = 0;
    }

    const current = base + 1;

    killStreaks.set(player.id, current);
    try { player.setDynamicProperty("current_streak", current); } catch (e) {}

    const savedHighest = player.getDynamicProperty("highest_streak") ?? 0;
    const highest = Math.max(savedHighest, current);
    try { player.setDynamicProperty("highest_streak", highest); } catch (e) {}

    // Reward for 1000 kills streak (Asesino en Serie)
    if (current === 1000) {
      if (!player.getDynamicProperty("reward_1000mobs")) {
        player.setDynamicProperty("reward_1000mobs", true);
        player.addTag("tag_asesino_serie");
        grantCustomAchievement(player, "asesino_serie", "Asesino en Serie");
        player.runCommandAsync("xp 200L @s");
        player.runCommandAsync("give @s netherite_ingot 10");
        player.runCommandAsync("give @s emerald_block 640");
        player.runCommandAsync("give @s iron_block 640");
        player.runCommandAsync("give @s lapis_block 256");
        givePreEnchantedItem(player, "minecraft:netherite_chestplate", [{id:"protection",level:4},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§6Pechera del Asesino en Serie§r");
        world.sendMessage(`\n§6§l[RECOMPENSA DE RACHA LEGENDARIA]§r\n§f${player.name} §7ha conseguido una racha legendaria de §e1,000 BAJAS CONSECUTIVAS §7y recibe la Pechera del Asesino en Serie, 10 Lingotes de Netherite, 10 Stacks de Esmeralda, 10 Stacks de Hierro, 4 Stacks de Lapislázuli y 200L XP!\n`);
      } else {
        // Subsequent 1000 Mob Streak in new life: Veteran Reward (1 Netherite Ingot + 200L XP)
        player.runCommandAsync("xp 200L @s");
        player.runCommandAsync("give @s netherite_ingot 1");
        world.sendMessage(`\n§6§l[RECOMPENSA DE RACHA VETERANA]§r\n§f${player.name} §7ha vuelto a lograr una racha imparable de §e1,000 BAJAS CONSECUTIVAS §7y recibe §e1 Lingote de Netherite §7y §b200L XP!\n`);
      }
      for (const p of world.getAllPlayers()) {
        try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
      }
    }

    for (const t of STREAK_THRESHOLDS) {
      if (current === t.at) {
        world.sendMessage(`\n${t.color}[${t.label}] §f${player.name} §7${t.msg}\n`);
        // Play dramatic sound for everyone
        for (const p of world.getAllPlayers()) {
          try {
            p.playSound("mob.wither.spawn", { volume: 0.3, pitch: 1.5 });
          } catch (e) {}
        }
        break;
      }
    }
  } catch (e) {}
}

/**
 * Reset kill streak on death and announce if it was significant.
 */
function resetKillStreak(player, killerName) {
  try {
    const savedCurrent = player.getDynamicProperty("current_streak") ?? 0;
    const memoryCurrent = killStreaks.get(player.id) ?? 0;
    const streak = Math.max(savedCurrent, memoryCurrent);

    killStreaks.set(player.id, 0);
    try { player.setDynamicProperty("current_streak", 0); } catch (e) {}

    if (streak >= 3 && killerName) {
      world.sendMessage(`\n§8[FIN DE RACHA] §f${killerName} §7detuvo la racha de ${streak} bajas de §f${player.name}\n`);
    }
  } catch (e) {}
}

/**
 * Generic function to grant a custom achievement.
 * Keeps track of total achievements and gives rewards at milestones.
 */
function grantCustomAchievement(player, id, title) {
  try {
    if (isPlayerIgnored(player)) return;
    const propKey = `custom_ach_${id}`;
    if (player.getDynamicProperty(propKey)) return;
    
    player.setDynamicProperty(propKey, true);
    
    world.sendMessage(`\n§6§l[LOGRO DESBLOQUEADO]§r\n§f${player.name} §7ha conseguido: §e${title}\n`);
    
    for (const p of world.getAllPlayers()) {
      try {
        p.playSound("random.toast", { volume: 1.0, pitch: 1.0 });
      } catch (e) {}
    }

    // Track total custom achievements for rewards
    const totalAch = (player.getDynamicProperty("total_custom_ach_count") ?? 0) + 1;
    player.setDynamicProperty("total_custom_ach_count", totalAch);

    // Give reward if they reach 500 achievements
    if (totalAch === 500) {
      player.runCommandAsync("give @s diamond_block 128");
      player.runCommandAsync("give @s emerald_block 128");
      player.addTag("leyenda_500");
      world.sendMessage(`\n§b§l[RECOMPENSA MAYOR]§r\n§f${player.name} §7ha completado §e500 LOGROS §7y ha recibido 2 stacks de bloques de diamante y esmeralda!\n`);
    }

  } catch (e) {}
}

// ============================================================
// ENTITY DEATH EVENTS (with Streaks + Milestones)
// ============================================================

world.afterEvents.entityDie.subscribe((event) => {
  try {
    const { deadEntity, damageSource } = event;
    if (!deadEntity) return;

    const attacker = damageSource?.damagingEntity;

    // Anti-RDM check BEFORE isPlayerIgnored so AFK-farm victims are always logged
    if (deadEntity.typeId === "minecraft:player" && attacker && attacker.typeId === "minecraft:player" && attacker.id !== deadEntity.id) {
      handlePvpKillCheck(attacker, deadEntity);
    }

    if (attacker && attacker.typeId === "minecraft:player" && isPlayerIgnored(attacker)) return;
    if (deadEntity.typeId === "minecraft:player" && isPlayerIgnored(deadEntity)) return;

    // --- PLAYER DIED ---
    if (deadEntity.typeId === "minecraft:player") {
      // Remove temporary death status tags
      try {
        deadEntity.removeTag("tag_lechero");
        deadEntity.removeTag("tag_pajizo");
      } catch (e) {}

      // Track death
      try {
        incrementScore(deadEntity, "MuertesTotal");
      } catch (e) {}

      // Reset mob streak & pvp streak of dead player
      const killerName = (attacker && attacker.typeId === "minecraft:player") ? attacker.name : null;
      resetKillStreak(deadEntity, killerName);
      try { deadEntity.setDynamicProperty("pvp_streak", 0); } catch (e) {}

      // PvP Kill for attacker (Strict 50 PvP Kill Streak)
      if (attacker && attacker.typeId === "minecraft:player") {
        try {
          incrementScore(attacker, "PvPKills");
        } catch (e) {}
        checkMilestones(attacker, "PvPKills");

        const pvpStreak = (attacker.getDynamicProperty("pvp_streak") ?? 0) + 1;
        try { attacker.setDynamicProperty("pvp_streak", pvpStreak); } catch (e) {}

        if (pvpStreak === 50) {
          if (!attacker.getDynamicProperty("reward_50pvp")) {
            attacker.setDynamicProperty("reward_50pvp", true);
            attacker.addTag("tag_rey_guerra");
            world.sendMessage(`\n§6§l[RACHA PVP LEGENDARIA]§r\n§f${attacker.name} §7ha logrado una racha sangrienta de §e50 BAJAS PVP CONSECUTIVAS §7y recibe el Kit de Netherite del Rey de la Guerra, Bloques de Diamante, Esmeralda y Lapis!\n`);
            for (const p of world.getAllPlayers()) {
              try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
            }
            attacker.runCommandAsync("xp 200L @s");
            attacker.runCommandAsync("give @s diamond_block 128");
            attacker.runCommandAsync("give @s emerald_block 64");
            attacker.runCommandAsync("give @s lapis_block 128");
            attacker.runCommandAsync("give @s netherite_ingot 1");
            givePreEnchantedItem(attacker, "minecraft:netherite_sword", [{id:"sharpness",level:5},{id:"fire_aspect",level:2},{id:"looting",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§4Espada Rey de la Guerra§r");
            givePreEnchantedItem(attacker, "minecraft:netherite_helmet", [{id:"protection",level:4},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§4Casco Rey de la Guerra§r");
          } else {
            // Subsequent 50 PvP Streak in new life: Veteran Reward (1 Netherite Ingot + 200L XP)
            world.sendMessage(`\n§6§l[RACHA PVP VETERANA]§r\n§f${attacker.name} §7ha vuelto a lograr §e50 BAJAS PVP CONSECUTIVAS §7y recibe §e1 Lingote de Netherite §7y §b200L XP!\n`);
            for (const p of world.getAllPlayers()) {
              try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
            }
            attacker.runCommandAsync("xp 200L @s");
            attacker.runCommandAsync("give @s netherite_ingot 1");
          }
        }
      }
      return;
    }

    // Only count kills by players from here
    if (!attacker || attacker.typeId !== "minecraft:player") return;

    // --- BOSS KILLED ---
    const bosses = ["minecraft:wither", "minecraft:ender_dragon", "minecraft:elder_guardian"];
    if (bosses.includes(deadEntity.typeId)) {
      try {
        incrementScore(attacker, "BossesKilled");
        recordCoopProgress(attacker, "boss", 1);
      } catch (e) {}
      checkMilestones(attacker, "BossesKilled");

      if (deadEntity.typeId === "minecraft:ender_dragon") {
        if (!attacker.getDynamicProperty("reward_matadrakos")) {
          attacker.setDynamicProperty("reward_matadrakos", true);
          grantCustomAchievement(attacker, "matadrakos", "Matadrakos");
          attacker.addTag("tag_matadrakos");
          recordServerFirst("first_dragon", attacker.name);
          attacker.runCommandAsync("xp 200L @s");
          attacker.runCommandAsync("give @s elytra 1");
          attacker.runCommandAsync("give @s firework_rocket 64");
          attacker.runCommandAsync("give @s emerald_block 64");
          attacker.runCommandAsync("give @s netherite_ingot 1");
          givePreEnchantedItem(attacker, "minecraft:netherite_boots", [{id:"protection",level:4},{id:"feather_falling",level:4},{id:"depth_strider",level:3},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§5Botas del Matadrakos§r");
          world.sendMessage(`\n§5§l[LOGRO DESBLOQUEADO]§r\n§f${attacker.name} §7ha derrotado al Ender Dragon y recibe las §5Botas del Matadrakos §7+ §eElytra §7+ §a64 Bloques de Esmeralda!\n`);
          sendDiscordEvent("avisos", "Ender Dragon Derrotado", `**${attacker.name}** ha derrotado al Ender Dragon y desbloqueo el titulo **[Matadrakos]**!`, 10181046);
        } else {
          // Repeatable Boss Loop: 1 Netherite Ingot + 200L XP
          attacker.runCommandAsync("xp 200L @s");
          attacker.runCommandAsync("give @s netherite_ingot 1");
          world.sendMessage(`\n§5§l[RECOMPENSA DE JEFE VETERANO]§r\n§f${attacker.name} §7ha vuelto a derrotar al Ender Dragon y recibe §e1 Lingote de Netherite §7y §b200L XP!\n`);
          for (const p of world.getAllPlayers()) {
            try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
          }
        }
      }
      if (deadEntity.typeId === "minecraft:wither") {
        if (!attacker.getDynamicProperty("reward_dios_wither")) {
          attacker.setDynamicProperty("reward_dios_wither", true);
          grantCustomAchievement(attacker, "dios_wither", "Dios Wither");
          attacker.addTag("tag_dios_wither");
          recordServerFirst("first_wither", attacker.name);
          attacker.runCommandAsync("xp 200L @s");
          attacker.runCommandAsync("give @s nether_star 1");
          attacker.runCommandAsync("give @s emerald_block 64");
          attacker.runCommandAsync("give @s netherite_ingot 1");
          givePreEnchantedItem(attacker, "minecraft:netherite_leggings", [{id:"protection",level:4},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§5Pantalones del Dios Wither§r");
          world.sendMessage(`\n§5§l[LOGRO DESBLOQUEADO]§r\n§f${attacker.name} §7ha derrotado al Wither Boss y recibe los §5Pantalones del Dios Wither §7+ §e1 Estrella del Nether Extra §7+ §a64 Bloques de Esmeralda!\n`);
          sendDiscordEvent("avisos", "Wither Boss Derrotado", `**${attacker.name}** ha derrotado al Wither Boss y desbloqueo el titulo **[Dios Wither]**!`, 7419530);
        } else {
          // Repeatable Boss Loop: 1 Netherite Ingot + 200L XP
          attacker.runCommandAsync("xp 200L @s");
          attacker.runCommandAsync("give @s netherite_ingot 1");
          world.sendMessage(`\n§5§l[RECOMPENSA DE JEFE VETERANO]§r\n§f${attacker.name} §7ha vuelto a derrotar al Wither Boss y recibe §e1 Lingote de Netherite §7y §b200L XP!\n`);
          for (const p of world.getAllPlayers()) {
            try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
          }
        }
      }
      if (deadEntity.typeId === "minecraft:elder_guardian") {
        if (!attacker.getDynamicProperty("reward_rey_poseidon")) {
          attacker.setDynamicProperty("reward_rey_poseidon", true);
          grantCustomAchievement(attacker, "rey_poseidon", "Rey Poseidon");
          attacker.addTag("tag_rey_poseidon");
          recordServerFirst("first_guardian", attacker.name);
          attacker.runCommandAsync("xp 200L @s");
          attacker.runCommandAsync("give @s emerald_block 64");
          attacker.runCommandAsync("give @s netherite_ingot 1");
          givePreEnchantedItem(attacker, "minecraft:trident", [{id:"channeling",level:1},{id:"loyalty",level:3},{id:"impaling",level:5},{id:"unbreaking",level:3},{id:"mending",level:1}], "§bTridente de Poseidón§r");
          givePreEnchantedItem(attacker, "minecraft:netherite_helmet", [{id:"protection",level:4},{id:"respiration",level:3},{id:"aqua_affinity",level:1},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§bCasco del Rey Poseidón§r");
          world.sendMessage(`\n§b§l[LOGRO DESBLOQUEADO]§r\n§f${attacker.name} §7ha derrotado al Guardián Anciano y recibe el §bTridente de Poseidón §7+ §bCasco del Rey Poseidón §7+ §a64 Bloques de Esmeralda!\n`);
          sendDiscordEvent("avisos", "Guardian Anciano Derrotado", `**${attacker.name}** ha derrotado al Guardian Anciano y desbloqueo el titulo **[Rey Poseidon]**!`, 3447003);
        } else {
          // Repeatable Boss Loop: 1 Netherite Ingot + 200L XP
          attacker.runCommandAsync("xp 200L @s");
          attacker.runCommandAsync("give @s netherite_ingot 1");
          world.sendMessage(`\n§b§l[RECOMPENSA DE JEFE VETERANO]§r\n§f${attacker.name} §7ha vuelto a derrotar al Guardián Anciano y recibe §e1 Lingote de Netherite §7y §b200L XP!\n`);
          for (const p of world.getAllPlayers()) {
            try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
          }
        }
      }
    }

    // --- HOSTILE MOB KILLED ---
    try {
      if (isHostileMob(deadEntity)) {
        // Daily Quest Check (with strict mob type filter)
        checkAndUpdateDailyQuests(attacker);
        const cfgH = getDailyQuestConfig(world.getDay()).hunt;
        
        let countsForQuest = true;
        if (cfgH.typeCheck === "skeleton_zombie") {
          const valid = ["minecraft:zombie", "minecraft:zombie_villager", "minecraft:husk", "minecraft:drowned", "minecraft:skeleton", "minecraft:wither_skeleton", "minecraft:stray", "minecraft:bogged"];
          if (!valid.includes(deadEntity.typeId)) countsForQuest = false;
        } else if (cfgH.typeCheck === "creeper_spider") {
          const valid = ["minecraft:creeper", "minecraft:spider", "minecraft:cave_spider"];
          if (!valid.includes(deadEntity.typeId)) countsForQuest = false;
        } else if (cfgH.typeCheck === "shadow_creatures") {
          const valid = ["minecraft:enderman", "minecraft:phantom", "minecraft:cave_spider", "minecraft:witch", "minecraft:stray", "minecraft:bogged", "minecraft:vex", "minecraft:endermite", "minecraft:shulker", "minecraft:warden"];
          if (!valid.includes(deadEntity.typeId)) countsForQuest = false;
        }

        if (countsForQuest && !attacker.getDynamicProperty("q_hunt_done")) {
          const currentHunt = (attacker.getDynamicProperty("q_hunt_cnt") ?? 0) + 1;
          attacker.setDynamicProperty("q_hunt_cnt", currentHunt);
          if (currentHunt >= cfgH.target) {
            attacker.setDynamicProperty("q_hunt_done", true);
            processQuestReward(attacker, `${cfgH.title} (${cfgH.desc})`, cfgH.em, cfgH.xp, "hunt");
          }
        }

        // Weekly Contract Check (Hostile Mobs & Bosses)
        checkAndUpdateWeeklyContract(attacker);
        const contractW = getWeeklyContractConfig(world.getDay());
        if (!attacker.getDynamicProperty("q_weekly_done")) {
          let points = 0;
          if (contractW.typeCheck === "contract_mobs" || contractW.typeCheck === "contract_war") {
            points = 1;
          } else if (contractW.typeCheck === "contract_king") {
            let withers = attacker.getDynamicProperty("q_king_withers_cnt") ?? 0;
            let dragon = attacker.getDynamicProperty("q_king_dragon_cnt") ?? 0;
            const debris = attacker.getDynamicProperty("q_king_debris_cnt") ?? 0;
            let changed = false;
            if (deadEntity.typeId === "minecraft:wither" && withers < 2) {
              withers++;
              attacker.setDynamicProperty("q_king_withers_cnt", withers);
              changed = true;
            } else if (deadEntity.typeId === "minecraft:ender_dragon" && dragon < 1) {
              dragon++;
              attacker.setDynamicProperty("q_king_dragon_cnt", dragon);
              changed = true;
            }
            if (changed) {
              attacker.setDynamicProperty("q_weekly_cnt", withers + dragon + debris);
              if (withers >= 2 && dragon >= 1 && debris >= 50) {
                processWeeklyContractReward(attacker, contractW);
              }
            }
          } else if (contractW.typeCheck === "contract_ocean") {
            if (deadEntity.typeId === "minecraft:elder_guardian" || deadEntity.typeId === "minecraft:drowned" || deadEntity.typeId === "minecraft:guardian") {
              points = 1;
            }
          }

          if (points > 0) {
            const curW = (attacker.getDynamicProperty("q_weekly_cnt") ?? 0) + points;
            attacker.setDynamicProperty("q_weekly_cnt", curW);
            if (curW >= contractW.target) {
              processWeeklyContractReward(attacker, contractW);
            }
          }
        }

        // Red Moon Eclipse / La Niebla Bonus Loot (3 stages)
        const nieblaStage = getNieblaStage();
        if (nieblaStage > 0) {
          const bonusEmeralds = nieblaStage === 3 ? 4 : nieblaStage === 2 ? 3 : 1;
          const bonusXP = nieblaStage === 3 ? 30 : nieblaStage === 2 ? 20 : 10;
          attacker.runCommandAsync(`give @s emerald ${bonusEmeralds}`);
          attacker.runCommandAsync(`xp ${bonusXP} @s`);
          try { attacker.playSound("random.orb", { volume: 0.6, pitch: 1.5 }); } catch (e) {}
        }

        incrementScore(attacker, "MobsKilled");
        recordCoopProgress(attacker, "hunt", 1);
        processKillStreak(attacker);
        checkMilestones(attacker, "MobsKilled");

        // Baby Zombie Achievement
        if (deadEntity.typeId === "minecraft:zombie" && deadEntity.getComponent("minecraft:is_baby")) {
          grantCustomAchievement(attacker, "nooo_chiquito", "¡NOOO! el chiquito");
        }
      }
    } catch (e) {}
  } catch (e) {}
});

// ============================================================
// BLOCK BREAK EVENT (with Milestones + Protected Zone Alarm)
// 9x9x9 protection zone centered at NPC (X: 1453, Y: 73, Z: -1021)
// X: 1449 to 1457 | Y: 69 to 77 | Z: -1025 to -1017
// ============================================================

world.afterEvents.playerBreakBlock.subscribe((event) => {
  try {
    if (!event.player) return;

    const brokenId = event.brokenBlockPermutation?.type?.id ?? event.block.typeId;

    // Prisoners & ignored players cannot progress quests, contracts, scores or achievements
    if (!isPlayerIgnored(event.player)) {
    // Daily Quest Check (Mining)
    checkAndUpdateDailyQuests(event.player);
    const cfgM = getDailyQuestConfig(world.getDay()).mine;

    let countsForMine = true;
    if (cfgM.typeCheck === "stone_strict") {
      const isStoneBlock = brokenId.includes("stone") || brokenId.includes("andesite") || brokenId.includes("diorite") || brokenId.includes("granite") || brokenId.includes("tuff") || brokenId.includes("calcite") || brokenId.includes("basalt") || brokenId.includes("blackstone") || brokenId.includes("deepslate");
      if (!isStoneBlock) countsForMine = false;
    } else if (cfgM.typeCheck === "deepslate_strict") {
      if (!brokenId.includes("deepslate")) countsForMine = false;
    } else if (cfgM.typeCheck === "ore_strict") {
      if (!brokenId.endsWith("_ore") && brokenId !== "minecraft:ancient_debris" && !brokenId.includes("_ore")) countsForMine = false;
    }

    if (countsForMine && !event.player.getDynamicProperty("q_mine_done")) {
      const currentMine = (event.player.getDynamicProperty("q_mine_cnt") ?? 0) + 1;
      event.player.setDynamicProperty("q_mine_cnt", currentMine);
      if (currentMine >= cfgM.target) {
        event.player.setDynamicProperty("q_mine_done", true);
        processQuestReward(event.player, `${cfgM.title} (${cfgM.desc})`, cfgM.em, cfgM.xp, "mine");
      }
    }
    if (getScore(event.player, "BloquesPicados") >= 10000) {
      recordServerFirst("first_10k_mine", event.player.name);
    }

    // Daily Quest Check (Farming & Log/Crop Tracking)
    const cfgF = getDailyQuestConfig(world.getDay()).farm;
    const isCrop = brokenId.includes("wheat") || brokenId.includes("carrot") || brokenId.includes("potato") || brokenId.includes("beetroot") || brokenId.includes("melon") || brokenId.includes("pumpkin") || brokenId.includes("cocoa") || brokenId.includes("berry") || brokenId.includes("pitcher") || brokenId.includes("torchflower");
    const isLog = brokenId.endsWith("_log") || brokenId.endsWith("_wood") || brokenId.includes("stem") || brokenId.includes("bamboo_block");

    if (isCrop) {
      incrementScore(event.player, "GranjaTotal");
      recordCoopProgress(event.player, "farm", 1);
      const totCrops = (event.player.getDynamicProperty("total_crops_harvested") ?? 0) + 1;
      event.player.setDynamicProperty("total_crops_harvested", totCrops);

      if (!event.player.getDynamicProperty("q_farm_done")) {
        if (cfgF.typeCheck === "crop_harvest" || cfgF.typeCheck === "farm_ultra") {
          const currentFarm = (event.player.getDynamicProperty("q_farm_cnt") ?? 0) + 1;
          event.player.setDynamicProperty("q_farm_cnt", currentFarm);
          if (currentFarm >= cfgF.target) {
            event.player.setDynamicProperty("q_farm_done", true);
            processQuestReward(event.player, `${cfgF.title} (${cfgF.desc})`, cfgF.em, cfgF.xp, "farm");
          }
        }
      }
    }

    if (isLog) {
      incrementScore(event.player, "GranjaTotal");
      recordCoopProgress(event.player, "farm", 1);
      const totLogs = (event.player.getDynamicProperty("total_logs_felled") ?? 0) + 1;
      event.player.setDynamicProperty("total_logs_felled", totLogs);

      if (!event.player.getDynamicProperty("q_farm_done")) {
        if (cfgF.typeCheck === "log_chop" || cfgF.typeCheck === "farm_ultra") {
          const currentFarm = (event.player.getDynamicProperty("q_farm_cnt") ?? 0) + 1;
          event.player.setDynamicProperty("q_farm_cnt", currentFarm);
          if (currentFarm >= cfgF.target) {
            event.player.setDynamicProperty("q_farm_done", true);
            processQuestReward(event.player, `${cfgF.title} (${cfgF.desc})`, cfgF.em, cfgF.xp, "farm");
          }
        }
      }
    }

    // Weekly Contract Check (Debris, Deepslate, Crops, Logs)
    checkAndUpdateWeeklyContract(event.player);
    const contractW = getWeeklyContractConfig(world.getDay());
    if (!event.player.getDynamicProperty("q_weekly_done")) {
      let countsWeekly = false;
      if (contractW.typeCheck === "contract_debris") {
        if (brokenId === "minecraft:ancient_debris") countsWeekly = true;
      } else if (contractW.typeCheck === "contract_king") {
        if (brokenId === "minecraft:ancient_debris") {
          const withers = event.player.getDynamicProperty("q_king_withers_cnt") ?? 0;
          const dragon = event.player.getDynamicProperty("q_king_dragon_cnt") ?? 0;
          const debris = Math.min(50, (event.player.getDynamicProperty("q_king_debris_cnt") ?? 0) + 1);
          event.player.setDynamicProperty("q_king_debris_cnt", debris);
          event.player.setDynamicProperty("q_weekly_cnt", withers + dragon + debris);
          if (withers >= 2 && dragon >= 1 && debris >= 50) {
            processWeeklyContractReward(event.player, contractW);
          }
        }
      } else if (contractW.typeCheck === "contract_deepslate") {
        if (brokenId.includes("deepslate")) countsWeekly = true;
      } else if (contractW.typeCheck === "contract_farm") {
        if (isCrop) {
          const curCrops = Math.min(3000, (event.player.getDynamicProperty("q_farm_crops_cnt") ?? 0) + 1);
          event.player.setDynamicProperty("q_farm_crops_cnt", curCrops);
        }
        if (isLog) {
          const curLogs = Math.min(2000, (event.player.getDynamicProperty("q_farm_logs_cnt") ?? 0) + 1);
          event.player.setDynamicProperty("q_farm_logs_cnt", curLogs);
        }
        const cDone = (event.player.getDynamicProperty("q_farm_crops_cnt") ?? 0) >= 3000;
        const lDone = (event.player.getDynamicProperty("q_farm_logs_cnt") ?? 0) >= 2000;
        event.player.setDynamicProperty("q_weekly_cnt", (event.player.getDynamicProperty("q_farm_crops_cnt") ?? 0) + (event.player.getDynamicProperty("q_farm_logs_cnt") ?? 0));
        if (cDone && lDone) {
          processWeeklyContractReward(event.player, contractW);
        }
      } else if (contractW.typeCheck === "contract_ocean") {
        if (brokenId === "minecraft:suspicious_sand" || brokenId === "minecraft:suspicious_gravel") countsWeekly = true;
      }

      if (countsWeekly) {
        const curW = (event.player.getDynamicProperty("q_weekly_cnt") ?? 0) + 1;
        event.player.setDynamicProperty("q_weekly_cnt", curW);
        if (curW >= contractW.target) {
          processWeeklyContractReward(event.player, contractW);
        }
      }
    }

    // Count block for BloquesPicados
    incrementScore(event.player, "BloquesPicados");
    recordCoopProgress(event.player, "mine", 1);
    checkMilestones(event.player, "BloquesPicados");

    const blockCount = getScore(event.player, "BloquesPicados");
    if (blockCount >= 5000 && !event.player.getDynamicProperty("reward_5000bloques")) {
      event.player.setDynamicProperty("reward_5000bloques", true);
      event.player.addTag("tag_leyenda_minera");
      world.sendMessage(`\n§6§l[LOGRO DESBLOQUEADO]§r\n§f${event.player.name} §7ha conseguido: §eLeyenda Minera §7(5,000 Bloques Picados) y recibe el Kit Supremo de Minería!\n`);
      for (const p of world.getAllPlayers()) {
        try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
      }
      event.player.runCommandAsync("xp 200L @s");
      event.player.runCommandAsync("give @s iron_block 64");
      event.player.runCommandAsync("give @s netherite_ingot 1");
      givePreEnchantedItem(event.player, "minecraft:netherite_pickaxe", [{id:"efficiency",level:5},{id:"fortune",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§ePico de Leyenda Minera§r");
      givePreEnchantedItem(event.player, "minecraft:netherite_shovel", [{id:"efficiency",level:5},{id:"unbreaking",level:3},{id:"mending",level:1}], "§ePala de Leyenda Minera§r");
    }

    // CUSTOM ACHIEVEMENTS (Blocks)
    if (brokenId === "minecraft:dirt") {
      const currentDirt = (event.player.getDynamicProperty("ach_dirt_count") ?? 0) + 1;
      event.player.setDynamicProperty("ach_dirt_count", currentDirt);
      if (currentDirt === 67) {
        grantCustomAchievement(event.player, "sixseven", "SIXSEVEN BRO");
      }
    } else if (brokenId === "minecraft:quartz_ore" || brokenId === "minecraft:nether_quartz_ore") {
      grantCustomAchievement(event.player, "warzone", "¡WARZONE!");
    }
    } // End !isPlayerIgnored progression guard

    // DYNAMIC PROTECTION ZONE: Check if block was broken near ANY NPC or in original Escribano perimeter
    const block = event.block;
    const bx = block.location.x;
    const by = block.location.y;
    const bz = block.location.z;

    const inOriginalZone = (bx >= 1449 && bx <= 1457 && by >= 69 && by <= 77 && bz >= -1025 && bz <= -1017);

    // Search for nearby NPCs within 6 blocks of the broken block
    let nearbyNpcName = null;
    try {
      const nearbyNpcs = event.dimension.getEntities({ type: "npc", location: block.location, maxDistance: 6 });
      if (nearbyNpcs.length > 0) {
        nearbyNpcName = nearbyNpcs[0].nameTag || "un NPC Protegido";
      }
    } catch (e) {}

    if (inOriginalZone || nearbyNpcName) {
      const npcTagText = nearbyNpcName ? `cerca de ${nearbyNpcName}` : "en la Casa del Escribano";
      // Alert all players with alarm
      world.sendMessage(
        `\n§4§l[ALERTA DE SEGURIDAD - ZONA PROTEGIDA]§r\n` +
        `§c${event.player.name} §7rompio un bloque ${npcTagText}\n` +
        `§8Coordenadas: X:${bx} Y:${by} Z:${bz}\n`
      );
      sendDiscordEvent(
        "staff",
        "Alerta Zona Protegida NPC",
        `**${event.player.name}** rompio un bloque ${npcTagText}\nCoords: \`X:${bx} Y:${by} Z:${bz}\``,
        15158332
      );

      // Play alarm sound to all players
      for (const p of world.getAllPlayers()) {
        try {
          p.playSound("note.bass", { volume: 1.0, pitch: 0.5 });
        } catch (e) {}
      }

      // Also play alarm sound to offender specifically
      try {
        event.player.playSound("mob.ghast.scream", { volume: 0.8, pitch: 1.0 });
      } catch (e) {}
    }
  } catch (e) {}
});

// ============================================================
// WELCOME SYSTEM (Every login)
// ============================================================

world.afterEvents.playerSpawn.subscribe((event) => {
  try {
    const { player, initialSpawn } = event;
    if (!player || !initialSpawn) return;

    // Restore saved streak on join
    const savedStreak = player.getDynamicProperty("current_streak") ?? 0;
    killStreaks.set(player.id, savedStreak);

    system.runTimeout(() => {
      try {
        if (!player.isValid()) return;

        // Clear any stale Red Moon fog persisted in player NBT if Eclipse is not active
        if (!isRedMoonEclipseActive()) {
          clearRedMoonFog(player);
        }

        player.runCommandAsync(`title @s actionbar §l§aVILLA ESMERALDA §r§8- §e¡Bienvenido §f${player.name}§e!`);

        player.playSound("random.orb", { volume: 0.8, pitch: 1.0 });

        const tip = VILLA_TIPS[Math.floor(Math.random() * VILLA_TIPS.length)];

        player.sendMessage(
          `§r\n§l§6[ESCRIBANO REAL - VILLA ESMERALDA]§r\n` +
          `§eBienvenido de vuelta a la Villa, §f${player.name}§e.\n` +
          `§aSigue las reglas del reino siempre: §b${DISCORD_RULES_LINK}\n\n` +
          `§l§bTUS MARCAS ACTUALES:§r\n` +
          `§f  Bajas PvP:§r ${getScore(player, "PvPKills")} §8(${getRank(player, "PvPKills")})\n` +
          `§f  Mobs Asesinados:§r ${getScore(player, "MobsKilled")} §8(${getRank(player, "MobsKilled")})\n` +
          `§f  Bloques Picados:§r ${getScore(player, "BloquesPicados")} §8(${getRank(player, "BloquesPicados")})\n\n` +
          `§7Consejo: ${tip}\n`
        );
      } catch (e) {}
    }, 60);
  } catch (e) {}
});

// ============================================================
// NPC TAG DETECTION LOOP (Every 4 ticks)
// ============================================================

system.runInterval(() => {
  try {
    for (const player of world.getAllPlayers()) {
      try {
        // --- NPC MENUS (1-button fallback & auto-open aliases) ---
        if (player.hasTag("abrir_escribano")) {
          player.removeTag("abrir_escribano");
          openEscribanoMenu(player, getEscribanoContext());
        }
        if (player.hasTag("abrir_ministro")) {
          player.removeTag("abrir_ministro");
          openMinistroMenu(player, getEscribanoContext());
        }

        // --- PRIVATE HALL OF FAME (Replaces global sidebar hijacking) ---
        if (player.hasTag("ver_mobs")) {
          player.removeTag("ver_mobs");
          openHallOfFameMenu(player, getEscribanoContext(), null, "MobsKilled");
        }
        if (player.hasTag("ver_pvp")) {
          player.removeTag("ver_pvp");
          openHallOfFameMenu(player, getEscribanoContext(), null, "PvPKills");
        }
        if (player.hasTag("ver_bloques")) {
          player.removeTag("ver_bloques");
          openHallOfFameMenu(player, getEscribanoContext(), null, "BloquesPicados");
        }
        if (player.hasTag("ver_granja")) {
          player.removeTag("ver_granja");
          openHallOfFameMenu(player, getEscribanoContext(), null, "GranjaTotal");
        }
        if (player.hasTag("ver_jefes")) {
          player.removeTag("ver_jefes");
          openHallOfFameMenu(player, getEscribanoContext(), null, "BossesKilled");
        }

        // --- PROFILE (Clean HUD) ---
        if (player.hasTag("ver_perfil")) {
          player.removeTag("ver_perfil");
          openProfileMenu(player, getEscribanoContext());
        }

        // --- ACTIVAR / DESACTIVAR ESCRIBANO VIA TAGS ---
        if (player.hasTag("activar_escribano")) {
          player.removeTag("activar_escribano");
          player.removeTag("ignorar_escribano");
          player.removeTag("ignorar_sistema");
          player.removeTag("ignorar_escribano_temp");
          player.sendMessage("§a[ESCRIBANO] ¡Has ACTIVADO el sistema de misiones y estadisticas!");
          try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
        }

        if (player.hasTag("desactivar_escribano")) {
          player.removeTag("desactivar_escribano");
          player.addTag("ignorar_escribano");
          player.sendMessage("§c[ESCRIBANO] ¡Has PAUSADO el sistema de misiones y estadisticas!");
          try { player.playSound("random.fizz", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
        }

        if (player.hasTag("toggle_escribano") || player.hasTag("cambiar_escribano") || player.hasTag("abrir_menu")) {
          player.removeTag("toggle_escribano");
          player.removeTag("cambiar_escribano");
          player.removeTag("abrir_menu");
          toggleAfkEscribano(player);
        }

        // --- EVENTO GRAN FESTIVAL (DOBLE XP Y ESMERALDAS) ---
        if (player.hasTag("activar_hora_doble") || player.hasTag("activar_doble_xp")) {
          player.removeTag("activar_hora_doble");
          player.removeTag("activar_doble_xp");
          setDoubleEvent(true);
        }
        if (player.hasTag("desactivar_hora_doble") || player.hasTag("desactivar_doble_xp")) {
          player.removeTag("desactivar_hora_doble");
          player.removeTag("desactivar_doble_xp");
          setDoubleEvent(false);
        }

        if (player.hasTag("ver_titulos") || player.hasTag("abrir_titulos") || player.hasTag("abrir_menu_titulos")) {
          player.removeTag("ver_titulos");
          player.removeTag("abrir_titulos");
          player.removeTag("abrir_menu_titulos");
          openTitleMenu(player);
        }

        // --- EVENTO LA NIEBLA ---
        if (player.hasTag("activar_niebla") || player.hasTag("activar_luna_roja") || player.hasTag("activar_eclipse")) {
          player.removeTag("activar_niebla");
          player.removeTag("activar_luna_roja");
          player.removeTag("activar_eclipse");
          setRedMoonEclipse(true);
        }

        if (player.hasTag("desactivar_niebla") || player.hasTag("desactivar_luna_roja") || player.hasTag("desactivar_eclipse")) {
          player.removeTag("desactivar_niebla");
          player.removeTag("desactivar_luna_roja");
          player.removeTag("desactivar_eclipse");
          setRedMoonEclipse(false);
        }

        // --- PRE-GENERADOR DE CHUNKS (SOLO ADMIN/OP) ---
        if (player.hasTag("pregen_1500")) {
          player.removeTag("pregen_1500");
          startPregen(1500, player.location.x, player.location.z, player.dimension.id);
        }
        if (player.hasTag("pregen_2500")) {
          player.removeTag("pregen_2500");
          startPregen(2500, player.location.x, player.location.z, player.dimension.id);
        }
        if (player.hasTag("pregen_3500")) {
          player.removeTag("pregen_3500");
          startPregen(3500, player.location.x, player.location.z, player.dimension.id);
        }
        if (player.hasTag("pregen_pausar")) {
          player.removeTag("pregen_pausar");
          pausePregen();
        }
        if (player.hasTag("pregen_reanudar")) {
          player.removeTag("pregen_reanudar");
          resumePregen();
        }
        if (player.hasTag("pregen_estado")) {
          player.removeTag("pregen_estado");
          reportPregenStatus(player);
        }
        if (player.hasTag("pregen_cancelar")) {
          player.removeTag("pregen_cancelar");
          stopPregen();
        }

        // --- RULES (Clean HUD) ---
        if (player.hasTag("ver_reglas")) {
          player.removeTag("ver_reglas");
          openRulesMenu(player, getEscribanoContext());
        }

        // --- MISIONES DIARIAS (Clean HUD) ---
        if (player.hasTag("ver_misiones")) {
          player.removeTag("ver_misiones");
          openDailyQuestsMenu(player, getEscribanoContext());
        }

        // --- CONTRATO SEMANAL MÍTICO (Clean HUD) ---
        if (player.hasTag("ver_contrato")) {
          player.removeTag("ver_contrato");
          openWeeklyContractMenu(player, getEscribanoContext());
        }

        // --- SUITE ADMIN DE PRUEBAS INSTANTÁNEAS (/tag @s add test_...) ---
        try {
          if (player.hasTag("test_completar_diaria")) {
            player.removeTag("test_completar_diaria");
            player.setDynamicProperty("q_mine_done", true);
            player.setDynamicProperty("q_hunt_done", true);
            player.setDynamicProperty("q_explore_done", true);
            player.setDynamicProperty("q_farm_done", true);
            processQuestReward(player, "Prueba Admin Diaria", 250, 100);
            player.sendMessage("§a[TEST ADMIN] ¡Las 4 Misiones Diarias han sido completadas al instante!");
          }
          if (player.hasTag("test_siguiente_dia")) {
            player.removeTag("test_siguiente_dia");
            world.getDimension("overworld").runCommandAsync("time add 24000");
            player.setDynamicProperty("last_quest_day", -1);
            player.sendMessage("§a[TEST ADMIN] ¡Avanzado 24 horas (1 día in-game)! Se renovaron las misiones diarias.");
          }
          if (player.hasTag("test_completar_contrato")) {
            player.removeTag("test_completar_contrato");
            player.setDynamicProperty("last_contract_week", -1);
            checkAndUpdateWeeklyContract(player);
            const contract = getWeeklyContractConfig(world.getDay());
            processWeeklyContractReward(player, contract);
            player.sendMessage(`§a[TEST ADMIN] ¡Contrato Semanal Mítico "${contract.title}" completado al instante!`);
          }
          if (player.hasTag("test_siguiente_contrato")) {
            player.removeTag("test_siguiente_contrato");
            world.getDimension("overworld").runCommandAsync("time add 168000");
            player.setDynamicProperty("last_contract_week", -1);
            player.setDynamicProperty("q_weekly_cnt", 0);
            player.setDynamicProperty("q_weekly_done", false);
            const contract = getWeeklyContractConfig(world.getDay() + 7);
            player.sendMessage(`§a[TEST ADMIN] ¡Avanzado 7 días in-game! Siguiente Contrato Mítico: "${contract.title}"`);
          }
          if (player.hasTag("test_dar_logro_poseidon")) {
            player.removeTag("test_dar_logro_poseidon");
            player.setDynamicProperty("custom_ach_rey_poseidon", false);
            player.setDynamicProperty("reward_rey_poseidon", false);
            player.addTag("tag_rey_poseidon");
            grantCustomAchievement(player, "rey_poseidon", "Rey Poseidon");
            player.runCommandAsync("xp 200L @s");
            player.runCommandAsync("give @s emerald_block 64");
            player.runCommandAsync("give @s netherite_ingot 1");
            givePreEnchantedItem(player, "minecraft:trident", [{id:"channeling",level:1},{id:"loyalty",level:3},{id:"impaling",level:5},{id:"unbreaking",level:3},{id:"mending",level:1}], "§bTridente de Poseidón§r");
            givePreEnchantedItem(player, "minecraft:netherite_helmet", [{id:"protection",level:4},{id:"respiration",level:3},{id:"aqua_affinity",level:1},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§bCasco del Rey Poseidón§r");
            player.sendMessage("§a[TEST ADMIN] ¡Logro Rey Poseidón otorgado con éxito!");
          }
          if (player.hasTag("test_dar_logro_wither")) {
            player.removeTag("test_dar_logro_wither");
            player.setDynamicProperty("custom_ach_dios_wither", false);
            player.setDynamicProperty("reward_dios_wither", false);
            player.addTag("tag_dios_wither");
            grantCustomAchievement(player, "dios_wither", "Dios Wither");
            player.runCommandAsync("xp 200L @s");
            player.runCommandAsync("give @s nether_star 1");
            player.runCommandAsync("give @s emerald_block 64");
            player.runCommandAsync("give @s netherite_ingot 1");
            givePreEnchantedItem(player, "minecraft:netherite_leggings", [{id:"protection",level:4},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§5Pantalones del Dios Wither§r");
            player.sendMessage("§a[TEST ADMIN] ¡Logro Dios Wither otorgado con éxito!");
          }
          if (player.hasTag("test_dar_logro_matadrakos")) {
            player.removeTag("test_dar_logro_matadrakos");
            player.setDynamicProperty("custom_ach_matadrakos", false);
            player.setDynamicProperty("reward_matadrakos", false);
            player.addTag("tag_matadrakos");
            grantCustomAchievement(player, "matadrakos", "Matadrakos");
            player.runCommandAsync("xp 200L @s");
            player.runCommandAsync("give @s elytra 1");
            player.runCommandAsync("give @s firework_rocket 64");
            player.runCommandAsync("give @s emerald_block 64");
            player.runCommandAsync("give @s netherite_ingot 1");
            givePreEnchantedItem(player, "minecraft:netherite_boots", [{id:"protection",level:4},{id:"feather_falling",level:4},{id:"depth_strider",level:3},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§5Botas del Matadrakos§r");
            player.sendMessage("§a[TEST ADMIN] ¡Logro Matadrakos otorgado con éxito!");
          }
          if (player.hasTag("test_dar_logro_granjero")) {
            player.removeTag("test_dar_logro_granjero");
            player.setDynamicProperty("custom_ach_lider_granjero", false);
            player.setDynamicProperty("reward_lider_granjero", false);
            player.addTag("tag_lider_granjero");
            grantCustomAchievement(player, "lider_granjero", "Líder Granjero");
            player.runCommandAsync("xp 200L @s");
            player.runCommandAsync("give @s emerald_block 64");
            player.runCommandAsync("give @s netherite_ingot 1");
            givePreEnchantedItem(player, "minecraft:netherite_hoe", [{id:"efficiency",level:5},{id:"fortune",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§aAzada del Líder Granjero§r");
            givePreEnchantedItem(player, "minecraft:netherite_axe", [{id:"efficiency",level:5},{id:"sharpness",level:5},{id:"unbreaking",level:3},{id:"mending",level:1}], "§aHacha del Líder Granjero§r");
            player.sendMessage("§a[TEST ADMIN] ¡Logro Líder Granjero otorgado con éxito!");
          }
          if (player.hasTag("test_dar_logro_mineria")) {
            player.removeTag("test_dar_logro_mineria");
            player.setDynamicProperty("reward_5000bloques", false);
            player.addTag("tag_leyenda_minera");
            grantCustomAchievement(player, "leyenda_minera", "Leyenda Minera");
            player.runCommandAsync("xp 200L @s");
            player.runCommandAsync("give @s iron_block 64");
            givePreEnchantedItem(player, "minecraft:netherite_pickaxe", [{id:"efficiency",level:5},{id:"fortune",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§ePico de Leyenda Minera§r");
            givePreEnchantedItem(player, "minecraft:netherite_shovel", [{id:"efficiency",level:5},{id:"unbreaking",level:3},{id:"mending",level:1}], "§ePala de Leyenda Minera§r");
            player.sendMessage("§a[TEST ADMIN] ¡Logro Leyenda Minera (5,000 Bloques) otorgado con éxito!");
          }
          if (player.hasTag("test_dar_logro_pvp")) {
            player.removeTag("test_dar_logro_pvp");
            player.setDynamicProperty("reward_50pvpkills", false);
            player.addTag("tag_rey_guerra");
            grantCustomAchievement(player, "rey_guerra", "Rey de la Guerra");
            player.runCommandAsync("xp 200L @s");
            player.runCommandAsync("give @s diamond_block 128");
            player.runCommandAsync("give @s emerald_block 64");
            player.runCommandAsync("give @s lapis_block 128");
            givePreEnchantedItem(player, "minecraft:netherite_sword", [{id:"sharpness",level:5},{id:"fire_aspect",level:2},{id:"looting",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§4Espada Rey de la Guerra§r");
            givePreEnchantedItem(player, "minecraft:netherite_helmet", [{id:"protection",level:4},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§4Casco Rey de la Guerra§r");
            player.sendMessage("§a[TEST ADMIN] ¡Logro Rey de la Guerra (50 Bajas PvP) otorgado con éxito!");
          }
          if (player.hasTag("test_dar_logro_asesino")) {
            player.removeTag("test_dar_logro_asesino");
            player.setDynamicProperty("custom_ach_asesino_serie", false);
            player.setDynamicProperty("reward_1000mobs", false);
            player.addTag("tag_asesino_serie");
            grantCustomAchievement(player, "asesino_serie", "Asesino en Serie");
            player.runCommandAsync("xp 200L @s");
            player.runCommandAsync("give @s netherite_ingot 10");
            player.runCommandAsync("give @s emerald_block 640");
            player.runCommandAsync("give @s iron_block 640");
            player.runCommandAsync("give @s lapis_block 256");
            givePreEnchantedItem(player, "minecraft:netherite_chestplate", [{id:"protection",level:4},{id:"thorns",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§6Pechera del Asesino en Serie§r");
            player.sendMessage("§a[TEST ADMIN] ¡Logro Asesino en Serie otorgado con éxito!");
          }
          if (player.hasTag("test_reset_todo")) {
            player.removeTag("test_reset_todo");
            player.setDynamicProperty("q_mine_cnt", 0);
            player.setDynamicProperty("q_hunt_cnt", 0);
            player.setDynamicProperty("q_explore_cnt", 0);
            player.setDynamicProperty("q_farm_cnt", 0);
            player.setDynamicProperty("q_mine_done", false);
            player.setDynamicProperty("q_hunt_done", false);
            player.setDynamicProperty("q_explore_done", false);
            player.setDynamicProperty("q_farm_done", false);
            player.setDynamicProperty("q_weekly_cnt", 0);
            player.setDynamicProperty("q_farm_crops_cnt", 0);
            player.setDynamicProperty("q_farm_logs_cnt", 0);
            player.setDynamicProperty("q_king_withers_cnt", 0);
            player.setDynamicProperty("q_king_dragon_cnt", 0);
            player.setDynamicProperty("q_king_debris_cnt", 0);
            player.setDynamicProperty("q_weekly_done", false);
            player.setDynamicProperty("custom_ach_rey_poseidon", false);
            player.setDynamicProperty("custom_ach_dios_wither", false);
            player.setDynamicProperty("custom_ach_matadrakos", false);
            player.setDynamicProperty("custom_ach_lider_granjero", false);
            player.setDynamicProperty("custom_ach_asesino_serie", false);
            player.sendMessage("§c[TEST ADMIN] Todos los contadores y estados de prueba han sido REINICIADOS.");
          }
        } catch (e) {}
      } catch (e) {}
    }
  } catch (e) {}
}, 10);

// ============================================================
// MYTHIC RELIC PASSIVE POWERS (Every 1 second / 20 ticks)
// Applies Strength II, Resistance II, Haste II, Speed II, Night Vision, Dolphin's Grace
// when holding or equipping Mythic Relic items from Weekly Contracts & Boss Achievements!
// ============================================================
system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    try {
      if (!player || !player.isValid()) continue;

      const equippable = player.getComponent("equippable");
      const mainHand = equippable?.getEquipment("Mainhand");
      const mainHandName = mainHand?.nameTag ?? "";

      const head = equippable?.getEquipment("Head");
      const chest = equippable?.getEquipment("Chest");
      const legs = equippable?.getEquipment("Legs");
      const feet = equippable?.getEquipment("Feet");

      const headName = head?.nameTag ?? "";
      const chestName = chest?.nameTag ?? "";
      const legsName = legs?.nameTag ?? "";
      const feetName = feet?.nameTag ?? "";

      // --- WEAPONS / TOOLS PASSIVE BUFFS (AUTHENTIC WEEKLY CONTRACT & BOSS RELICS ONLY!) ---
      if (isAuthenticMythicRelic(player, mainHand)) {
        if (mainHand?.typeId === "minecraft:netherite_sword") {
          player.addEffect("strength", 40, { amplifier: 1, showParticles: false });
          if (mainHandName.includes("Carmesi")) {
            player.addEffect("fire_resistance", 40, { amplifier: 0, showParticles: false });
          }
        }
        if (mainHand?.typeId === "minecraft:mace") {
          player.addEffect("strength", 40, { amplifier: 1, showParticles: false });
          player.addEffect("jump_boost", 40, { amplifier: 1, showParticles: false });
        }
        if (mainHand?.typeId === "minecraft:netherite_pickaxe" || mainHand?.typeId === "minecraft:netherite_hoe" || mainHand?.typeId === "minecraft:netherite_axe") {
          player.addEffect("haste", 40, { amplifier: 1, showParticles: false });
        }
      }

      // --- ARMOR PASSIVE BUFFS (AUTHENTIC WEEKLY CONTRACT & BOSS RELICS ONLY!) ---
      // Pechera Mítica Divina / Imperial -> Resistencia II (+ Regen I para Imperial)
      if (isAuthenticMythicRelic(player, chest)) {
        if (chestName.includes("Mítica") && (chestName.includes("Pechera") || chestName.includes("Guerra"))) {
          player.addEffect("resistance", 40, { amplifier: 1, showParticles: false });
        } else if (chestName.includes("Imperial")) {
          player.addEffect("resistance", 40, { amplifier: 1, showParticles: false });
          player.addEffect("regeneration", 40, { amplifier: 0, showParticles: false });
        }
      }

      // Polainas Miticas del Abismo -> Velocidad I + Resistencia I + Inmune a Oscuridad
      if (isAuthenticMythicRelic(player, legs) && legsName.includes("Abismo")) {
        player.addEffect("speed", 40, { amplifier: 0, showParticles: false });
        player.addEffect("resistance", 40, { amplifier: 0, showParticles: false });
        try { player.removeEffect("darkness"); } catch (e) {}
      }

      // Botas Míticas Divinas -> Velocidad II + Regeneración I
      if (isAuthenticMythicRelic(player, feet) && feetName.includes("Míticas") && (feetName.includes("Botas") || feetName.includes("Dimensionales"))) {
        player.addEffect("speed", 40, { amplifier: 1, showParticles: false });
        player.addEffect("regeneration", 40, { amplifier: 0, showParticles: false });
      }

      // Casco Mítico Divino -> Visión Nocturna + Gracia de Delfín
      if (isAuthenticMythicRelic(player, head) && headName.includes("Mítico") && (headName.includes("Casco") || headName.includes("Submarino"))) {
        player.addEffect("night_vision", 300, { amplifier: 0, showParticles: false });
        player.addEffect("dolphins_grace", 40, { amplifier: 1, showParticles: false });
      }

      // --- LA NIEBLA MOB BUFFS & VISUAL ATMOSPHERE (3 Stages) ---
      const nieblaStage = getNieblaStage();
      if (nieblaStage > 0) {
        // Apply official crimson Red Moon Fog (VillaEsmeralda_RP) with vanilla fallback
        if (!redMoonFogPlayers.has(player.id)) {
          applyRedMoonFog(player);
        }
        const isPhase2Plus = nieblaStage >= 2;
        const isStage3 = nieblaStage === 3;
        const speedAmp = isStage3 ? 2 : isPhase2Plus ? 1 : 0;   // Speed III / II / I
        const strengthAmp = isStage3 ? 1 : 0;                    // Strength II / I / I

        // Command Native Execution forces Minecraft C++ pathfinding engine to accelerate mobs!
        player.runCommandAsync(`effect @e[family=monster,r=40] speed 3 ${speedAmp} true`);
        player.runCommandAsync(`effect @e[family=monster,r=40] strength 3 ${strengthAmp} true`);
        if (isPhase2Plus) {
          player.runCommandAsync(`effect @e[family=monster,r=40] resistance 3 0 true`);
        }

        // Red Actionbar Status Banner right above hotbar (do not overwrite Boxing, Boss or Duel HUD)
        if (!isBoxingActive() && !isBossActive() && !isPlayerInActiveDuel(player.id)) {
          try {
            const actionText = isStage3
              ? "§4§l[TORMENTA FINAL] §c¡LLUVIA DE MONSTRUOS! §e(+4 Em + Doble XP)"
              : isPhase2Plus
                ? "§4§l[LA NIEBLA: FURIA MAXIMA] §c¡Peligro Extremo! §e(+3 Em + Doble XP)"
                : "§c§l[LA NIEBLA] §4¡Criaturas Veloces! §a(+1 Em Extra)";
            player.onScreenDisplay.setActionBar(actionText);
          } catch (e) {}
        }

        // Wide-area drifting crimson embers/spores around player (Option 1 atmosphere)
        try {
          const loc = player.location;
          const dim = player.dimension;
          for (let i = 0; i < 12; i++) {
            const rx = loc.x + (Math.random() - 0.5) * 16;
            const ry = loc.y + 0.5 + Math.random() * 6;
            const rz = loc.z + (Math.random() - 0.5) * 16;
            dim.spawnParticle("minecraft:redstone_ore_dust_particle", { x: rx, y: ry, z: rz });
          }
          const lavaCount = isStage3 ? 7 : 4;
          for (let i = 0; i < lavaCount; i++) {
            const lx = loc.x + (Math.random() - 0.5) * 14;
            const ly = loc.y + 0.5 + Math.random() * 5;
            const lz = loc.z + (Math.random() - 0.5) * 14;
            dim.spawnParticle("minecraft:lava_particle", { x: lx, y: ly, z: lz });
          }
          if (isPhase2Plus) {
            const flameCount = isStage3 ? 8 : 5;
            for (let i = 0; i < flameCount; i++) {
              const fx = loc.x + (Math.random() - 0.5) * 12;
              const fy = loc.y + 0.5 + Math.random() * 4;
              const fz = loc.z + (Math.random() - 0.5) * 12;
              dim.spawnParticle("minecraft:basic_flame_particle", { x: fx, y: fy, z: fz });
            }
          }
        } catch (e) {}
      } else if (redMoonFogPlayers.has(player.id)) {
        clearRedMoonFog(player);
      }

    } catch (e) {}
  }
}, 20);

// Dynamic 3-Stage Mob Surge Spawner, Storm & Ambient Audio during La Niebla
let eclipseSurgeTimerSec = 0;
let nieblaHeartbeatSec = 0;
let nieblaDarknessSec = 0;

system.runInterval(() => {
  try {
    const stage = getNieblaStage();
    if (stage > 0) {
      startNieblaMusic();
      startNieblaStorm();
      eclipseSurgeTimerSec++;
      const currentDay = world.getDay();

      // Automatic transition alert into Stage 2 (Furia Maxima)
      if (stage >= 2 && nieblaPhase2AlertedDay !== currentDay) {
        nieblaPhase2AlertedDay = currentDay;
        world.sendMessage(`\n§4§l[LA NIEBLA: FURIA MAXIMA]§r §c¡La tormenta se intensifica! Oleadas cada 16s, Velocidad II, Fuerza I y Resistencia I.\n`);
        for (const p of world.getAllPlayers()) {
          try {
            if (!p || !p.isValid()) continue;
            p.playSound("ambient.weather.thunder", { volume: 1.0, pitch: 0.7 });
            p.playSound("ambient.crimson_forest.mood", { volume: 0.9, pitch: 0.85 });
            p.runCommandAsync("camera @s fade time 0.25 0.3 1.0 color 190 0 0").catch(() => {});
          } catch (e) {}
        }
      }

      // Automatic transition alert into Stage 3 (Tormenta Final / Lluvia de Monstruos)
      if (stage === 3 && nieblaStage3AlertedDay !== currentDay) {
        nieblaStage3AlertedDay = currentDay;
        nieblaStage3WaveCount = 0;
        try {
          world.getDimension("overworld").runCommandAsync("weather thunder 600").catch(() => {});
        } catch (e) {}
        world.sendMessage(`\n§4§l[TORMENTA FINAL]§r §c¡La tormenta alcanza su punto critico! ¡Los monstruos caen del cielo encima de ti!\n`);
        for (const p of world.getAllPlayers()) {
          try {
            if (!p || !p.isValid()) continue;
            p.onScreenDisplay.setTitle("§4§l[TORMENTA FINAL]§r", {
              subtitle: "§c¡LLUVIA DE MONSTRUOS!",
              fadeInDuration: 5,
              stayDuration: 45,
              fadeOutDuration: 15
            });
            p.playSound("ambient.weather.thunder", { volume: 1.0, pitch: 0.65 });
            p.playSound("ambient.cave", { volume: 1.0, pitch: 0.75 });
            p.runCommandAsync("camera @s fade time 0.2 0.3 0.9 color 210 0 0").catch(() => {});
          } catch (e) {}
        }
      }

      // Escalating eerie cave / Nether ambient sounds (28s -> 20s -> 12s)
      const ambientIntervalSec = stage === 3 ? 12 : stage === 2 ? 20 : 28;
      nieblaAmbientTimerSec++;
      if (nieblaAmbientTimerSec >= ambientIntervalSec) {
        nieblaAmbientTimerSec = 0;
        const soundId = NIEBLA_AMBIENT_SOUNDS[Math.floor(Math.random() * NIEBLA_AMBIENT_SOUNDS.length)];
        for (const p of world.getAllPlayers()) {
          try {
            if (!p || !p.isValid()) continue;
            p.playSound(soundId, { volume: 0.7, pitch: 0.8 + Math.random() * 0.25 });
            if (stage === 3) {
              p.playSound("ambient.weather.thunder", { volume: 0.75, pitch: 0.75 + Math.random() * 0.2 });
            }
          } catch (e) {}
        }
      }

      // Warden Heartbeat (Stage 2: every 2s, Stage 3: every 1s) & Stage 3 mild darkness pulse
      if (stage >= 2) {
        nieblaHeartbeatSec++;
        const playBeat = stage === 3 || nieblaHeartbeatSec % 2 === 0;
        if (playBeat) {
          for (const p of world.getAllPlayers()) {
            try {
              if (!p || !p.isValid() || isPlayerIgnored(p)) continue;
              p.playSound("mob.warden.heartbeat", {
                volume: stage === 3 ? 1.0 : 0.85,
                pitch: stage === 3 ? 1.1 : 0.85
              });
            } catch (e) {}
          }
        }
      } else {
        nieblaHeartbeatSec = 0;
      }

      if (stage === 3) {
        nieblaDarknessSec++;
        if (nieblaDarknessSec >= 14) {
          nieblaDarknessSec = 0;
          for (const p of world.getAllPlayers()) {
            try {
              if (!p || !p.isValid() || isPlayerIgnored(p)) continue;
              p.addEffect("darkness", 80, { amplifier: 0, showParticles: false });
            } catch (e) {}
          }
        }
      } else {
        nieblaDarknessSec = 0;
      }

      // 3-Stage Escalating Surge Config (survivable, tense, dodge-and-return pacing)
      const cfg = stage === 3
        ? {
            interval: 11,
            numToSpawn: 3,
            minDist: 5,
            maxDist: 10,
            mobCap: 24,
            dropChance: 0.70,
            mobs: ["minecraft:zombie", "minecraft:skeleton", "minecraft:creeper", "minecraft:spider", "minecraft:husk", "minecraft:stray", "minecraft:witch"]
          }
        : stage === 2
          ? {
              interval: 16,
              numToSpawn: 2,
              minDist: 7,
              maxDist: 13,
              mobCap: 20,
              dropChance: 0.25,
              mobs: ["minecraft:zombie", "minecraft:skeleton", "minecraft:creeper", "minecraft:spider", "minecraft:husk", "minecraft:stray", "minecraft:witch"]
            }
          : {
              interval: 24,
              numToSpawn: 2,
              minDist: 9,
              maxDist: 15,
              mobCap: 16,
              dropChance: 0,
              mobs: ["minecraft:zombie", "minecraft:skeleton", "minecraft:creeper", "minecraft:spider", "minecraft:husk", "minecraft:stray"]
            };

      if (eclipseSurgeTimerSec >= cfg.interval) {
        eclipseSurgeTimerSec = 0;
        if (stage === 3) nieblaStage3WaveCount++;

        for (const player of world.getAllPlayers()) {
          try {
            if (isPlayerIgnored(player)) continue;
            const pos = player.location;
            const dim = player.dimension;

            // Smart mob cap per player to keep PebbleHost TPS rock-solid
            const nearbyMonsters = dim.getEntities({
              location: pos,
              maxDistance: 28,
              families: ["monster"]
            }).length;
            if (nearbyMonsters >= cfg.mobCap) continue;

            let spawnedAny = false;
            for (let i = 0; i < cfg.numToSpawn; i++) {
              let sx = 0;
              let sz = 0;
              let safeY = null;

              // Up to 4 placement attempts so slopes/snow/claims don't swallow spawns
              for (let attempt = 0; attempt < 4; attempt++) {
                const angle = Math.random() * Math.PI * 2;
                const dist = cfg.minDist + Math.random() * (cfg.maxDist - cfg.minDist);
                const tx = Math.floor(pos.x + Math.cos(angle) * dist);
                const tz = Math.floor(pos.z + Math.sin(angle) * dist);

                // Never spawn surge mobs inside protected Soul Lantern parcels
                if (getClaimAt(dim.id, tx, tz)) continue;

                const baseY = Math.floor(pos.y);
                for (let y = baseY + 6; y >= baseY - 6; y--) {
                  try {
                    const floor = dim.getBlock({ x: tx, y: y - 1, z: tz });
                    const feet = dim.getBlock({ x: tx, y: y, z: tz });
                    const head = dim.getBlock({ x: tx, y: y + 1, z: tz });
                    if (floor && !floor.isAir && !floor.isLiquid && feet && feet.isAir && head && head.isAir) {
                      sx = tx;
                      sz = tz;
                      safeY = y;
                      break;
                    }
                  } catch (e) {}
                }
                if (safeY !== null) break;
              }
              if (safeY === null) continue;

              const chosenMob = cfg.mobs[Math.floor(Math.random() * cfg.mobs.length)];
              let spawnY = safeY;
              let airDrop = false;

              // Monster Rain: drop from 4 blocks up with Slow Falling (no Creepers from the sky!)
              if (chosenMob !== "minecraft:creeper" && cfg.dropChance > 0 && Math.random() < cfg.dropChance) {
                try {
                  const above1 = dim.getBlock({ x: sx, y: safeY + 4, z: sz });
                  const above2 = dim.getBlock({ x: sx, y: safeY + 5, z: sz });
                  if (above1 && above1.isAir && above2 && above2.isAir) {
                    spawnY = safeY + 4;
                    airDrop = true;
                  }
                } catch (e) {}
              }

              const spawned = dim.spawnEntity(chosenMob, { x: sx + 0.5, y: spawnY, z: sz + 0.5 });
              spawned.addEffect("speed", 200, { amplifier: stage === 3 ? 2 : stage === 2 ? 1 : 0, showParticles: true });
              if (airDrop) {
                spawned.addEffect("slow_falling", 40, { amplifier: 0, showParticles: false });
                try {
                  for (let p = 0; p < 5; p++) {
                    dim.spawnParticle("minecraft:lava_particle", {
                      x: sx + 0.5 + (Math.random() - 0.5) * 0.8,
                      y: spawnY + 0.4 + Math.random() * 0.6,
                      z: sz + 0.5 + (Math.random() - 0.5) * 0.8
                    });
                  }
                } catch (e) {}
              }
              spawnedAny = true;
            }
            if (spawnedAny) {
              if (stage === 3) {
                player.playSound("ambient.weather.thunder", { volume: 0.45, pitch: 1.1 });
                if (nieblaStage3WaveCount % 3 === 1) {
                  player.sendMessage("§4[TORMENTA FINAL] §c¡Monstruos caen del cielo a tu alrededor!");
                }
              } else if (stage === 2) {
                player.sendMessage("§4[LA NIEBLA: FURIA MAXIMA] §c¡Una oleada furiosa emerge cerca de ti!");
              } else {
                player.sendMessage("§c[LA NIEBLA] §4¡Una oleada de criaturas acecha cerca de ti!");
              }
            }
          } catch (e) {}
        }
      }
    } else {
      eclipseSurgeTimerSec = 0;
      nieblaAmbientTimerSec = 0;
      nieblaStage3WaveCount = 0;
      nieblaHeartbeatSec = 0;
      nieblaDarknessSec = 0;
      stopNieblaMusic();
      stopNieblaStorm();
    }
  } catch (e) {}
}, 20);

// Periodic Chat Status Reminder, Urgent Kingdom Requests & Discord Summary (Every 2.5 min / 3000 ticks)
const DISCORD_SUMMARY_INTERVAL_MS = 2 * 24 * 60 * 60 * 1000; // Every 2 real days (48h)

system.runInterval(() => {
  try {
    checkAndAnnounceUrgentRequest(sendDiscordEvent);

    const nowMs = Date.now();
    const lastSummaryTs = Number(world.getDynamicProperty("last_discord_summary_ts") || 0);
    if (!lastSummaryTs) {
      world.setDynamicProperty("last_discord_summary_ts", nowMs);
    } else if (nowMs - lastSummaryTs >= DISCORD_SUMMARY_INTERVAL_MS) {
      world.setDynamicProperty("last_discord_summary_ts", nowMs);
      sendWeeklySummaryToDiscord();
    }

    const stage = getNieblaStage();
    if (stage > 0) {
      const statusText = stage === 3
        ? "§4[TORMENTA FINAL] ¡LLUVIA DE MONSTRUOS ACTIVA! Oleadas cada 7s muy cerca. (+4 Esmeraldas + 2x XP por baja)"
        : stage === 2
          ? "§4[LA NIEBLA: FURIA MAXIMA] ¡Mobs con Velocidad V, Fuerza IV y Resistencia! (+3 Esmeraldas + 2x XP por baja)"
          : "§c[LA NIEBLA] ¡Mobs con Velocidad III y Fuerza II activos! (+1 Esmeralda extra por baja)";
      world.sendMessage(`\n§c§l===========================================§r\n${statusText}\n§c===========================================§r\n`);
    }
  } catch (e) {}
}, 3000);

// ============================================================
// DYNAMIC NAMETAGS SYSTEM (Every 5 seconds / 100 ticks)
// Updates the nametag of #1 players with their highest title.
// ============================================================

const titleMap = new Map(); // playerId -> current title applied

system.runInterval(() => {
  try {
    const categories = [
      { objId: "PvPKills", title: "§4[Caballero Negro]§r ", priority: 5 },
      { objId: "MobsKilled", title: "§c[Cazador Leyenda]§r ", priority: 4 },
      { objId: "BloquesPicados", title: "§e[Maestro Minero]§r ", priority: 3 },
      { objId: "GranjaTotal", title: "§a[Maestro Granjero]§r ", priority: 2 },
      { objId: "BossesKilled", title: "§5[Matadrakos]§r ", priority: 1 }
    ];

    // Determine what title each player should have (highest priority wins)
    const playerTitles = new Map();

    for (const cat of categories) {
      const top = getTopPlayer(cat.objId);
      if (top && top.score > 0) {
        const existing = playerTitles.get(top.name);
        if (!existing || cat.priority > existing.priority) {
          playerTitles.set(top.name, { title: cat.title, priority: cat.priority });
        }
      }
    }

    // Apply or remove titles & track exploration
    for (const player of world.getAllPlayers()) {
      try {
        checkAndUpdateDailyQuests(player);

        // Track exploration distance (Daily Quest & Weekly Contract)
        const cfgE = getDailyQuestConfig(world.getDay()).explore;
        const px = Math.floor(player.location.x);
        const pz = Math.floor(player.location.z);
        const lastX = player.getDynamicProperty("last_loc_x") ?? px;
        const lastZ = player.getDynamicProperty("last_loc_z") ?? pz;

        const dist = Math.sqrt((px - lastX) * (px - lastX) + (pz - lastZ) * (pz - lastZ));
        if (dist > 1 && dist < 100) {
          // 1. Daily Quest Exploration
          if (!player.getDynamicProperty("q_explore_done")) {
            const currentExp = (player.getDynamicProperty("q_explore_cnt") ?? 0) + dist;
            player.setDynamicProperty("q_explore_cnt", currentExp);
            if (currentExp >= cfgE.target) {
              player.setDynamicProperty("q_explore_done", true);
              processQuestReward(player, `${cfgE.title} (${cfgE.desc})`, cfgE.em, cfgE.xp, "explore");
            }
          }

          // 2. Weekly Contract Exploration ("La Odisea Dimensional")
          checkAndUpdateWeeklyContract(player);
          const contractW = getWeeklyContractConfig(world.getDay());
          if (!player.getDynamicProperty("q_weekly_done") && contractW.typeCheck === "contract_explore") {
            const curW = (player.getDynamicProperty("q_weekly_cnt") ?? 0) + dist;
            player.setDynamicProperty("q_weekly_cnt", curW);
            if (curW >= contractW.target) {
              processWeeklyContractReward(player, contractW);
            }
          }
        }
        player.setDynamicProperty("last_loc_x", px);
        player.setDynamicProperty("last_loc_z", pz);

        const titleInfo = playerTitles.get(player.name);
        const mobs = getScore(player, "MobsKilled");
        const bloques = getScore(player, "BloquesPicados");
        const pvp = getScore(player, "PvPKills");

        if (mobs < 1000 && player.hasTag("tag_asesino_serie")) {
          player.removeTag("tag_asesino_serie");
          try { player.setDynamicProperty("reward_1000mobs", false); } catch (e) {}
        }
        if (bloques < 5000 && player.hasTag("tag_leyenda_minera")) {
          player.removeTag("tag_leyenda_minera");
          try { player.setDynamicProperty("reward_5000bloques", false); } catch (e) {}
        }
        if (pvp < 50 && player.hasTag("tag_rey_guerra")) {
          player.removeTag("tag_rey_guerra");
          try { player.setDynamicProperty("reward_50pvp", false); } catch (e) {}
        }

        const citizenRank = getCitizenRank(player);
        const equippedTitle = player.getDynamicProperty("active_equipped_title");
        let rankingTitle = "";

        if (equippedTitle === "matadrakos" && (player.hasTag("tag_matadrakos") || player.getDynamicProperty("custom_ach_matadrakos"))) {
          rankingTitle = "§d[Matadrakos]§r ";
        } else if (equippedTitle === "dios_wither" && (player.hasTag("tag_dios_wither") || player.getDynamicProperty("custom_ach_dios_wither"))) {
          rankingTitle = "§5[Dios Wither]§r ";
        } else if (equippedTitle === "rey_poseidon" && (player.hasTag("tag_rey_poseidon") || player.getDynamicProperty("custom_ach_rey_poseidon"))) {
          rankingTitle = "§b[Rey Poseidon]§r ";
        } else if (equippedTitle === "contratista_real" && (player.hasTag("tag_contratista_real") || player.getDynamicProperty("custom_ach_contratista_real"))) {
          rankingTitle = "§c[Contratista Real]§r ";
        } else if (equippedTitle === "leyenda_minera" && player.hasTag("tag_leyenda_minera")) {
          rankingTitle = "§e[Leyenda Minera]§r ";
        } else if (equippedTitle === "lider_granjero" && player.hasTag("tag_lider_granjero")) {
          rankingTitle = "§a[Líder Granjero]§r ";
        } else if (equippedTitle === "rey_guerra" && player.hasTag("tag_rey_guerra")) {
          rankingTitle = "§c[Rey de la Guerra]§r ";
        } else if (equippedTitle === "asesino_serie" && (player.hasTag("tag_asesino_serie") || mobs >= 1000)) {
          rankingTitle = "§6[Asesino en Serie]§r ";
        } else if (equippedTitle === "campeon_boxeo" && player.hasTag("tag_campeon_boxeo")) {
          rankingTitle = "§6[Campeon de Boxeo]§r ";
        } else if (equippedTitle === "cazador_pascua" && player.hasTag("tag_cazador_pascua")) {
          rankingTitle = "§a[Cazador de Pascua]§r ";
        } else if (equippedTitle === "explorador_real" && player.hasTag("tag_explorador_real")) {
          rankingTitle = "§b[Explorador Real]§r ";
        } else if (equippedTitle === "cazador_carmesi" && player.hasTag("tag_cazador_carmesi")) {
          rankingTitle = "§4[Cazador Carmesi]§r ";
        } else if (equippedTitle === "verdugo_abismo" && player.hasTag("tag_verdugo_abismo")) {
          rankingTitle = "§5[Verdugo del Abismo]§r ";
        } else if (equippedTitle === "verdugo_imperial" && player.hasTag("tag_verdugo_imperial")) {
          rankingTitle = "§a[Verdugo Imperial]§r ";
        } else if (equippedTitle === "bebedor_pro" && (player.hasTag("tag_bebedor_pro") || player.getDynamicProperty("custom_ach_bebedor_pro"))) {
          rankingTitle = "§e[Bebedor Profesional]§r ";
        } else if (!equippedTitle) {
          // Fallback to highest unlocked title hierarchy
          if (player.hasTag("tag_asesino_serie") && mobs >= 1000) rankingTitle = "§6[Asesino en Serie]§r ";
          else if (titleInfo) rankingTitle = titleInfo.title;
          else if (player.hasTag("tag_verdugo_imperial")) rankingTitle = "§a[Verdugo Imperial]§r ";
          else if (player.hasTag("tag_verdugo_abismo")) rankingTitle = "§5[Verdugo del Abismo]§r ";
          else if (player.hasTag("tag_cazador_carmesi")) rankingTitle = "§4[Cazador Carmesi]§r ";
          else if (player.hasTag("tag_contratista_real")) rankingTitle = "§c[Contratista Real]§r ";
          else if (player.hasTag("tag_lider_granjero")) rankingTitle = "§a[Líder Granjero]§r ";
          else if (player.hasTag("tag_rey_poseidon")) rankingTitle = "§b[Rey Poseidon]§r ";
          else if (player.hasTag("tag_dios_wither")) rankingTitle = "§5[Dios Wither]§r ";
          else if (player.hasTag("tag_matadrakos")) rankingTitle = "§d[Matadrakos]§r ";
          else if (player.hasTag("tag_rey_guerra")) rankingTitle = "§c[Rey de la Guerra]§r ";
          else if (player.hasTag("tag_leyenda_minera")) rankingTitle = "§e[Leyenda Minera]§r ";
          else if (player.hasTag("tag_campeon_boxeo")) rankingTitle = "§6[Campeon de Boxeo]§r ";
          else if (player.hasTag("tag_cazador_pascua")) rankingTitle = "§a[Cazador de Pascua]§r ";
          else if (player.hasTag("tag_explorador_real")) rankingTitle = "§b[Explorador Real]§r ";
          else if (player.hasTag("tag_bebedor_pro")) rankingTitle = "§e[Bebedor Profesional]§r ";
          else if (player.hasTag("leyenda_500")) rankingTitle = "§b[Leyenda]§r ";
        }

        let tempTitle = "";
        if (player.hasTag("tag_lechero")) {
          tempTitle = "§a[Lechero]§r ";
        } else if (player.hasTag("tag_pajizo")) {
          tempTitle = "§e[Pajizo]§r ";
        }
        if (player.hasTag("tag_borracho")) {
          tempTitle = "§4[Borracho]§r " + tempTitle;
        }

        const newTag = `${citizenRank}${tempTitle}${rankingTitle}${player.name}`;
        
        if (player.nameTag !== newTag) {
          player.nameTag = newTag;
        }
      } catch (e) {}
    }
  } catch (e) {}
}, 100);

// ============================================================
// PERIODIC RANKINGS BROADCAST (Every 6 real hours)
// ============================================================

const RANKING_INTERVAL_MS = 6 * 60 * 60 * 1000;

system.runInterval(() => {
  try {
    const now = Date.now();
    const lastTs = Number(world.getDynamicProperty("villa_ranking_last_ts")) || 0;
    if (!lastTs) {
      world.setDynamicProperty("villa_ranking_last_ts", now);
      return;
    }
    if (now - lastTs < RANKING_INTERVAL_MS) return;
    if (world.getAllPlayers().length === 0) return;
    world.setDynamicProperty("villa_ranking_last_ts", now);

    const pvpTop = getTopPlayer("PvPKills");
    const mobsTop = getTopPlayer("MobsKilled");
    const blocksTop = getTopPlayer("BloquesPicados");

    let lines = `§r\n§l§6[RANKING OFICIAL DE VILLA ESMERALDA]§r\n`;

    if (pvpTop && pvpTop.score > 0) {
      lines += `  §fLider PvP:§r ${pvpTop.name} §8(${pvpTop.score} bajas)\n`;
    }
    if (mobsTop && mobsTop.score > 0) {
      lines += `  §fLider Mobs:§r ${mobsTop.name} §8(${mobsTop.score} eliminados)\n`;
    }
    if (blocksTop && blocksTop.score > 0) {
      lines += `  §fLider Mineria:§r ${blocksTop.name} §8(${blocksTop.score} bloques)\n`;
    }

    lines += `§7Consulta tus marcas completas con el Escribano Real.\n`;

    world.sendMessage(lines);
  } catch (e) {}
}, 6000);

// ============================================================
// ACOUSTIC ENTRANCE + WAIT MUSIC (LOOPING)
// 5x5x5 radius around NPC (X: 1453, Y: 73, Z: -1021)
// Replays "Wait" automatically while the player stays inside.
// Uses /music command to override ambient game music.
// ============================================================

system.runInterval(() => {
  try {
    for (const player of world.getAllPlayers()) {
      try {
        const { x, y, z } = player.location;
        const inside = (x >= 1448 && x <= 1458 && y >= 70 && y <= 78 && z >= -1026 && z <= -1016);

        if (inside && !playersInOffice.has(player.id)) {
          // ENTERED
          playersInOffice.add(player.id);

          // Entrance sounds
          system.runTimeout(() => {
            try {
              if (!player.isValid()) return;
              player.playSound("item.book.page_turn", { volume: 1.0, pitch: 0.9 });
              player.playSound("beacon.activate", { volume: 0.6, pitch: 1.5 });
            } catch (e) {}
          }, 5);

          // Play Wait immediately via /music to override game ambient music and loop
          system.runTimeout(() => {
            try {
              if (!player.isValid()) return;
              player.runCommandAsync("music play record.wait 0.5 1.0 loop");
            } catch (e) {}
          }, 30);

        } else if (!inside && playersInOffice.has(player.id)) {
          // EXITED: stop music
          playersInOffice.delete(player.id);
          try {
            player.runCommandAsync("music stop 2.0");
          } catch (e) {}
        }
      } catch (e) {}
    }
  } catch (e) {}
}, 10);

// ============================================================
// CUSTOM ACHIEVEMENTS (Items & Inventory)
// ============================================================

// Drinking Milk ("Lechero")
world.afterEvents.itemCompleteUse.subscribe((event) => {
  try {
    if (event.itemStack?.typeId === "minecraft:milk_bucket") {
      grantCustomAchievement(event.source, "lechero", "Lechero");
      event.source.addTag("tag_lechero");
    }
  } catch (e) {}
});

// Fishing ("Coporero")
world.afterEvents.itemUse.subscribe((event) => {
  try {
    if (event.itemStack?.typeId === "minecraft:fishing_rod") {
      grantCustomAchievement(event.source, "coporero", "Coporero");
    }
  } catch (e) {}
});

// Periodic Inventory & Position Check (Every 2 seconds / 40 ticks)
system.runInterval(() => {
  try {
    for (const player of world.getAllPlayers()) {
      try {
        // --- 1. Position Check (Aventurero: 20k blocks from spawn) ---
        if (!player.getDynamicProperty("custom_ach_aventurero")) {
          const { x, z } = player.location;
          const distance = Math.sqrt(x * x + z * z);
          if (distance >= 20000) {
            grantCustomAchievement(player, "aventurero", "Aventurero");
          }
        }

        // --- 2. Inventory Check (Skip 36-slot scan once all 4 achievements are unlocked) ---
        const needsInvScan =
          !player.getDynamicProperty("custom_ach_dios_palos") ||
          !player.getDynamicProperty("custom_ach_rey_paja") ||
          !player.getDynamicProperty("custom_ach_pecho_duro") ||
          !player.getDynamicProperty("custom_ach_canoero");

        if (needsInvScan) {
          const invComp = player.getComponent("inventory");
          if (invComp && invComp.container) {
            const inv = invComp.container;
            const boatTypes = [
              "minecraft:oak_boat", "minecraft:spruce_boat", "minecraft:birch_boat", "minecraft:jungle_boat",
              "minecraft:acacia_boat", "minecraft:dark_oak_boat", "minecraft:mangrove_boat", "minecraft:cherry_boat",
              "minecraft:bamboo_raft", "minecraft:oak_chest_boat", "minecraft:spruce_chest_boat", "minecraft:birch_chest_boat",
              "minecraft:jungle_chest_boat", "minecraft:acacia_chest_boat", "minecraft:dark_oak_chest_boat",
              "minecraft:mangrove_chest_boat", "minecraft:cherry_chest_boat", "minecraft:bamboo_chest_raft"
            ];

            let stickCount = 0;
            let hasHay = false;
            let hasNetheriteChest = false;
            let hasBoat = false;

            for (let i = 0; i < inv.size; i++) {
              const item = inv.getItem(i);
              if (item) {
                if (item.typeId === "minecraft:stick") stickCount += item.amount;
                else if (item.typeId === "minecraft:hay_block") hasHay = true;
                else if (item.typeId === "minecraft:netherite_chestplate") hasNetheriteChest = true;
                else if (boatTypes.includes(item.typeId)) hasBoat = true;
              }
            }

            if (stickCount >= 64) grantCustomAchievement(player, "dios_palos", "Dios de los palos");
            if (hasHay) {
              grantCustomAchievement(player, "rey_paja", "El rey de la paja");
              if (!player.hasTag("tag_pajizo")) {
                player.addTag("tag_pajizo");
                player.runCommandAsync("give @s milk_bucket 1");
              }
            }
            if (hasNetheriteChest) grantCustomAchievement(player, "pecho_duro", "Pecho duro");
            if (hasBoat) grantCustomAchievement(player, "canoero", "Canoero");
          }
        }

        // Líder Granjero Élite Achievement (5,000 Cultivos o 5,000 Troncos)
        const totCrops = player.getDynamicProperty("total_crops_harvested") ?? 0;
        const totLogs = player.getDynamicProperty("total_logs_felled") ?? 0;
        if ((totCrops >= 5000 || totLogs >= 5000) && !player.getDynamicProperty("reward_lider_granjero")) {
          player.setDynamicProperty("reward_lider_granjero", true);
          player.addTag("tag_lider_granjero");
          grantCustomAchievement(player, "lider_granjero", "Líder Granjero");
          world.sendMessage(`\n§a§l[LOGRO DESBLOQUEADO]§r\n§f${player.name} §7ha conseguido: §eLíder Granjero §7(5,000 Cultivos o 5,000 Troncos) y recibe el Kit Supremo Granjero de Netherite y 4 Libros Encantados!\n`);
          for (const p of world.getAllPlayers()) {
            try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
          }
          player.runCommandAsync("xp 200L @s");
          player.runCommandAsync("give @s emerald_block 64");
          player.runCommandAsync("give @s netherite_ingot 1");
          givePreEnchantedItem(player, "minecraft:netherite_hoe", [{id:"efficiency",level:5},{id:"fortune",level:3},{id:"unbreaking",level:3},{id:"mending",level:1}], "§aAzada del Líder Granjero§r");
          givePreEnchantedItem(player, "minecraft:netherite_axe", [{id:"efficiency",level:5},{id:"sharpness",level:5},{id:"unbreaking",level:3},{id:"mending",level:1}], "§aHacha del Líder Granjero§r");
        }
      } catch (e) {}
    }
  } catch (e) {}
}, 100);

// ============================================================
// AUTOMATED DROWNED SPAWNER (Island Cell: X: 1553, Y: 49, Z: -995)
// Spawns Drowned underwater around the island when a player is near.
// Maintains a cap of 8 Drowned to ensure zero server lag.
// ============================================================

system.runInterval(() => {
  try {
    const dim = world.getDimension("overworld");
    const islandLoc = { x: 1553, y: 49, z: -995 };
    
    // Check if any player is within 35 blocks of the island
    let playerNear = false;
    for (const player of world.getAllPlayers()) {
      if (player.isValid()) {
        const dx = player.location.x - islandLoc.x;
        const dy = player.location.y - islandLoc.y;
        const dz = player.location.z - islandLoc.z;
        if (dx * dx + dy * dy + dz * dz <= 1225) { // 35 blocks radius
          playerNear = true;
          break;
        }
      }
    }

    if (!playerNear) return;

    // Count existing drowned around the island (25 block radius)
    const drownedEntities = dim.getEntities({
      type: "minecraft:drowned",
      location: islandLoc,
      maxDistance: 25
    });

    if (drownedEntities.length < 8) {
      // Spawn a new Drowned at random position around underwater floor (Y: 49)
      const offsetX = Math.floor((Math.random() - 0.5) * 16);
      const offsetZ = Math.floor((Math.random() - 0.5) * 16);
      const spawnX = islandLoc.x + offsetX;
      const spawnY = islandLoc.y;
      const spawnZ = islandLoc.z + offsetZ;

      try {
        dim.spawnEntity("minecraft:drowned", { x: spawnX, y: spawnY, z: spawnZ });
      } catch (e) {}
    }
  } catch (e) {}
}, 100);

// ============================================================
// AUTOMATED PRISON & ANTI-SABOTAGE SYSTEM (v36.4.0)
// Cell: X: 1553, Y: 69, Z: -992 | Stone: X: 1551, Y: 67, Z: -992
// Spawn Exit: X: 1593, Y: 64, Z: -1164
// ============================================================

const PRISON_CONFIG = {
  cellLoc: { x: 1553, y: 69, z: -992 },
  stoneLoc: { x: 1551, y: 67, z: -992 },
  releaseLoc: { x: 1593, y: 64, z: -1164 },
  levels: {
    preso_nivel1: { item: "minecraft:iron_pickaxe", name: "Hierro (250 usos)", enchants: [{ id: "silk_touch", level: 1 }] },
    preso_nivel2: { item: "minecraft:iron_pickaxe", name: "Hierro Irrompible (750 usos)", enchants: [{ id: "silk_touch", level: 1 }, { id: "unbreaking", level: 3 }] },
    preso_nivel3: { item: "minecraft:diamond_pickaxe", name: "Diamante (1,561 usos)", enchants: [{ id: "silk_touch", level: 1 }] },
    preso_nivel4: { item: "minecraft:netherite_pickaxe", name: "Netherite (2,031 usos)", enchants: [{ id: "silk_touch", level: 1 }] },
    preso_nivel5: { item: "minecraft:diamond_pickaxe", name: "Diamante Irrompible (4,683 usos)", enchants: [{ id: "silk_touch", level: 1 }, { id: "unbreaking", level: 3 }] },
    preso_nivel6: { item: "minecraft:netherite_pickaxe", name: "Netherite Irrompible (6,093 usos)", enchants: [{ id: "silk_touch", level: 1 }, { id: "unbreaking", level: 3 }] }
  }
};

// Protect Lava Generator Column at X: 1551, Z: -992 (Y: 67..72):
// If a prisoner attempts to place a block into the generator column (including Y: 71), restore lava & regenerate pickaxe!
world.afterEvents.playerPlaceBlock.subscribe((event) => {
  try {
    const { player, block } = event;
    if (!player || !block) return;

    // Daily Quest Check (Farming - Planting Saplings)
    const placedId = block.typeId;
    if (!isPlayerIgnored(player) && (placedId.includes("sapling") || placedId.includes("propagule"))) {
      checkAndUpdateDailyQuests(player);
      const cfgF = getDailyQuestConfig(world.getDay()).farm;
      if (!player.getDynamicProperty("q_farm_done")) {
        if (cfgF.typeCheck === "sapling_plant") {
          const currentFarm = (player.getDynamicProperty("q_farm_cnt") ?? 0) + 1;
          player.setDynamicProperty("q_farm_cnt", currentFarm);
          if (currentFarm >= cfgF.target) {
            player.setDynamicProperty("q_farm_done", true);
            processQuestReward(player, `${cfgF.title} (${cfgF.desc})`, cfgF.em, cfgF.xp, "farm");
          }
        }
      }
    }
    
    let activeLevelTag = null;
    for (const tag of Object.keys(PRISON_CONFIG.levels)) {
      if (player.hasTag(tag)) {
        activeLevelTag = tag;
        break;
      }
    }

    if (activeLevelTag) {
      const bx = block.location.x;
      const by = block.location.y;
      const bz = block.location.z;

      // Check if block was placed in the generator column at X: 1551, Z: -992 (Y: 67 to 72)
      if (bx === 1551 && bz === -992 && by >= 67 && by <= 72) {
        // Restore Lava stream
        try {
          block.setPermutation(BlockPermutation.resolve("minecraft:lava"));
        } catch (e) {}

        // Regenerate pickaxe as penalty for attempting to sabotage lava!
        const inv = player.getComponent("inventory")?.container;
        if (inv) {
          inv.clearAll();
          const lvlCfg = PRISON_CONFIG.levels[activeLevelTag];
          const item = new ItemStack(lvlCfg.item, 1);
          const enchantComp = item.getComponent("minecraft:enchantable");
          if (enchantComp) {
            for (const enc of lvlCfg.enchants) {
              try {
                enchantComp.addEnchantment({ type: new EnchantmentType(enc.id), level: enc.level });
              } catch (err) {}
            }
          }
          inv.addItem(item);
        }

        player.sendMessage(`\n§c§l[SANCION POR SABOTAJE]§r\n§f¡Has intentado tapar la lava del generador! Tu pico ha sido regenerado a nuevo como castigo.\n`);
        try { player.playSound("ambient.weather.thunder", { volume: 0.8, pitch: 1.0 }); } catch (e) {}
      }
    }
  } catch (e) {}
});

const pendingArrests = new Set();

// 3. Prisoner Automation Loop (Runs every 1 second / 20 ticks)
system.runInterval(() => {
  try {
    const dim = world.getDimension("overworld");

    for (const player of world.getAllPlayers()) {
      try {
        if (!player || !player.isValid()) continue;

        let activeLevelTag = null;
        for (const tag of Object.keys(PRISON_CONFIG.levels)) {
          if (player.hasTag(tag)) {
            activeLevelTag = tag;
            break;
          }
        }

        if (activeLevelTag) {
          const isJailed = player.getDynamicProperty("jailed_active");

          // A. INITIATE ARREST (10s Warning)
          if (!isJailed && !pendingArrests.has(player.id)) {
            pendingArrests.add(player.id);

            try {
              player.onScreenDisplay.setTitle("§c§lARRESTO INMINENTE");
              player.onScreenDisplay.updateSubtitle("§fGuarda tus cosas. En 10s iras a la Celda.");
            } catch (e) {}

            player.sendMessage(`\n§c§l[ADVERTENCIA DE PRISION]§r\n§fTienes 10 segundos para guardar tus objetos en un cofre. Seras trasladado a la Celda de la Isla y tu inventario sera limpiado.\n`);
            try { player.playSound("ambient.weather.thunder", { volume: 0.8, pitch: 1.0 }); } catch (e) {}

            system.runTimeout(() => {
              try {
                if (!player || !player.isValid()) return;
                pendingArrests.delete(player.id);

                player.setDynamicProperty("jailed_active", true);
                player.addTag("ignorar_escribano");

                // Native Inventory Clear
                const inv = player.getComponent("inventory")?.container;
                if (inv) {
                  inv.clearAll();
                }

                // Native SpawnPoint & Teleport
                try {
                  player.setSpawnPoint({ dimension: dim, location: PRISON_CONFIG.cellLoc });
                } catch (e) {}

                try {
                  player.teleport(PRISON_CONFIG.cellLoc);
                } catch (e) {}

                // Give assigned Silk Touch Pickaxe
                const lvlCfg = PRISON_CONFIG.levels[activeLevelTag];
                if (inv) {
                  const item = new ItemStack(lvlCfg.item, 1);
                  const enchantComp = item.getComponent("minecraft:enchantable");
                  if (enchantComp) {
                    for (const enc of lvlCfg.enchants) {
                      try {
                        enchantComp.addEnchantment({ type: new EnchantmentType(enc.id), level: enc.level });
                      } catch (err) {}
                    }
                  }
                  inv.addItem(item);
                }

                world.sendMessage(`\n§c§l[PRISIONERO ENTRANDO A CELDA]§r\n§f${player.name} §7ha sido ingresado a la Celda de la Isla con condena §e${lvlCfg.name}§7!\n`);
              } catch (e) {
                pendingArrests.delete(player.id);
              }
            }, 200); // 10 seconds delay
          }

          // B. ACTIVE PRISONER MAINTENANCE
          if (isJailed && !pendingArrests.has(player.id)) {
            // Anti-Escape Position Tether (Keep inside cell)
            const dx = player.location.x - PRISON_CONFIG.cellLoc.x;
            const dz = player.location.z - PRISON_CONFIG.cellLoc.z;
            if (dx * dx + dz * dz > 225) {
              try { player.teleport(PRISON_CONFIG.cellLoc); } catch (e) {}
            }

            // Floor Item Cleaner (Destroys loose items lying around cell floor)
            try {
              dim.runCommandAsync(`kill @e[type=item,x=1553,y=69,z=-992,r=10]`);
            } catch (e) {}

            // Check if Pickaxe is Broken
            const inv = player.getComponent("inventory")?.container;
            let hasPick = false;
            if (inv) {
              for (let i = 0; i < inv.size; i++) {
                const item = inv.getItem(i);
                if (item && item.typeId.includes("pickaxe")) {
                  hasPick = true;
                  break;
                }
              }
            }

            // C. AUTOMATIC RELEASE UPON PICKAXE BREAK
            if (!hasPick && !player.getDynamicProperty("jail_rewarding")) {
              player.setDynamicProperty("jail_rewarding", true);

              // Restore Spawn Point to Spawn Plaza
              try {
                player.setSpawnPoint({ dimension: dim, location: PRISON_CONFIG.releaseLoc });
              } catch (e) {}

              // Remove Prison Tags & States
              for (const tag of Object.keys(PRISON_CONFIG.levels)) {
                player.removeTag(tag);
              }
              player.removeTag("ignorar_escribano");
              player.setDynamicProperty("jailed_active", false);
              player.setDynamicProperty("jail_rewarding", false);

              // Native Teleport to Spawn Exit
              try {
                player.teleport(PRISON_CONFIG.releaseLoc);
              } catch (e) {}

              world.sendMessage(`\n§a§l[CONDENA CUMPLIDA]§r\n§f${player.name} §7ha terminado de romper su pico en la Celda de la Isla y ha sido liberado en el Spawn!\n`);
              for (const p of world.getAllPlayers()) {
                try { p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
              }
              // Auto-send mined Prison stone & cobblestone straight to the Vault
              transferPrisonStoneToVaultAsync(null, sendDiscordEvent).catch(() => {});
            }
          }
        }
      } catch (e) {}
    }
  } catch (e) {}
}, 20);

// ============================================================
// INTERACTIVE TITLE SELECTION MENU (CLOCK / RELOJ ITEM USE)
// Opens a personalized HUD menu listing ONLY unlocked titles
// ============================================================

function openTitleMenu(player) {
  try {
    if (!player || !player.isValid()) return;

    const availableTitles = [];

    if (player.hasTag("tag_matadrakos") || player.getDynamicProperty("custom_ach_matadrakos")) {
      availableTitles.push({ id: "matadrakos", name: "§d[Matadrakos]§r" });
    }
    if (player.hasTag("tag_dios_wither") || player.getDynamicProperty("custom_ach_dios_wither")) {
      availableTitles.push({ id: "dios_wither", name: "§5[Dios Wither]§r" });
    }
    if (player.hasTag("tag_rey_poseidon") || player.getDynamicProperty("custom_ach_rey_poseidon")) {
      availableTitles.push({ id: "rey_poseidon", name: "§b[Rey Poseidon]§r" });
    }
    if (player.hasTag("tag_contratista_real") || player.getDynamicProperty("custom_ach_contratista_real")) {
      availableTitles.push({ id: "contratista_real", name: "§c[Contratista Real]§r" });
    }
    if (player.hasTag("tag_leyenda_minera")) {
      availableTitles.push({ id: "leyenda_minera", name: "§e[Leyenda Minera]§r" });
    }
    if (player.hasTag("tag_lider_granjero")) {
      availableTitles.push({ id: "lider_granjero", name: "§a[Líder Granjero]§r" });
    }
    if (player.hasTag("tag_rey_guerra")) {
      availableTitles.push({ id: "rey_guerra", name: "§c[Rey de la Guerra]§r" });
    }
    if (player.hasTag("tag_asesino_serie") || player.getDynamicProperty("custom_ach_asesino_serie")) {
      availableTitles.push({ id: "asesino_serie", name: "§6[Asesino en Serie]§r" });
    }
    if (player.hasTag("tag_campeon_boxeo")) {
      availableTitles.push({ id: "campeon_boxeo", name: "§6[Campeon de Boxeo]§r" });
    }
    if (player.hasTag("tag_cazador_pascua")) {
      availableTitles.push({ id: "cazador_pascua", name: "§a[Cazador de Pascua]§r" });
    }
    if (player.hasTag("tag_explorador_real")) {
      availableTitles.push({ id: "explorador_real", name: "§b[Explorador Real]§r" });
    }
    if (player.hasTag("tag_cazador_carmesi")) {
      availableTitles.push({ id: "cazador_carmesi", name: "§4[Cazador Carmesi]§r" });
    }
    if (player.hasTag("tag_verdugo_abismo")) {
      availableTitles.push({ id: "verdugo_abismo", name: "§5[Verdugo del Abismo]§r" });
    }
    if (player.hasTag("tag_verdugo_imperial")) {
      availableTitles.push({ id: "verdugo_imperial", name: "§a[Verdugo Imperial]§r" });
    }
    if (player.hasTag("tag_bebedor_pro") || player.getDynamicProperty("custom_ach_bebedor_pro")) {
      availableTitles.push({ id: "bebedor_pro", name: "§e[Bebedor Profesional]§r" });
    }

    const form = new ActionFormData();
    form.title("§6[SELECTOR DE TITULOS]§r");

    if (availableTitles.length === 0) {
      form.body("§cNo has desbloqueado ningun titulo especial todavia.\n\n§7¡Derrota Jefes o completa Contratos Semanales para conseguir titulos!");
      form.button("§c[Cerrar]§r");
      form.show(player);
      return;
    }

    form.body("§fSelecciona el titulo que deseas lucir sobre tu cabeza:");

    for (const t of availableTitles) {
      form.button(`Equipar ${t.name}`);
    }
    form.button("§c[Quitar Titulo Actual]§r");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;

      if (res.selection < availableTitles.length) {
        const selected = availableTitles[res.selection];
        player.setDynamicProperty("active_equipped_title", selected.id);
        player.sendMessage(`§a[ESCRIBANO] ¡Has equipado el titulo ${selected.name}!`);
        try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
      } else {
        player.setDynamicProperty("active_equipped_title", null);
        player.sendMessage("§a[ESCRIBANO] Has quitado tu titulo personalizado.");
        try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
      }
    }).catch(() => {});
  } catch (e) {}
}

world.beforeEvents.itemUse.subscribe((event) => {
  try {
    const { itemStack, source } = event;
    if (!source || source.typeId !== "minecraft:player") return;

    if (itemStack.typeId === "minecraft:clock") {
      if (isClockSuppressed(source.id)) return;
      system.run(() => {
        if (isClockSuppressed(source.id)) return;
        openClockMainMenu(source);
      });
    }
  } catch (e) {}
});

// ============================================================
// UNIFIED CLOCK HUD MENU (RELOJ / MINECRAFT:CLOCK)
// Opens Main Menu -> Titles Selector or Land Claims Manager
// ============================================================

function jailPlayerFromHub(admin, target, levelTag) {
  try {
    if (!target || !target.isValid()) return;
    for (const tag of Object.keys(PRISON_CONFIG.levels)) {
      target.removeTag(tag);
    }
    target.addTag(levelTag);
    if (admin && admin.isValid()) {
      admin.sendMessage(`§e[PRISION] Se asigno ${levelTag} a ${target.name}.`);
    }
    sendDiscordEvent("staff", "Jugador Enviado a Prision", `Admin: **${admin?.name || "Consola"}**\nRecluso: **${target.name}**\nNivel: ${levelTag}`, 15158332);
  } catch (e) {}
}

function releasePlayerFromHub(admin, target) {
  try {
    if (!target || !target.isValid()) return;
    for (const tag of Object.keys(PRISON_CONFIG.levels)) {
      target.removeTag(tag);
    }
    target.removeTag("ignorar_escribano");
    target.setDynamicProperty("jailed_active", false);
    target.setDynamicProperty("jail_rewarding", false);
    try {
      const dim = world.getDimension("overworld");
      target.setSpawnPoint({ dimension: dim, location: PRISON_CONFIG.releaseLoc });
      target.teleport(PRISON_CONFIG.releaseLoc);
    } catch (e) {}
    target.sendMessage("§a[PRISION] Has sido liberado por administracion.");
    if (admin && admin.isValid()) {
      admin.sendMessage(`§a[PRISION] ${target.name} ha sido liberado.`);
    }
  } catch (e) {}
}

function openClockMainMenu(player) {
  try {
    if (!player || !player.isValid()) return;

    const statusBadge = getPlaytimeStatusBadge(player.name);
    const isAdmin = canManageVip(player);
    const canDisco = isAdmin || isDiscoManager(player);
    const afkOn = player.hasTag("ignorar_escribano") || player.hasTag("ignorar_sistema") || player.hasTag("ignorar_escribano_temp");
    const airdropLive = Boolean(getAirdropState());
    const bossLive = isBossActive();
    const pollLive = isPollOpen();
    const duelPending = hasPendingInvite(player.id);
    const curSeason = getActiveSeason();

    const form = new ActionFormData();
    form.title("§6[MENU PRINCIPAL DE LA VILLA]§r");
    form.body(`§fHola, §e${player.name}§f!\n${statusBadge}\n§7Elige una categoria:`);

    const actions = [];
    const addBtn = (label, icon, key) => {
      form.button(label, icon);
      actions.push(key);
    };

    // Live alerts shown at top ONLY when active
    if (isBoxingBettingOpen()) addBtn("§6[APUESTAS DE BOXEO!]", "textures/items/emerald", "bets");
    if (duelPending) addBtn("§e[RETO DE DUELO PENDIENTE!]", "textures/items/iron_sword", "duel");
    if (pollLive) addBtn("§e[Votacion ACTIVA!]", "textures/items/book_writable", "voting");
    if (airdropLive) addBtn("§e[Airdrop: ACTIVO!]", "textures/items/compass_item", "airdrop");
    if (bossLive) addBtn("§4[ALTAR DE JEFES: ACTIVO!]", "textures/items/nether_star", "bosses");
    if (hasActiveCommunityAuction()) addBtn("§6[Subasta Comunitaria ACTIVA!]", "textures/items/gold_ingot", "comm_auctions");

    // 5 clean categories (+ Admin for admins)
    addBtn("§b[Mi Cuenta y Progreso]", "textures/items/paper", "cat_account");
    addBtn("§a[Parcelas y Comercio]", "textures/items/gold_ingot", "cat_commerce");
    addBtn("§c[Eventos y Combate]", "textures/items/iron_sword", "cat_events");
    addBtn(canDisco ? "§d[Musica y Discoteca]" : "§d[Rockola / Musica]", "textures/items/record_cat", "cat_music");
    addBtn("§e[Comunidad y Leyes]", "textures/items/book_writable", "cat_community");
    if (isAdmin) addBtn("§6[Panel de Administracion]", "textures/items/nether_star", "admin");
    addBtn("§c[Cerrar]§r", "textures/blocks/barrier", "close");

    const adminCallbacks = {
      openClockMainMenu,
      isDoubleEventActive,
      setDoubleEvent,
      isRedMoonEclipseActive,
      setRedMoonEclipse,
      isRedMoonPhase2Active,
      setRedMoonFuria,
      prisonLevels: PRISON_CONFIG.levels,
      jailPlayer: jailPlayerFromHub,
      releasePlayer: releasePlayerFromHub,
      getClaimAt,
      getScore,
      setScore: (target, objId, value) => {
        try {
          const obj = world.scoreboard.getObjective(objId) || world.scoreboard.addObjective(objId, objId);
          obj.setScore(target, Math.max(0, Math.floor(value)));
        } catch (e) {}
      },
      getStreak: (target) => killStreaks.get(target.id) ?? (target.getDynamicProperty("current_streak") ?? 0),
      setStreak: (target, value) => {
        const v = Math.max(0, Math.floor(value));
        killStreaks.set(target.id, v);
        try { target.setDynamicProperty("current_streak", v); } catch (e) {}
      },
      sendDiscordEvent,
      giveEnchantedBookItem
    };

    const backMain = () => openClockMainMenu(player);
    const ctx = getEscribanoContext();

    const openAccountSubmenu = () => {
      const afkNow = player.hasTag("ignorar_escribano") || player.hasTag("ignorar_sistema") || player.hasTag("ignorar_escribano_temp");
      const sub = new ActionFormData()
        .title("§b[MI CUENTA Y PROGRESO]§r")
        .body("§fConsulta tu perfil, titulos, pasaporte, misiones y modo AFK.")
        .button("§b[Mi Perfil y Logros]", "textures/items/paper")
        .button("§6[Selector de Titulos]", "textures/items/name_tag")
        .button("§b[Pasaporte del Explorador]", "textures/items/map_filled")
        .button("§e[Misiones y Contrato]", "textures/items/book_writable")
        .button(afkNow ? "§e[Modo Granja AFK: ON]" : "§d[Modo Granja AFK: OFF]", "textures/items/wheat")
        .button("§7[Volver]", "textures/items/arrow");
      const ret = () => openAccountSubmenu();
      sub.show(player).then((sr) => {
        if (sr.canceled || sr.selection === undefined) return;
        if (sr.selection === 0) openProfileMenu(player, ctx, ret);
        else if (sr.selection === 1) openTitleMenu(player);
        else if (sr.selection === 2) openPassportMenu(player, ret);
        else if (sr.selection === 3) openMissionsAndContractHub(player, ctx, ret);
        else if (sr.selection === 4) { toggleAfkEscribano(player); ret(); }
        else backMain();
      }).catch(() => {});
    };

    const openCommerceSubmenu = () => {
      const com = new ActionFormData()
        .title("§a[PARCELAS Y COMERCIO]§r")
        .body("§fProtege tu base o comercia en Villa Esmeralda:\n§7- Cofres-Tienda y Servicios: §a0% impuesto!\n§7- Subastas rapidas: §e5% impuesto -> Boveda.")
        .button("§a[Parcelas Protegidas]", "textures/items/soul_lantern")
        .button("§a[Tiendas y Locales 3D (0%)]", "textures/items/emerald")
        .button("§b[Tablon de Servicios (0%)]", "textures/items/book_writable")
        .button("§e[Casa de Subastas (5%)]", "textures/items/gold_ingot")
        .button("§6[Subasta Comunitaria (Casas/Lotes)]", "textures/items/emerald")
        .button("§7[Volver]", "textures/items/arrow");
      const ret = () => openCommerceSubmenu();
      com.show(player).then((cr) => {
        if (cr.canceled || cr.selection === undefined) return;
        if (cr.selection === 0) openMyClaimsMenu(player);
        else if (cr.selection === 1) openShopsHubMenu(player, isAdmin, { isVaultChestAt, isInVaultZone, getClaimAt, getClaims, isClaimAdmin }, ret);
        else if (cr.selection === 2) openServicesMenu(player, isAdmin, ret);
        else if (cr.selection === 3) openAuctionMenu(player, ret);
        else if (cr.selection === 4) openCommunityAuctionsMenu(player, ret);
        else backMain();
      }).catch(() => {});
    };

    const openEventsSubmenu = () => {
      const sub = new ActionFormData()
        .title("§c[EVENTOS Y COMBATE]§r")
        .body(`§fEstacion actual: ${curSeason.color}${curSeason.name}`)
        .button("§a[Reto Cooperativo Global]", "textures/items/emerald")
        .button(airdropLive ? "§e[Airdrop: ACTIVO!]" : "§6[Airdrop: Cofre del Cielo]", "textures/items/compass_item")
        .button(bossLive ? "§4[ALTAR DE JEFES: ACTIVO!]" : "§5[Altar de Jefes (Trilogia)]", "textures/items/nether_star")
        .button(duelPending ? "§e[RETO DE DUELO!]" : "§c[Pactar Duelo PvP]", "textures/items/iron_sword")
        .button("§c[Eventos Festivos]", "textures/items/fireworks")
        .button("§d[Bromas (Modo Prank)]", "textures/items/egg")
        .button("§6[Museo de Primeros Logros]", "textures/items/nether_star")
        .button(`§b[Estacion: ${curSeason.name.split(" ")[0]}]`, "textures/items/wheat")
        .button("§7[Volver]", "textures/items/arrow");
      const ret = () => openEventsSubmenu();
      sub.show(player).then((sr) => {
        if (sr.canceled || sr.selection === undefined) return;
        if (sr.selection === 0) openCoopGoalMenu(player, ctx, ret);
        else if (sr.selection === 1) openAirdropStatusMenu(player, ret);
        else if (sr.selection === 2) openBossesInfoMenu(player, ret);
        else if (sr.selection === 3) openDuelMenu(player, ctx, ret);
        else if (sr.selection === 4) openFestivosPlayerMenu(player, ctx, ret);
        else if (sr.selection === 5) openPranksMenu(player, ctx, ret);
        else if (sr.selection === 6) openMuseumMenu(player, ret);
        else if (sr.selection === 7) openSeasonInfoMenu(player, ret);
        else backMain();
      }).catch(() => {});
    };

    const openMusicSubmenu = () => {
      const sub = new ActionFormData()
        .title("§d[MUSICA Y DISCOTECA]§r")
        .body("§fElige tu Rockola personal o el panel de NOMADIX:")
        .button("§d[Rockola / Musica]", "textures/items/record_cat")
        .button("§d[Discoteca]", "textures/items/fireworks")
        .button("§7[Volver]", "textures/items/arrow");
      const ret = () => openMusicSubmenu();
      sub.show(player).then((sr) => {
        if (sr.canceled || sr.selection === undefined) return;
        if (sr.selection === 0) openMusicMenu(player, isAdmin, ret);
        else if (sr.selection === 1) openDiscotecaMenu(player, isAdmin, ret);
        else backMain();
      }).catch(() => {});
    };

    const openCommunitySubmenu = () => {
      const sub = new ActionFormData()
        .title("§e[COMUNIDAD Y LEYES]§r")
        .body("§fJusticia, votaciones, novedades y reglas de Villa Esmeralda:")
        .button("§4[Tribunal y Juicios]", "textures/items/book_writable")
        .button(pollLive ? "§e[Votacion ACTIVA!]" : "§d[Votaciones]", "textures/items/book_writable")
        .button("§b[Novedades del Servidor]", "textures/items/paper")
        .button("§f[Reglas Rapidas]", "textures/items/book_normal")
        .button("§7[Volver]", "textures/items/arrow");
      const ret = () => openCommunitySubmenu();
      sub.show(player).then((sr) => {
        if (sr.canceled || sr.selection === undefined) return;
        if (sr.selection === 0) openTribunalPlayerMenu(player, ret);
        else if (sr.selection === 1) openVotingPlayerMenu(player, ret);
        else if (sr.selection === 2) openChangelogMenu(player, ret);
        else if (sr.selection === 3) openRulesMenu(player, ctx, ret);
        else backMain();
      }).catch(() => {});
    };

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];

      if (act === "bets") openBoxingBetMenu(player, backMain);
      else if (act === "duel") openDuelMenu(player, ctx, backMain);
      else if (act === "voting") openVotingPlayerMenu(player, backMain);
      else if (act === "airdrop") openAirdropStatusMenu(player, backMain);
      else if (act === "bosses") openBossesInfoMenu(player, backMain);
      else if (act === "comm_auctions") openCommunityAuctionsMenu(player, backMain);
      else if (act === "cat_account") openAccountSubmenu();
      else if (act === "cat_commerce") openCommerceSubmenu();
      else if (act === "cat_events") openEventsSubmenu();
      else if (act === "cat_music") {
        if (canDisco) openMusicSubmenu();
        else openMusicMenu(player, isAdmin, backMain);
      } else if (act === "cat_community") openCommunitySubmenu();
      else if (act === "admin" && isAdmin) openAdminMasterMenu(player, adminCallbacks);
    }).catch(() => {});
  } catch (e) {}
}

function openMyClaimsMenu(player) {
  try {
    if (!player || !player.isValid()) return;

    const claims = getClaims();
    const myClaims = claims.filter(c => c.ownerName === player.name);

    const form = new ActionFormData();
    form.title("§6[MIS PARCELAS PROTEGIDAS]§r");

    if (myClaims.length === 0) {
      form.body("§cNo tienes ninguna parcela protegida actualmente.\n\n§7¡Coloca una Farola de Alma (soul_lantern) en el suelo para proteger un area de 16x16!");
      form.button("§c[Cerrar]§r");
      form.show(player);
      return;
    }

    form.body(`§fTienes §a${myClaims.length}/12§f parcelas protegidas.\nSelecciona una para administrar sus amigos o eliminarla:`);

    for (let i = 0; i < myClaims.length; i++) {
      const c = myClaims[i];
      form.button(`§e[Parcela #${i + 1}] §f(X: ${Math.floor(c.x)}, Z: ${Math.floor(c.z)})`);
    }
    form.button("§7[Volver]§r");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;

      if (res.selection < myClaims.length) {
        const selectedClaim = myClaims[res.selection];
        openSingleClaimMenu(player, selectedClaim);
      } else if (res.selection === myClaims.length) {
        openClockMainMenu(player);
      }
    }).catch(() => {});
  } catch (e) {}
}

function openSingleClaimMenu(player, claim) {
  try {
    if (!player || !player.isValid()) return;

    const membersList = (claim.members || [claim.ownerName]).join(", ");

    const form = new ActionFormData();
    form.title(`§6[PARCELA (X: ${Math.floor(claim.x)}, Z: ${Math.floor(claim.z)})]§r`);
    form.body(`§fPropietario: §e${claim.ownerName}\n§fUbicacion: §7X: ${Math.floor(claim.x)}, Y: ${Math.floor(claim.y)}, Z: ${Math.floor(claim.z)}\n§fMiembros Autorizados: §a${membersList}`);

    form.button("§a[+] Agregar Amigo");
    form.button("§c[-] Remover Amigo");
    form.button("§4[Eliminar Proteccion]");
    form.button("§7[Volver a Parcelas]");

    form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;

      if (res.selection === 0) {
        const currentMembers = claim.members || [claim.ownerName];
        const onlinePlayers = world.getAllPlayers().filter(p => !currentMembers.includes(p.name));

        if (onlinePlayers.length === 0) {
          player.sendMessage("§c[PROTECCION] No hay otros jugadores conectados para agregar.");
          return;
        }
        const addForm = new ActionFormData();
        addForm.title("§6[AGREGAR AMIGO]§r");
        addForm.body("Selecciona el jugador al que deseas darle permisos:");
        for (const p of onlinePlayers) {
          addForm.button(`§a[+] §f${p.name}`);
        }
        addForm.show(player).then((addRes) => {
          if (addRes.canceled || addRes.selection === undefined) return;
          const chosen = onlinePlayers[addRes.selection];
          const claims = getClaims();
          const targetClaim = claims.find(c => c.id === claim.id);
          if (targetClaim) {
            if (!targetClaim.members) targetClaim.members = [targetClaim.ownerName];
            if (!targetClaim.members.includes(chosen.name)) {
              targetClaim.members.push(chosen.name);
              saveClaims(claims);
              player.sendMessage(`§a[PROTECCION] ¡Has agregado a ${chosen.name} a tu parcela!`);
              chosen.sendMessage(`§a[PROTECCION] ¡${player.name} te ha otorgado permisos en su parcela!`);
              try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
            }
          }
        });
      } else if (res.selection === 1) {
        const currentMembers = claim.members || [claim.ownerName];
        const membersToRemove = currentMembers.filter(m => m !== claim.ownerName);
        if (membersToRemove.length === 0) {
          player.sendMessage("§c[PROTECCION] No tienes amigos agregados en esta parcela.");
          return;
        }
        const remForm = new ActionFormData();
        remForm.title("§6[REMOVER AMIGO]§r");
        remForm.body("Selecciona el amigo al que deseas quitarle permisos:");
        for (const m of membersToRemove) {
          remForm.button(`§c[-] §f${m}`);
        }
        remForm.show(player).then((remRes) => {
          if (remRes.canceled || remRes.selection === undefined) return;
          const chosenName = membersToRemove[remRes.selection];
          const claims = getClaims();
          const targetClaim = claims.find(c => c.id === claim.id);
          if (targetClaim) {
            targetClaim.members = targetClaim.members.filter(m => m !== chosenName);
            saveClaims(claims);
            player.sendMessage(`§e[PROTECCIÓN] Has removido a ${chosenName} de tu parcela.`);
            try { player.playSound("random.fizz", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
          }
        });
      } else if (res.selection === 2) {
        const claims = getClaims().filter(c => c.id !== claim.id);
        saveClaims(claims);
        player.sendMessage("§e[PROTECCIÓN] La protección de esta parcela ha sido eliminada.");
        try { player.playSound("random.fizz", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
      } else if (res.selection === 3) {
        openMyClaimsMenu(player);
      }
    }).catch(() => {});
  } catch (e) {}
}

// ============================================================
// PARCEL LAND CLAIMING SYSTEM (SOUL LANTERN / FAROLA DE ALMA)
// Claims a 16x16 chunk area centered at placed Soul Lanterns.
// Protects blocks, chests, doors & interactables against non-members.
// ============================================================

let claimsCache = null;

function getClaims() {
  if (claimsCache !== null) return claimsCache;
  try {
    const raw = world.getDynamicProperty("claimed_lands") ?? "[]";
    const parsed = JSON.parse(raw);
    claimsCache = Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    claimsCache = [];
  }
  return claimsCache;
}

function saveClaims(claimsArr) {
  claimsCache = Array.isArray(claimsArr) ? claimsArr : [];
  try {
    world.setDynamicProperty("claimed_lands", JSON.stringify(claimsCache));
  } catch (e) {}
}

function getClaimAt(dimId, x, z) {
  const claims = getClaims();
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  for (const c of claims) {
    if (c.dimId === dimId) {
      if (Math.abs(bx - Math.floor(c.x)) <= 8 && Math.abs(bz - Math.floor(c.z)) <= 8) {
        return c;
      }
    }
  }
  return null;
}

function getOverlappingClaim(dimId, x, z, ownerName) {
  const claims = getClaims();
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  for (const c of claims) {
    if (c.dimId !== dimId) continue;
    const minSpacing = c.ownerName === ownerName ? 8 : 16;
    if (Math.abs(bx - Math.floor(c.x)) <= minSpacing && Math.abs(bz - Math.floor(c.z)) <= minSpacing) {
      return c;
    }
  }
  return null;
}

function isClaimAdmin(player) {
  if (!player) return false;
  try {
    if (player.hasTag("admin") || player.hasTag("op") || player.hasTag("admin_logged")) return true;
    if (typeof PLAYTIME_OWNER_NAMES !== "undefined" && player.name && PLAYTIME_OWNER_NAMES.has(player.name.toLowerCase())) return true;
    if (typeof player.isOp === "function" && player.isOp()) return true;
  } catch (e) {}
  return false;
}

world.afterEvents.playerPlaceBlock.subscribe((event) => {
  try {
    const { block, player } = event;
    const dimId = player.dimension.id;
    const bx = Math.floor(block.location.x);
    const by = Math.floor(block.location.y);
    const bz = Math.floor(block.location.z);

    if (!isClaimAdmin(player) && (isInVaultZone(dimId, bx, by, bz) || (block.typeId === "minecraft:hopper" && isInVaultZone(dimId, bx, by + 1, bz)))) {
      try { block.setPermutation(BlockPermutation.resolve("minecraft:air")); } catch (e) {}
      player.sendMessage("§c[BOVEDA DEL ESTADO] Solo los Administradores pueden construir en la Zona de Boveda.");
      return;
    }

    if (block.typeId === "minecraft:hopper") {
      const shopAbove = isChestShopAt(dimId, bx, by + 1, bz);
      if (shopAbove && shopAbove.ownerName !== player.name && !isClaimAdmin(player)) {
        try { block.setPermutation(BlockPermutation.resolve("minecraft:air")); } catch (e) {}
        player.sendMessage("§c[TIENDA] No puedes colocar tolvas debajo de un Cofre-Tienda ajeno.");
        return;
      }
    }

    const storeHere = getStoreZoneAt(dimId, bx, by, bz);
    if (storeHere && storeHere.ownerName !== player.name && !isClaimAdmin(player)) {
      try { block.setPermutation(BlockPermutation.resolve("minecraft:air")); } catch (e) {}
      player.sendMessage(`§c[TIENDA PROTEGIDA] No puedes colocar bloques en la tienda de ${storeHere.ownerName}.`);
      return;
    }

    // Block unauthorized placement inside existing claims (native 1.13.0 compatible)
    const claimHere = getClaimAt(dimId, bx, bz);
    if (claimHere && !isClaimAdmin(player)) {
      const isOwner = claimHere.ownerName === player.name;
      const isMember = claimHere.members && claimHere.members.includes(player.name);
      if (!isOwner && !isMember) {
        try { block.setPermutation(BlockPermutation.resolve("minecraft:air")); } catch (e) {}
        player.sendMessage(`§c[TERRENO PROTEGIDO] No puedes colocar bloques en la propiedad de ${claimHere.ownerName}.`);
        return;
      }
    }

    if (block.typeId === "minecraft:soul_lantern") {
      const existing = getOverlappingClaim(dimId, bx, bz, player.name);
      if (existing) {
        if (existing.ownerName === player.name) {
          player.sendMessage("§c[PROTECCION] Este punto ya esta dentro de tu propia parcela.");
        } else {
          player.sendMessage(`§c[PROTECCION] Esta Farola de Alma se solapa con la parcela de ${existing.ownerName}. Alejate un poco mas.`);
        }
        return;
      }

      const overlapStore = getOverlappingStoreZone2D(dimId, bx - 8, bx + 8, bz - 8, bz + 8, player.name);
      if (overlapStore && !isClaimAdmin(player)) {
        player.sendMessage(`§c[PROTECCION] Esta Farola de Alma se solapa con la tienda "${overlapStore.name}" de ${overlapStore.ownerName}. Alejate un poco mas.`);
        return;
      }

      const claims = getClaims();
      const playerClaims = claims.filter(c => c.ownerName === player.name);
      if (playerClaims.length >= 12 && !isClaimAdmin(player)) {
        player.sendMessage("§c[PROTECCION] Has alcanzado el limite maximo de 12 parcelas protegidas por jugador.");
        return;
      }

      const newClaim = {
        id: `${dimId}_${bx}_${by}_${bz}`,
        ownerName: player.name,
        dimId: dimId,
        x: bx,
        y: by,
        z: bz,
        members: [player.name]
      };

      claims.push(newClaim);
      saveClaims(claims);

      player.sendMessage(`\n§a§l[PARCELA RECLAMADA]§r\n§f¡Has colocado tu Farola de Alma y reclamado esta parcela (16x16)!§r\n§7Usa tu Reloj (clic derecho) para agregar amigos o gestionar tus parcelas.\n`);
      try { player.playSound("random.levelup", { volume: 0.8, pitch: 1.2 }); } catch (e) {}
    }
  } catch (e) {}
});

world.beforeEvents.playerBreakBlock.subscribe((event) => {
  try {
    const { block, player } = event;
    const dimId = player.dimension.id;
    const bx = Math.floor(block.location.x);
    const by = Math.floor(block.location.y);
    const bz = Math.floor(block.location.z);

    if (isVaultChestAt(dimId, bx, by, bz, block.typeId) && !isClaimAdmin(player)) {
      event.cancel = true;
      system.run(() => {
        try { player.sendMessage("§c[BOVEDA DEL ESTADO] Solo los Administradores pueden romper cofres de la Boveda."); } catch (e) {}
      });
      return;
    }

    const shopHere = isChestShopAt(dimId, bx, by, bz, block.typeId);
    if (shopHere) {
      event.cancel = true;
      system.run(() => {
        if (shopHere.ownerName === player.name || isClaimAdmin(player)) {
          player.sendMessage("§e[TIENDA] Agachate + toca el cofre y pulsa [Quitar Cofre-Tienda] antes de romperlo.");
        } else {
          player.sendMessage(`§c[TIENDA] Este Cofre-Tienda pertenece a ${shopHere.ownerName}.`);
        }
      });
      return;
    }

    const storeHere = getStoreZoneAt(dimId, bx, by, bz);
    if (storeHere && storeHere.ownerName !== player.name && !isClaimAdmin(player)) {
      event.cancel = true;
      system.run(() => {
        player.sendMessage(`§c[TIENDA PROTEGIDA] Esta tienda pertenece a ${storeHere.ownerName}. No puedes romper bloques aqui.`);
      });
      return;
    }

    const claim = getClaimAt(dimId, bx, bz);
    if (!claim) return;

    const isAdmin = isClaimAdmin(player);
    const isOwner = claim.ownerName === player.name;
    const isMember = claim.members && claim.members.includes(player.name);

    // Check Soul Lantern removal BEFORE admin early-return so broken lanterns never leave ghost claims!
    if (block.typeId === "minecraft:soul_lantern" &&
        bx === Math.floor(claim.x) &&
        by === Math.floor(claim.y) &&
        bz === Math.floor(claim.z)) {
      if (isOwner || isAdmin) {
        system.run(() => {
          const claims = getClaims().filter(c => c.id !== claim.id);
          saveClaims(claims);
          if (isAdmin && !isOwner) {
            player.sendMessage(`§e[ADMIN] Has retirado la Farola de Alma y eliminado la parcela de ${claim.ownerName}.`);
          } else {
            player.sendMessage("§e[PROTECCION] Has retirado tu Farola de Alma. La parcela ha sido desprotegida.");
          }
        });
        return;
      } else {
        event.cancel = true;
        system.run(() => {
          player.sendMessage(`§c[PROTECCION] Solo ${claim.ownerName} (o un Administrador OP) puede retirar esta Farola de Alma.`);
        });
        return;
      }
    }

    if (isAdmin) return;

    if (!isOwner && !isMember) {
      event.cancel = true;
      system.run(() => {
        player.sendMessage(`§c[TERRENO PROTEGIDO] Esta propiedad pertenece a ${claim.ownerName}. No tienes permiso.`);
      });
    }
  } catch (e) {}
});

world.beforeEvents.playerInteractWithBlock.subscribe((event) => {
  try {
    const { block, player } = event;
    const dimId = player.dimension.id;
    const bx = Math.floor(block.location.x);
    const by = Math.floor(block.location.y);
    const bz = Math.floor(block.location.z);

    if (isVaultChestAt(dimId, bx, by, bz, block.typeId) && !isClaimAdmin(player)) {
      event.cancel = true;
      system.run(() => {
        try { player.sendMessage("§c[BOVEDA DEL ESTADO] Solo los Administradores pueden abrir cofres de la Boveda."); } catch (e) {}
      });
      return;
    }

    if (block.typeId === "minecraft:jukebox" && event.itemStack?.typeId === "minecraft:clock") {
      const jbClaim = getClaimAt(dimId, bx, bz);
      const canOperate =
        !jbClaim ||
        isClaimAdmin(player) ||
        jbClaim.ownerName === player.name ||
        Boolean(jbClaim.members && jbClaim.members.includes(player.name));
      if (handleJukeboxClockInteract(event, canManageVip(player), canOperate, {
        onBindDisco: setDiscoLoc,
        onOpenClock: openClockMainMenu
      })) {
        return;
      }
    }

    if (handleBossAltarInteract(event, canManageVip(player))) {
      return;
    }

    if (handleChestShopInteract(event, isClaimAdmin(player))) {
      return;
    }

    const storeHere = getStoreZoneAt(dimId, bx, by, bz);
    if (storeHere) {
      if (storeHere.ownerName !== player.name && !isClaimAdmin(player)) {
        const sBlockType = block.typeId.replace("minecraft:", "");
        const sItemType = (event.itemStack?.typeId || "").replace("minecraft:", "");
        const storeDangerous = [
          "bucket", "flint_and_steel", "fire_charge", "end_crystal",
          "minecart", "boat", "spawn_egg", "tnt", "armor_stand", "frame", "painting"
        ];
        const isDangerItem = storeDangerous.some((d) => sItemType.includes(d));
        const isEntranceBlock =
          (sBlockType.includes("door") && !sBlockType.includes("trapdoor")) ||
          sBlockType.includes("button") ||
          sBlockType.includes("pressure_plate") ||
          sBlockType.includes("fence_gate") ||
          sBlockType === "bell";
        if (isEntranceBlock && !isDangerItem) {
          return;
        }
        event.cancel = true;
        system.run(() => {
          player.sendMessage(`§c[TIENDA PROTEGIDA] Esta tienda pertenece a ${storeHere.ownerName}. Solo puedes comprar en sus Cofres-Tienda.`);
        });
        return;
      }
    }

    const claim = getClaimAt(dimId, bx, bz);
    if (!claim) return;

    if (isClaimAdmin(player)) return;

    const isOwner = claim.ownerName === player.name;
    const isMember = claim.members && claim.members.includes(player.name);

    const protectedBlocks = [
      "chest", "trapped_chest", "barrel", "shulker_box", "undyed_shulker_box",
      "furnace", "blast_furnace", "smoker", "hopper", "dispenser", "dropper",
      "door", "trapdoor", "fence_gate", "anvil", "enchanting_table", "lectern", "brewing_stand"
    ];

    const dangerousItems = [
      "bucket", "flint_and_steel", "fire_charge", "end_crystal",
      "minecart", "spawn_egg", "tnt"
    ];

    const blockType = block.typeId.replace("minecraft:", "");
    const itemType = (event.itemStack?.typeId || "").replace("minecraft:", "");
    const isProtectedType = protectedBlocks.some(p => blockType.includes(p));
    const isDangerousItem = dangerousItems.some(d => itemType.includes(d));

    if ((isProtectedType || isDangerousItem) && !isOwner && !isMember) {
      event.cancel = true;
      system.run(() => {
        player.sendMessage(`§c[TERRENO PROTEGIDO] Esta propiedad pertenece a ${claim.ownerName}.`);
      });
    }
  } catch (e) {}
});

// Protect parcels against explosions (Creepers, TNT, Withers, Ghasts)
if (world.beforeEvents.explosion) {
  world.beforeEvents.explosion.subscribe((event) => {
    try {
      const dimId = event.dimension.id;
      const impacted = event.getImpactedBlocks();
      if (!impacted || impacted.length === 0) return;

      const safeBlocks = impacted.filter((b) => {
        const lx = Math.floor(b.location.x);
        const ly = Math.floor(b.location.y);
        const lz = Math.floor(b.location.z);
        if (isVaultChestAt(dimId, lx, ly, lz)) return false;
        if (isChestShopAt(dimId, lx, ly, lz)) return false;
        if (getStoreZoneAt(dimId, lx, ly, lz)) return false;
        return getClaimAt(dimId, lx, lz) === null;
      });
      if (safeBlocks.length !== impacted.length) {
        event.setImpactedBlocks(safeBlocks);
      }
    } catch (e) {}
  });
}
