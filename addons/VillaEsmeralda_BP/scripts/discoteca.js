import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";
import {
  VILLA_TRACKS,
  startJukeboxExternal,
  stopJukeboxExternal,
  getJukeboxStateAt,
  stopRawPartyAudioForPlayer
} from "./music.js";

// ============================================================
// VILLA ESMERALDA - DISCOTECA (4 NPCs + 6 FIESTA LOCA FX)
// - 4 NPCs:
//   * Portero Entrada (villa:disco_entrada / villa:disco_portero)
//   * Portero Salida  (villa:disco_salida)
//   * DJ              (villa:disco_dj / villa:disco)
//   * Bartender       (villa:disco_bar)
// - Cover default 10 Em (90% Gerente / 10% Boveda) with
//   party-session wristbands valid until the party ends.
// - Bar drinks 2 Em each (exact 90% Gerente / 10% Boveda via
//   persistent tax accumulator) + Roleplay drink bottles.
// - 6 Stage FX: Hora Loca (30s), Rotating Disco Ball, Live DJ
//   FX, Invitar Ronda VIP, Lluvia de Esmeraldas, and Interactive
//   Dancefloor (unlocked after 2+ drinks in 5 min!).
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const DISCO_MANAGER_KEY = "villa_disco_manager";
const DISCO_LOC_KEY = "villa_disco_loc";
const DISCO_IN_LOC_KEY = "villa_disco_in_loc";
const DISCO_OUT_LOC_KEY = "villa_disco_out_loc";
const DISCO_LIGHTS_KEY = "villa_disco_lights";
const DISCO_REQUESTS_KEY = "villa_disco_requests";
const DISCO_LAST_ANNOUNCE_KEY = "villa_disco_last_announce";
const DISCO_PARTY_ID_KEY = "villa_disco_party_id";
const DISCO_PASSES_KEY = "villa_disco_passes";
const DISCO_VIPS_KEY = "villa_disco_vips";
const DISCO_ENTRY_FEE_KEY = "villa_disco_entry_fee";
const DISCO_FREE_ENTRY_KEY = "villa_disco_free_entry";
const DISCO_PAYOUTS_KEY = "villa_disco_payouts";
const DISCO_BAR_TAX_ACC_KEY = "villa_disco_bar_tax_acc";

const ANNOUNCE_COOLDOWN_MS = 15 * 60 * 1000;
const HORA_LOCA_COOLDOWN_MS = 3 * 60 * 1000;
const RAIN_COOLDOWN_MS = 20 * 1000;
const DRINK_WINDOW_MS = 5 * 60 * 1000;
const DRINK_PRICE = 2;

const DISCO_DRINK_PROP = "villa_disco_drink";
const DISCO_DRINK_LORE_TAG = "Trago Oficial Discoteca";

const DISCO_DRINKS = [
  {
    id: "esmeralda",
    itemName: "§aTrago Esmeralda",
    label: "Trago Esmeralda",
    effectDesc: "Vel I + Salto I (2m) + Mareo (12s)",
    particle: "minecraft:villager_happy",
    effects: [
      { id: "speed", dur: 2400, amp: 0 },
      { id: "jump_boost", dur: 2400, amp: 0 },
      { id: "nausea", dur: 240, amp: 0 }
    ]
  },
  {
    id: "fuego",
    itemName: "§6Trago de Fuego",
    label: "Trago de Fuego",
    effectDesc: "Res. Fuego (3m) + Fuerza I (90s) + Mareo (15s)",
    particle: "minecraft:basic_flame_particle",
    effects: [
      { id: "fire_resistance", dur: 3600, amp: 0 },
      { id: "strength", dur: 1800, amp: 0 },
      { id: "nausea", dur: 300, amp: 0 }
    ]
  },
  {
    id: "misterioso",
    itemName: "§dShot Misterioso",
    label: "Shot Misterioso",
    effectDesc: "Mareo Fuerte (30s) + Regen II (30s) + Vel II (60s)",
    particle: "minecraft:heart_particle",
    effects: [
      { id: "nausea", dur: 600, amp: 1 },
      { id: "regeneration", dur: 600, amp: 1 },
      { id: "speed", dur: 1200, amp: 1 }
    ]
  },
  {
    id: "cosmica",
    itemName: "§bAgua Cosmica",
    label: "Agua Cosmica",
    effectDesc: "Caida Lenta (2m) + Vision Noct. (3m) + Mareo (18s)",
    particle: "minecraft:endrod",
    effects: [
      { id: "slow_falling", dur: 2400, amp: 0 },
      { id: "night_vision", dur: 3600, amp: 0 },
      { id: "nausea", dur: 360, amp: 0 }
    ]
  },
  {
    id: "ron",
    itemName: "§cRon Esmeralda (Fuerte)",
    label: "Ron Esmeralda",
    effectDesc: "Mareo Intenso (45s) + Lentitud (20s) + Res I + Fuerza I (90s)",
    particle: "minecraft:basic_flame_particle",
    effects: [
      { id: "nausea", dur: 900, amp: 1 },
      { id: "slowness", dur: 400, amp: 0 },
      { id: "resistance", dur: 1800, amp: 0 },
      { id: "strength", dur: 1800, amp: 0 }
    ]
  }
];

let discoCtx = null;
const playerDrinkHistory = new Map();
let discoShowTick = 0;
let discoBallAngle = 0;
let horaLocaUntilMs = 0;
let horaLocaLastMs = 0;
let rainLastMs = 0;

// ============================================================
// STORAGE HELPERS
// ============================================================

function loadJson(key, fallback) {
  try {
    const raw = world.getDynamicProperty(key);
    if (!raw || typeof raw !== "string") return fallback;
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function saveJson(key, val) {
  try { world.setDynamicProperty(key, JSON.stringify(val)); } catch (e) {}
}

function getDiscoManagerName() {
  try { return String(world.getDynamicProperty(DISCO_MANAGER_KEY) || "").trim(); } catch (e) { return ""; }
}

export function isDiscoManager(player) {
  if (!player) return false;
  const mgr = getDiscoManagerName();
  return Boolean(mgr && player.name.toLowerCase() === mgr.toLowerCase());
}

function getLocProp(key) {
  try {
    const raw = world.getDynamicProperty(key);
    if (!raw || typeof raw !== "string") return null;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj.x !== "number" || typeof obj.y !== "number" || typeof obj.z !== "number") return null;
    return obj;
  } catch (e) {
    return null;
  }
}

function getDiscoLoc() { return getLocProp(DISCO_LOC_KEY); }
function getDiscoInLoc() { return getLocProp(DISCO_IN_LOC_KEY); }
function getDiscoOutLoc() { return getLocProp(DISCO_OUT_LOC_KEY); }

function saveLocProp(key, dimId, x, y, z) {
  const obj = { dimId, x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) };
  try { world.setDynamicProperty(key, JSON.stringify(obj)); } catch (e) {}
  return obj;
}

export function setDiscoLoc(actor, dimId, x, y, z) {
  const newLoc = saveLocProp(DISCO_LOC_KEY, dimId, x, y, z);
  if (actor && actor.isValid()) {
    actor.sendMessage(`§a[DISCOTECA] Tocadiscos oficial fijado en X:${newLoc.x}, Y:${newLoc.y}, Z:${newLoc.z}!`);
    try { actor.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
  }
  return newLoc;
}

function areLightsOn() {
  const raw = world.getDynamicProperty(DISCO_LIGHTS_KEY);
  return raw === undefined ? true : Boolean(raw);
}

function areRequestsOn() {
  const raw = world.getDynamicProperty(DISCO_REQUESTS_KEY);
  return raw === undefined ? true : Boolean(raw);
}

function isFreeEntryOn() {
  return world.getDynamicProperty(DISCO_FREE_ENTRY_KEY) === true;
}

function getPartyId() {
  const n = Math.floor(Number(world.getDynamicProperty(DISCO_PARTY_ID_KEY) || 1));
  return n >= 1 ? n : 1;
}

function getEntryFee() {
  const raw = world.getDynamicProperty(DISCO_ENTRY_FEE_KEY);
  const n = Math.floor(Number(raw));
  if (raw === undefined || isNaN(n) || n < 1) return 10;
  return Math.min(64, n);
}

function getVips() {
  const arr = loadJson(DISCO_VIPS_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

function isVip(name) {
  if (!name) return false;
  return getVips().includes(String(name).toLowerCase());
}

function getPasses() {
  const obj = loadJson(DISCO_PASSES_KEY, {});
  return obj && typeof obj === "object" ? obj : {};
}

function hasActivePass(name) {
  if (!name) return false;
  const passes = getPasses();
  return passes[String(name).toLowerCase()] === getPartyId();
}

function grantPass(name) {
  if (!name) return;
  const passes = getPasses();
  passes[String(name).toLowerCase()] = getPartyId();
  saveJson(DISCO_PASSES_KEY, passes);
}

function countActivePasses() {
  const pid = getPartyId();
  const passes = getPasses();
  let c = 0;
  for (const v of Object.values(passes)) {
    if (v === pid) c++;
  }
  return c;
}

// ============================================================
// ECONOMY HELPERS (90% GERENTE / 10% BOVEDA)
// ============================================================

function isPlainEmerald(item) {
  if (!item || item.typeId !== "minecraft:emerald" || item.nameTag) return false;
  try {
    const lore = item.getLore?.();
    if (Array.isArray(lore) && lore.length > 0) return false;
  } catch (e) {}
  return true;
}

function countPlainEmeralds(player) {
  let total = 0;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return 0;
    for (let i = 0; i < inv.size; i++) {
      const it = inv.getItem(i);
      if (isPlainEmerald(it)) total += it.amount;
    }
  } catch (e) {}
  return total;
}

function consumePlainEmeralds(player, amount) {
  const need = Math.max(0, Math.floor(amount));
  if (need <= 0) return true;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv || countPlainEmeralds(player) < need) return false;
    let rem = need;
    for (let i = 0; i < inv.size && rem > 0; i++) {
      const it = inv.getItem(i);
      if (!isPlainEmerald(it)) continue;
      if (it.amount <= rem) {
        rem -= it.amount;
        inv.setItem(i, undefined);
      } else {
        it.amount -= rem;
        inv.setItem(i, it);
        rem = 0;
      }
    }
    return rem === 0;
  } catch (e) {
    return false;
  }
}

function giveItemSafe(player, item) {
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    const left = inv ? inv.addItem(item) : item;
    if (left) player.dimension.spawnItem(left, player.location);
  } catch (e) {}
}

function giveEmeraldsSafe(player, amount) {
  let rem = Math.max(0, Math.floor(amount));
  if (rem <= 0) return;
  while (rem > 0) {
    const take = Math.min(64, rem);
    giveItemSafe(player, new ItemStack("minecraft:emerald", take));
    rem -= take;
  }
}

function getPendingPayoutFor(name) {
  const map = loadJson(DISCO_PAYOUTS_KEY, {});
  return Math.floor(Number(map[name] || 0));
}

function deliverPendingDiscoPayout(player, notifyEmpty = false) {
  if (!player || !player.isValid()) return;
  const map = loadJson(DISCO_PAYOUTS_KEY, {});
  const due = Math.floor(Number(map[player.name] || 0));
  if (due <= 0) {
    if (notifyEmpty) player.sendMessage("§7[DISCOTECA] No tienes ganancias pendientes por cobrar.");
    return;
  }
  delete map[player.name];
  saveJson(DISCO_PAYOUTS_KEY, map);
  giveEmeraldsSafe(player, due);
  player.sendMessage(`§a[DISCOTECA] Cobraste §e${due} Esmeraldas §ade ganancias de la Discoteca!`);
  try { player.playSound("random.orb", { volume: 1.0, pitch: 1.25 }); } catch (e) {}
}

function creditManagerOrVault(amount, sourceLabel = "") {
  const amt = Math.max(0, Math.floor(amount));
  if (amt <= 0) return;
  const mgrName = getDiscoManagerName();
  if (!mgrName) {
    if (discoCtx && typeof discoCtx.depositToVaultAsync === "function") {
      discoCtx.depositToVaultAsync("minecraft:emerald", amt).catch(() => {});
    }
    return;
  }
  const mgrOnline = world.getAllPlayers().find((p) => p && p.isValid() && p.name.toLowerCase() === mgrName.toLowerCase());
  if (mgrOnline) {
    giveEmeraldsSafe(mgrOnline, amt);
    if (sourceLabel) {
      mgrOnline.sendMessage(`§a[DISCO +${amt} Em] §7${sourceLabel}`);
    }
  } else {
    const map = loadJson(DISCO_PAYOUTS_KEY, {});
    const exactKey = Object.keys(map).find((k) => k.toLowerCase() === mgrName.toLowerCase()) || mgrName;
    map[exactKey] = (Math.floor(Number(map[exactKey] || 0))) + amt;
    saveJson(DISCO_PAYOUTS_KEY, map);
  }
}

function splitClubRevenue(totalEm, useAccumulator = false, sourceLabel = "") {
  const total = Math.max(0, Math.floor(totalEm));
  if (total <= 0) return { tax: 0, net: 0 };
  let tax = 0;
  if (useAccumulator && total < 10) {
    let acc = Number(world.getDynamicProperty(DISCO_BAR_TAX_ACC_KEY) || 0);
    if (isNaN(acc) || acc < 0) acc = 0;
    acc += total * 0.1;
    if (acc >= 0.9999) {
      tax = Math.floor(acc + 0.0001);
      acc = Math.max(0, acc - tax);
    }
    try { world.setDynamicProperty(DISCO_BAR_TAX_ACC_KEY, acc); } catch (e) {}
  } else {
    tax = Math.max(1, Math.floor(total * 0.1));
  }
  const net = Math.max(0, total - tax);
  if (tax > 0 && discoCtx && typeof discoCtx.depositToVaultAsync === "function") {
    discoCtx.depositToVaultAsync("minecraft:emerald", tax).catch(() => {});
  }
  if (net > 0) {
    creditManagerOrVault(net, sourceLabel);
  }
  return { tax, net };
}

// ============================================================
// DRINK HELPERS
// ============================================================

function createDiscoDrinkItem(drink) {
  const item = new ItemStack("minecraft:potion", 1);
  item.nameTag = drink.itemName;
  try {
    item.setLore([
      `§7${DISCO_DRINK_LORE_TAG}`,
      `§fEfecto: ${drink.effectDesc}`,
      "§8Bebelo para rolear y activar el efecto!"
    ]);
  } catch (e) {}
  try { item.setDynamicProperty(DISCO_DRINK_PROP, drink.id); } catch (e) {}
  return item;
}

function identifyDiscoDrink(item) {
  if (!item || item.typeId !== "minecraft:potion") return null;
  try {
    const id = item.getDynamicProperty(DISCO_DRINK_PROP);
    if (typeof id === "string" && id) {
      const found = DISCO_DRINKS.find((d) => d.id === id);
      if (found) return found;
    }
  } catch (e) {}
  try {
    const lore = item.getLore?.();
    if (Array.isArray(lore) && lore.some((l) => l.includes(DISCO_DRINK_LORE_TAG))) {
      const name = item.nameTag || "";
      const byName = DISCO_DRINKS.find((d) => name === d.itemName || name.includes(d.label));
      if (byName) return byName;
    }
  } catch (e) {}
  return null;
}

function isPlainWaterBottle(item) {
  if (!item || item.typeId !== "minecraft:potion" || item.nameTag) return false;
  try {
    if (item.getDynamicProperty(DISCO_DRINK_PROP)) return false;
  } catch (e) {}
  try {
    const lore = item.getLore?.();
    if (Array.isArray(lore) && lore.length > 0) return false;
  } catch (e) {}
  try {
    const potionComp = item.getComponent("minecraft:potion");
    const effId = potionComp?.potionEffectType?.id;
    if (effId && effId !== "Water" && effId !== "minecraft:water" && effId !== "None") {
      return false;
    }
  } catch (e) {}
  return true;
}

function countPlainWaterBottles(player) {
  let total = 0;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return 0;
    for (let i = 0; i < inv.size; i++) {
      const it = inv.getItem(i);
      if (isPlainWaterBottle(it)) total += it.amount;
    }
  } catch (e) {}
  return total;
}

function getRecentDrinkCount(playerId) {
  const now = Date.now();
  const list = playerDrinkHistory.get(playerId);
  if (!list || list.length === 0) return 0;
  const fresh = list.filter((ts) => now - ts <= DRINK_WINDOW_MS);
  if (fresh.length === 0) {
    playerDrinkHistory.delete(playerId);
    return 0;
  }
  playerDrinkHistory.set(playerId, fresh);
  return fresh.length;
}

// ============================================================
// STAGE FX HELPERS (DISCO BALL, HORA LOCA, CONFETI, FOG, RAIN)
// ============================================================

function getPlayersNearDisco(loc, radius = 16) {
  if (!loc) return [];
  const rSq = radius * radius;
  const out = [];
  for (const p of world.getAllPlayers()) {
    if (!p || !p.isValid() || p.dimension.id !== loc.dimId) continue;
    const dx = p.location.x - (loc.x + 0.5);
    const dy = p.location.y - (loc.y + 0.5);
    const dz = p.location.z - (loc.z + 0.5);
    if (dx * dx + dy * dy + dz * dz <= rSq) out.push(p);
  }
  return out;
}

function triggerStageFlames(loc, withSound = true) {
  if (!loc) return;
  const dim = world.getDimension(loc.dimId);
  const cx = loc.x + 0.5;
  const cy = loc.y + 0.5;
  const cz = loc.z + 0.5;
  const corners = [
    { x: cx + 3.2, z: cz + 3.2 },
    { x: cx - 3.2, z: cz + 3.2 },
    { x: cx + 3.2, z: cz - 3.2 },
    { x: cx - 3.2, z: cz - 3.2 }
  ];
  for (const c of corners) {
    for (const dy of [0.4, 1.0, 1.6, 2.2, 2.8]) {
      try { dim.spawnParticle("minecraft:basic_flame_particle", { x: c.x, y: cy + dy, z: c.z }); } catch (e) {}
    }
    for (let s = 0; s < 2; s++) {
      try {
        dim.spawnParticle("minecraft:villager_happy", {
          x: c.x + (Math.random() - 0.5) * 0.8,
          y: cy + 2.2 + Math.random() * 0.8,
          z: c.z + (Math.random() - 0.5) * 0.8
        });
      } catch (e) {}
    }
  }
  if (withSound) {
    for (const p of getPlayersNearDisco(loc, 18)) {
      try { p.playSound("fire.ignite", { volume: 0.9, pitch: 0.9 }); } catch (e) {}
    }
  }
}

function triggerStageConfetti(loc) {
  if (!loc) return;
  const dim = world.getDimension(loc.dimId);
  const cx = loc.x + 0.5;
  const cy = loc.y + 0.5;
  const cz = loc.z + 0.5;
  const types = [
    "minecraft:totem_particle",
    "minecraft:note_particle",
    "minecraft:villager_happy",
    "minecraft:heart_particle"
  ];
  for (let i = 0; i < 18; i++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = Math.random() * 5.0;
    const pt = types[i % types.length];
    try {
      dim.spawnParticle(pt, {
        x: cx + Math.cos(ang) * rad,
        y: cy + 1.5 + Math.random() * 2.5,
        z: cz + Math.sin(ang) * rad
      });
    } catch (e) {}
  }
  for (const p of getPlayersNearDisco(loc, 18)) {
    try { p.playSound("firework.blast", { volume: 0.9, pitch: 1.1 }); } catch (e) {}
  }
}

function triggerStageFog(loc) {
  if (!loc) return;
  const dim = world.getDimension(loc.dimId);
  const cx = loc.x + 0.5;
  const cy = loc.y + 0.5;
  const cz = loc.z + 0.5;
  for (let i = 0; i < 20; i++) {
    const ang = Math.random() * Math.PI * 2;
    const rad = 0.5 + Math.random() * 4.8;
    const pt = i % 2 === 0 ? "minecraft:campfire_smoke_particle" : "minecraft:basic_smoke_particle";
    try {
      dim.spawnParticle(pt, {
        x: cx + Math.cos(ang) * rad,
        y: cy + 0.1 + Math.random() * 0.7,
        z: cz + Math.sin(ang) * rad
      });
    } catch (e) {}
  }
  for (const p of getPlayersNearDisco(loc, 18)) {
    try { p.playSound("random.fizz", { volume: 0.7, pitch: 0.8 }); } catch (e) {}
  }
}

function triggerHoraLoca(actor, loc) {
  if (!loc) {
    actor.sendMessage("§c[HORA LOCA] Primero fija el Tocadiscos oficial de la Discoteca.");
    return;
  }
  const now = Date.now();
  if (now - horaLocaLastMs < HORA_LOCA_COOLDOWN_MS) {
    const secs = Math.ceil((HORA_LOCA_COOLDOWN_MS - (now - horaLocaLastMs)) / 1000);
    actor.sendMessage(`§e[HORA LOCA] Espera ${secs}s para volver a activar la Hora Loca.`);
    return;
  }
  horaLocaLastMs = now;

  const steps = ["§6§l3...", "§e§l2...", "§c§l1..."];
  steps.forEach((txt, idx) => {
    system.runTimeout(() => {
      for (const p of getPlayersNearDisco(loc, 18)) {
        try {
          p.onScreenDisplay.setTitle(txt, { subtitle: "§dPreparate para la HORA LOCA!", fadeInDuration: 0, stayDuration: 18, fadeOutDuration: 4 });
          p.playSound("block.bell.hit", { volume: 0.9, pitch: 1.0 + idx * 0.15 });
        } catch (e) {}
      }
    }, idx * 20);
  });

  system.runTimeout(() => {
    horaLocaUntilMs = Date.now() + 30000;
    triggerStageFlames(loc, true);
    triggerStageConfetti(loc);
    triggerStageFog(loc);
    world.sendMessage(`§6§l[HORA LOCA!]§r §e${actor.name} §factivo 30 segundos de locura en la Discoteca!`);
    for (const p of getPlayersNearDisco(loc, 16)) {
      try {
        p.onScreenDisplay.setTitle("§6§lHORA LOCA!", { subtitle: "§dSalto II + Velocidad I (30s)!", fadeInDuration: 2, stayDuration: 40, fadeOutDuration: 10 });
        p.addEffect("jump_boost", 600, { amplifier: 1, showParticles: false });
        p.addEffect("speed", 600, { amplifier: 0, showParticles: false });
        p.runCommandAsync("camera @s fade time 0.1 0.05 0.35 color 255 190 40").catch(() => {});
      } catch (e) {}
    }
  }, 60);
}

function triggerMakeItRain(player) {
  const now = Date.now();
  if (now - rainLastMs < RAIN_COOLDOWN_MS) {
    const secs = Math.ceil((RAIN_COOLDOWN_MS - (now - rainLastMs)) / 1000);
    player.sendMessage(`§e[LLUVIA] Espera ${secs}s antes de lanzar otra lluvia de esmeraldas.`);
    return;
  }
  if (!consumePlainEmeralds(player, 10)) {
    player.sendMessage("§c[LLUVIA] Necesitas 10 Esmeraldas para hacer llover esmeraldas en la pista.");
    return;
  }
  rainLastMs = now;
  const loc = getDiscoLoc();
  const dim = loc ? world.getDimension(loc.dimId) : player.dimension;
  const baseX = loc ? loc.x + 0.5 : player.location.x;
  const baseY = loc ? loc.y + 3.8 : player.location.y + 3.5;
  const baseZ = loc ? loc.z + 0.5 : player.location.z;

  world.sendMessage(`§a§l[LLUVIA DE ESMERALDAS!]§r §e${player.name} §flanzo 10 Esmeraldas desde el techo de la Discoteca!`);

  for (let i = 0; i < 10; i++) {
    system.runTimeout(() => {
      try {
        const px = baseX + (Math.random() - 0.5) * 4.5;
        const pz = baseZ + (Math.random() - 0.5) * 4.5;
        dim.spawnItem(new ItemStack("minecraft:emerald", 1), { x: px, y: baseY, z: pz });
        dim.spawnParticle("minecraft:totem_particle", { x: px, y: baseY - 0.4, z: pz });
        const near = loc ? getPlayersNearDisco(loc, 16) : [player];
        for (const p of near) {
          try { p.playSound("random.orb", { volume: 0.7, pitch: 1.1 + (i % 5) * 0.1 }); } catch (e) {}
        }
      } catch (e) {}
    }, i * 4);
  }
}

// ============================================================
// INIT & STAGE LOOP
// ============================================================

export function initDiscoteca(ctx) {
  discoCtx = ctx;

  world.afterEvents.playerLeave.subscribe((event) => {
    playerDrinkHistory.delete(event.playerId);
  });

  world.afterEvents.playerSpawn.subscribe((event) => {
    system.runTimeout(() => {
      try { deliverPendingDiscoPayout(event.player, false); } catch (e) {}
    }, 60);
  });

  // Dynamic club stage show (0.5s cycle while Jukebox plays & lights are ON)
  system.runInterval(() => {
    try {
      if (!areLightsOn()) return;
      const loc = getDiscoLoc();
      if (!loc) return;
      const st = getJukeboxStateAt(loc.dimId, loc.x, loc.y, loc.z);
      if (!st) return;

      discoShowTick = (discoShowTick + 1) % 240;
      discoBallAngle = (discoBallAngle + 0.55) % (Math.PI * 2);
      const dim = world.getDimension(loc.dimId);
      const cx = loc.x + 0.5;
      const cy = loc.y + 0.5;
      const cz = loc.z + 0.5;

      // 1. Rotating Disco Ball overhead (cy + 3.6)
      for (let i = 0; i < 6; i++) {
        const a = discoBallAngle + (i * Math.PI * 2) / 6;
        try {
          dim.spawnParticle("minecraft:endrod", {
            x: cx + Math.cos(a) * 1.2,
            y: cy + 3.6,
            z: cz + Math.sin(a) * 1.2
          });
        } catch (e) {}
      }
      for (let i = 0; i < 2; i++) {
        const a = -discoBallAngle * 1.3 + i * Math.PI;
        try {
          dim.spawnParticle("minecraft:totem_particle", {
            x: cx + Math.cos(a) * 0.9,
            y: cy + 3.5,
            z: cz + Math.sin(a) * 0.9
          });
          // Diagonal sparkling rays toward dancefloor
          dim.spawnParticle("minecraft:endrod", {
            x: cx + Math.cos(a) * 2.6,
            y: cy + 1.8,
            z: cz + Math.sin(a) * 2.6
          });
        } catch (e) {}
      }

      // 2. Ambient floor sparkles (every 0.5s)
      for (let i = 0; i < 4; i++) {
        const ang = Math.random() * Math.PI * 2;
        const rad = 1.5 + Math.random() * 4.5;
        try {
          dim.spawnParticle("minecraft:endrod", {
            x: cx + Math.cos(ang) * rad,
            y: cy + 0.4 + Math.random() * 2.8,
            z: cz + Math.sin(ang) * rad
          });
        } catch (e) {}
      }

      const inHoraLoca = Date.now() < horaLocaUntilMs;

      if (inHoraLoca) {
        // Every 1.5s during Hora Loca: flames + wild confetti burst!
        if (discoShowTick % 3 === 0) {
          triggerStageFlames(loc, false);
          for (let i = 0; i < 8; i++) {
            const ang = Math.random() * Math.PI * 2;
            const rad = Math.random() * 4.8;
            const pt = i % 3 === 0 ? "minecraft:totem_particle" : (i % 3 === 1 ? "minecraft:note_particle" : "minecraft:heart_particle");
            try {
              dim.spawnParticle(pt, {
                x: cx + Math.cos(ang) * rad,
                y: cy + 1.8 + Math.random() * 2.2,
                z: cz + Math.sin(ang) * rad
              });
            } catch (e) {}
          }
        }
      } else {
        // Normal rhythm: notes + totem every 4s, fog every 6s, flames every 10s
        if (discoShowTick % 8 === 0) {
          for (let i = 0; i < 4; i++) {
            const ang = Math.random() * Math.PI * 2;
            const rad = 1.0 + Math.random() * 3.5;
            try {
              dim.spawnParticle("minecraft:note_particle", {
                x: cx + Math.cos(ang) * rad,
                y: cy + 1.5 + Math.random() * 2.0,
                z: cz + Math.sin(ang) * rad
              });
            } catch (e) {}
          }
          for (let i = 0; i < 3; i++) {
            const ang = Math.random() * Math.PI * 2;
            const rad = 1.0 + Math.random() * 3.5;
            try {
              dim.spawnParticle("minecraft:totem_particle", {
                x: cx + Math.cos(ang) * rad,
                y: cy + 1.8 + Math.random() * 1.7,
                z: cz + Math.sin(ang) * rad
              });
            } catch (e) {}
          }
        }
        if (discoShowTick % 12 === 4) {
          for (let i = 0; i < 8; i++) {
            const ang = Math.random() * Math.PI * 2;
            const rad = 1.0 + Math.random() * 4.0;
            const fogType = i % 2 === 0 ? "minecraft:campfire_smoke_particle" : "minecraft:basic_smoke_particle";
            try {
              dim.spawnParticle(fogType, {
                x: cx + Math.cos(ang) * rad,
                y: cy + 0.1 + Math.random() * 0.7,
                z: cz + Math.sin(ang) * rad
              });
            } catch (e) {}
          }
        }
        if (discoShowTick % 20 === 10) {
          triggerStageFlames(loc, false);
        }
      }

      // 3. Interactive Dancefloor (ONLY for players with 2+ drinks in last 5 min!)
      const dancers = getPlayersNearDisco(loc, 12);
      for (const p of dancers) {
        const drinkCnt = getRecentDrinkCount(p.id);
        if (drinkCnt < 2) continue;
        let isDancing = false;
        try {
          const vel = p.getVelocity();
          isDancing = Boolean(p.isSneaking || p.isJumping || (vel && Math.abs(vel.y) > 0.12));
        } catch (e) {}
        if (!isDancing) continue;
        try {
          dim.spawnParticle("minecraft:note_particle", { x: p.location.x, y: p.location.y + 0.4, z: p.location.z });
          dim.spawnParticle("minecraft:villager_happy", {
            x: p.location.x + (Math.random() - 0.5) * 0.8,
            y: p.location.y + 0.25,
            z: p.location.z + (Math.random() - 0.5) * 0.8
          });
          if (drinkCnt >= 3) {
            dim.spawnParticle("minecraft:totem_particle", { x: p.location.x, y: p.location.y + 0.8, z: p.location.z });
          }
        } catch (e) {}
      }
    } catch (e) {}
  }, 10);

  // Roleplay drink effects + progressive intoxication when drinking a Club Bottle
  world.afterEvents.itemCompleteUse.subscribe((event) => {
    try {
      const drink = identifyDiscoDrink(event.itemStack);
      if (!drink) return;
      const player = event.source;
      if (!player || !player.isValid() || player.typeId !== "minecraft:player") return;

      const now = Date.now();
      const recent = (playerDrinkHistory.get(player.id) || []).filter((ts) => now - ts <= DRINK_WINDOW_MS);
      recent.push(now);
      playerDrinkHistory.set(player.id, recent);
      const recentCount = recent.length;

      for (const eff of drink.effects) {
        try {
          player.addEffect(eff.id, eff.dur, { amplifier: eff.amp, showParticles: false });
        } catch (e) {}
      }

      if (recentCount === 2) {
        try { player.addEffect("nausea", 400, { amplifier: 1, showParticles: false }); } catch (e) {}
        player.sendMessage("§d[PISTA] §fYa llevas 2 tragos: ¡se activo tu aura de baile al saltar o agacharte en la pista!");
      } else if (recentCount >= 3) {
        try { player.addEffect("nausea", 700, { amplifier: 1, showParticles: false }); } catch (e) {}
        try { player.addEffect("slowness", 260, { amplifier: 0, showParticles: false }); } catch (e) {}
        try { player.addEffect("darkness", 60, { amplifier: 0, showParticles: false }); } catch (e) {}
      }

      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.25 }); } catch (e) {}

      const dim = player.dimension;
      const loc = player.location;
      for (let i = 0; i < 6; i++) {
        try {
          dim.spawnParticle(drink.particle, {
            x: loc.x + (Math.random() - 0.5) * 1.2,
            y: loc.y + 1.1 + Math.random() * 0.6,
            z: loc.z + (Math.random() - 0.5) * 1.2
          });
        } catch (e) {}
      }

      let rpMsg = `§d* §e${player.name} §7se tomo un ${drink.itemName}§7! *`;
      if (recentCount === 2) {
        rpMsg = `§d* §e${player.name} §7se tomo un ${drink.itemName}§7! (Ya lleva 2 tragos y empieza a tambalearse...) *`;
      } else if (recentCount >= 3) {
        rpMsg = `§d* §e${player.name} §7se tomo un ${drink.itemName}§7! (Lleva ${recentCount} tragos encima y esta totalmente prendido en la pista!) *`;
      }

      const maxDistSq = 14 * 14;
      for (const p of world.getAllPlayers()) {
        if (!p || !p.isValid() || p.dimension.id !== dim.id) continue;
        const dx = p.location.x - loc.x;
        const dy = p.location.y - loc.y;
        const dz = p.location.z - loc.z;
        if (dx * dx + dy * dy + dz * dz <= maxDistSq) {
          try { p.sendMessage(rpMsg); } catch (e) {}
        }
      }
    } catch (e) {}
  });
}

// ============================================================
// 4 EXPORTED NPC ENTRYPOINTS
// ============================================================

export function openDiscoPorteroEntradaMenu(player, isAdmin) {
  try {
    if (!player || !player.isValid()) return;
    const inLoc = getDiscoInLoc();
    if (!inLoc) {
      player.sendMessage("§c[PORTERO] La entrada interior aun no ha sido configurada por el Gerente o Admin.");
      return;
    }

    const pid = getPartyId();
    const isFree =
      isAdmin ||
      isDiscoManager(player) ||
      isFreeEntryOn() ||
      isVip(player.name) ||
      hasActivePass(player.name);

    if (isFree) {
      try {
        player.teleport(
          { x: inLoc.x + 0.5, y: inLoc.y + 0.1, z: inLoc.z + 0.5 },
          { dimension: world.getDimension(inLoc.dimId) }
        );
      } catch (e) {}
      player.sendMessage(`§a[PORTERO] §fBienvenido! Tienes pase valido para la §eFiesta #${pid}§f. Adelante!`);
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.25 }); } catch (e) {}
      return;
    }

    const fee = getEntryFee();
    const have = countPlainEmeralds(player);
    const form = new ActionFormData()
      .title("§d[PORTERO - ENTRADA DISCO]§r")
      .body(
        `§fBienvenido a la Discoteca de Villa Esmeralda! §7(Fiesta #${pid})\n\n` +
        `§fEntrada: §a${fee} Esmeraldas §7(Tienes: ${have})\n` +
        `§7Incluye §eBrazalete de Fiesta§7: si sales y vuelves antes de que acabe la fiesta, entras §aGRATIS§7!`
      )
      .button(`§a[Pagar ${fee} Esmeraldas y Entrar]`, "textures/items/emerald")
      .button("§c[Ahora no]", "textures/blocks/barrier");

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection !== 0) return;
      if (!consumePlainEmeralds(player, fee)) {
        player.sendMessage(`§c[PORTERO] Necesitas §a${fee} Esmeraldas §cpara entrar.`);
        return;
      }
      splitClubRevenue(fee, false, `Entrada de ${player.name} (${fee} Em)`);
      grantPass(player.name);
      try {
        player.teleport(
          { x: inLoc.x + 0.5, y: inLoc.y + 0.1, z: inLoc.z + 0.5 },
          { dimension: world.getDimension(inLoc.dimId) }
        );
      } catch (e) {}
      player.sendMessage(`§a[PORTERO] §fBrazalete activado (Fiesta #${pid})! Disfruta la fiesta!`);
      try { player.playSound("random.levelup", { volume: 0.9, pitch: 1.2 }); } catch (e) {}
    });
  } catch (e) {}
}

export function openDiscoPorteroSalidaMenu(player) {
  try {
    if (!player || !player.isValid()) return;
    const outLoc = getDiscoOutLoc();
    if (!outLoc) {
      player.sendMessage("§c[PORTERO SALIDA] El punto exterior aun no ha sido configurado por el Gerente o Admin.");
      return;
    }
    try {
      player.teleport(
        { x: outLoc.x + 0.5, y: outLoc.y + 0.1, z: outLoc.z + 0.5 },
        { dimension: world.getDimension(outLoc.dimId) }
      );
    } catch (e) {}
    player.sendMessage(`§7[PORTERO SALIDA] §fSaliste de la Discoteca. Tu brazalete sigue valido si regresas en la §eFiesta #${getPartyId()}§f!`);
    try { player.playSound("random.pop", { volume: 0.9, pitch: 0.9 }); } catch (e) {}
  } catch (e) {}
}

export function openDiscoDjNpcMenu(player, isAdmin) {
  try {
    if (!player || !player.isValid()) return;
    if (isAdmin || isDiscoManager(player)) {
      openDiscotecaMenu(player, isAdmin, null);
      return;
    }
    const loc = getDiscoLoc();
    const reqOn = areRequestsOn();
    const jbState = loc ? getJukeboxStateAt(loc.dimId, loc.x, loc.y, loc.z) : null;

    const form = new ActionFormData()
      .title("§d[DJ DE LA DISCOTECA]§r")
      .body(
        (jbState ? `§aSonando: §e${jbState.title}\n` : `§7Musica: §fEn silencio\n`) +
        `§7Pide tu cancion o haz llover esmeraldas en la pista!`
      );

    const actions = [];
    if (loc && reqOn) {
      form.button("§e[Pedir Cancion al DJ (1 Esmeralda)]", "textures/items/emerald");
      actions.push("request");
    }
    form.button("§6[Hacer Llover Esmeraldas (10 Em)]", "textures/items/gold_ingot");
    actions.push("rain");
    if (jbState) {
      form.button("§c[Silenciar Musica]", "textures/blocks/barrier");
      actions.push("mute");
    }
    form.button("§c[Cerrar]", "textures/blocks/barrier");
    actions.push("close");

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];
      if (act === "request" && loc) openSongPickerMenu(player, loc, true, () => openDiscoDjNpcMenu(player, isAdmin));
      else if (act === "rain") triggerMakeItRain(player);
      else if (act === "mute") {
        stopRawPartyAudioForPlayer(player);
        player.sendMessage("§7[DISCOTECA] Silenciaste la musica en tu dispositivo.");
      }
    });
  } catch (e) {}
}

export function openDiscoBarNpcMenu(player, isAdmin) {
  try {
    if (!player || !player.isValid()) return;
    openDrinksMenu(player, isAdmin || isDiscoManager(player), null);
  } catch (e) {}
}

// ============================================================
// MANAGER / ADMIN MENUS
// ============================================================

export function openDiscotecaMenu(player, isAdmin, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const loc = getDiscoLoc();
    const mgrName = getDiscoManagerName();
    const canManage = isAdmin || isDiscoManager(player);
    const jbState = loc ? getJukeboxStateAt(loc.dimId, loc.x, loc.y, loc.z) : null;
    const lightsOn = areLightsOn();
    const reqOn = areRequestsOn();
    const dueEm = getPendingPayoutFor(player.name);

    let body = `§fGerente / DJ Oficial: §e${mgrName || "Sin asignar"}\n`;
    body += `§fFiesta actual: §d#${getPartyId()} §7| Brazaletes activos: §a${countActivePasses()}\n`;
    body += loc ? `§7Tocadiscos: §fX:${loc.x}, Y:${loc.y}, Z:${loc.z}\n` : `§cTocadiscos aun no fijado por Admin.\n`;
    body += jbState ? `§aSonando: §e${jbState.title}\n` : `§7Musica: §fEn silencio\n`;
    if (canManage) {
      body += `§7Luces: ${lightsOn ? "§aON" : "§cOFF"} §7| Peticiones: ${reqOn ? "§aON" : "§cOFF"} §7| Entrada: ${isFreeEntryOn() ? "§aGRATIS" : `§e${getEntryFee()} Em`}`;
    }
    if (dueEm > 0) body += `\n§aGanancias pendientes: §e${dueEm} Esmeraldas`;

    const form = new ActionFormData()
      .title("§d[DISCOTECA - VILLA ESMERALDA]§r")
      .body(body);

    const actions = [];
    if (dueEm > 0) {
      form.button(`§a[Cobrar Ganancias (${dueEm} Em)]`, "textures/items/emerald");
      actions.push("claim");
    }
    if (canManage && loc) {
      form.button("§a[Playlist en Orden]", "textures/items/record_cat");
      actions.push("order");
      form.button("§b[Playlist Aleatoria (Shuffle)]", "textures/items/record_mellohi");
      actions.push("shuffle");
      form.button("§e[Elegir 1 Cancion]", "textures/items/record_chirp");
      actions.push("pick_mgr");
      if (jbState) {
        form.button("§6[Siguiente Cancion]", "textures/items/arrow");
        actions.push("next");
        form.button("§c[Detener Musica]", "textures/blocks/barrier");
        actions.push("stop");
      }
      form.button("§6[Efectos en Vivo y HORA LOCA]", "textures/items/fireworks");
      actions.push("fx");
      form.button(lightsOn ? "§a[Luces Ambientales: ON]" : "§7[Luces Ambientales: OFF]", "textures/items/glowstone_dust");
      actions.push("lights");
      form.button(reqOn ? "§a[Peticiones al DJ (1 Em): ON]" : "§7[Peticiones al DJ: OFF]", "textures/items/emerald");
      actions.push("toggle_req");
      form.button("§d[Anunciar Fiesta en la Disco!]", "textures/items/compass_item");
      actions.push("announce");
    } else if (loc && reqOn) {
      form.button("§e[Pedir Cancion al DJ (1 Esmeralda)]", "textures/items/emerald");
      actions.push("request_song");
    }

    if (canManage) {
      form.button("§e[Control de Fiesta y Porteros]", "textures/items/name_tag");
      actions.push("party");
    }

    form.button("§b[Barra de Tragos de la Villa]", "textures/items/potion_bottle_drinkable");
    actions.push("drinks");
    if (jbState && !canManage) {
      form.button("§c[Silenciar Discoteca]", "textures/blocks/barrier");
      actions.push("mute");
    }
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
    actions.push("back");

    const back = () => openDiscotecaMenu(player, isAdmin, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];

      if (act === "claim") {
        deliverPendingDiscoPayout(player, true);
        back();
      } else if (act === "order" && loc) {
        startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, 0, "order");
        back();
      } else if (act === "shuffle" && loc) {
        const idx = Math.floor(Math.random() * VILLA_TRACKS.length);
        startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, idx, "shuffle");
        back();
      } else if (act === "pick_mgr" && loc) {
        openSongPickerMenu(player, loc, false, back);
      } else if (act === "next" && loc && jbState) {
        const nextIdx = (jbState.trackIdx + 1) % VILLA_TRACKS.length;
        startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, nextIdx, jbState.mode === "shuffle" ? "shuffle" : "order");
        back();
      } else if (act === "stop" && loc) {
        stopJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z);
        back();
      } else if (act === "fx" && loc) {
        openLiveFxMenu(player, loc, back);
      } else if (act === "lights") {
        world.setDynamicProperty(DISCO_LIGHTS_KEY, !lightsOn);
        player.sendMessage(`§d[DISCOTECA] Luces ambientales ${!lightsOn ? "§aACTIVADAS" : "§cDESACTIVADAS"}§d.`);
        back();
      } else if (act === "toggle_req") {
        world.setDynamicProperty(DISCO_REQUESTS_KEY, !reqOn);
        player.sendMessage(`§d[DISCOTECA] Peticiones al DJ ${!reqOn ? "§aACTIVADAS" : "§cDESACTIVADAS"}§d.`);
        back();
      } else if (act === "announce" && loc) {
        const last = Number(world.getDynamicProperty(DISCO_LAST_ANNOUNCE_KEY) || 0);
        const now = Date.now();
        if (now - last < ANNOUNCE_COOLDOWN_MS) {
          const mins = Math.ceil((ANNOUNCE_COOLDOWN_MS - (now - last)) / 60000);
          player.sendMessage(`§e[DISCOTECA] Espera ${mins} min para volver a anunciar fiesta.`);
          back();
          return;
        }
        world.setDynamicProperty(DISCO_LAST_ANNOUNCE_KEY, now);
        world.sendMessage(
          `§d§l[FIESTA EN LA DISCOTECA!]§r §e${player.name} §festa poniendo musica ahora en §bX:${loc.x}, Y:${loc.y}, Z:${loc.z}§f!`
        );
        if (discoCtx && typeof discoCtx.sendDiscordEvent === "function") {
          discoCtx.sendDiscordEvent(
            "avisos",
            "Fiesta en la Discoteca!",
            `**DJ:** ${player.name}\n**Ubicacion:** \`X:${loc.x}, Y:${loc.y}, Z:${loc.z}\`\nVengan a bailar y pedir sus canciones!`,
            15277667
          );
        }
        back();
      } else if (act === "party") {
        openPartyControlMenu(player, back);
      } else if (act === "request_song" && loc) {
        openSongPickerMenu(player, loc, true, back);
      } else if (act === "drinks") {
        openDrinksMenu(player, canManage, back);
      } else if (act === "mute") {
        stopRawPartyAudioForPlayer(player);
        player.sendMessage("§7[DISCOTECA] Silenciaste la musica en tu dispositivo.");
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}

function openLiveFxMenu(player, loc, goBack) {
  const form = new ActionFormData()
    .title("§6[EFECTOS EN VIVO Y HORA LOCA]§r")
    .body("§fDispara efectos en el momento exacto del drop de la cancion!")
    .button("§6[ACTIVAR HORA LOCA (30s)]", "textures/items/nether_star")
    .button("§c[Fuego del Escenario]", "textures/items/fireworks")
    .button("§e[Explosion de Confeti]", "textures/items/glowstone_dust")
    .button("§b[Bomba de Niebla]", "textures/items/paper")
    .button("§a[Hacer Llover Esmeraldas (10 Em)]", "textures/items/emerald")
    .button("§7[Volver]", "textures/items/arrow");

  const back = () => openLiveFxMenu(player, loc, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) { triggerHoraLoca(player, loc); back(); }
    else if (res.selection === 1) { triggerStageFlames(loc, true); back(); }
    else if (res.selection === 2) { triggerStageConfetti(loc); back(); }
    else if (res.selection === 3) { triggerStageFog(loc); back(); }
    else if (res.selection === 4) { triggerMakeItRain(player); back(); }
    else goBack();
  });
}

function openPartyControlMenu(player, goBack) {
  const pid = getPartyId();
  const fee = getEntryFee();
  const freeOn = isFreeEntryOn();
  const inLoc = getDiscoInLoc();
  const outLoc = getDiscoOutLoc();
  const vips = getVips();

  const form = new ActionFormData()
    .title("§e[CONTROL DE FIESTA Y PORTEROS]§r")
    .body(
      `§fFiesta actual: §d#${pid} §7| Brazaletes: §a${countActivePasses()}\n` +
      `§fEntrada: ${freeOn ? "§aGRATIS (Entrada Libre)" : `§e${fee} Esmeraldas`} §7(90% Gerente / 10% Boveda)\n` +
      `§fPunto Interior: ${inLoc ? `§aX:${inLoc.x}, Y:${inLoc.y}, Z:${inLoc.z}` : "§cSin fijar"}\n` +
      `§fPunto Exterior: ${outLoc ? `§aX:${outLoc.x}, Y:${outLoc.y}, Z:${outLoc.z}` : "§cSin fijar"}\n` +
      `§fVIPs gratis: §b${vips.length}`
    )
    .button("§c[Terminar Fiesta / Reiniciar Brazaletes]", "textures/blocks/barrier")
    .button(freeOn ? "§a[Entrada Libre: ON]" : "§7[Entrada Libre: OFF]", "textures/items/emerald")
    .button(`§e[Cambiar Precio Entrada (${fee} Em)]`, "textures/items/gold_ingot")
    .button(`§b[Lista VIP (${vips.length})]`, "textures/items/name_tag")
    .button("§a[Fijar Punto Interior (Aqui)]", "textures/items/compass_item")
    .button("§7[Fijar Punto Exterior (Aqui)]", "textures/items/compass_item")
    .button("§7[Volver]", "textures/items/arrow");

  const back = () => openPartyControlMenu(player, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) {
      const nextId = pid + 1;
      try {
        world.setDynamicProperty(DISCO_PARTY_ID_KEY, nextId);
        saveJson(DISCO_PASSES_KEY, {});
      } catch (e) {}
      world.sendMessage(`§d[DISCOTECA] §e${player.name} §fcerro la Fiesta #${pid}. Los brazaletes fueron reiniciados para la §dFiesta #${nextId}§f!`);
      back();
    } else if (res.selection === 1) {
      try { world.setDynamicProperty(DISCO_FREE_ENTRY_KEY, !freeOn); } catch (e) {}
      player.sendMessage(`§d[DISCOTECA] Entrada Libre ${!freeOn ? "§aACTIVADA" : "§cDESACTIVADA"}§d.`);
      back();
    } else if (res.selection === 2) {
      const modal = new ModalFormData()
        .title("§e[PRECIO DE ENTRADA]§r")
        .textField("Esmeraldas por entrada (1 a 64)", "Ej: 10", String(fee));
      showFormSafely(player, modal).then((mr) => {
        if (mr && !mr.canceled && mr.formValues) {
          const val = Math.max(1, Math.min(64, parseInt(String(mr.formValues[0]).trim(), 10) || fee));
          try { world.setDynamicProperty(DISCO_ENTRY_FEE_KEY, val); } catch (e) {}
          player.sendMessage(`§a[DISCOTECA] Entrada actualizada a §e${val} Esmeraldas§a!`);
        }
        back();
      });
    } else if (res.selection === 3) {
      openVipListMenu(player, back);
    } else if (res.selection === 4) {
      const p = saveLocProp(DISCO_IN_LOC_KEY, player.dimension.id, player.location.x, player.location.y, player.location.z);
      player.sendMessage(`§a[DISCOTECA] Punto Interior fijado en X:${p.x}, Y:${p.y}, Z:${p.z}!`);
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
      back();
    } else if (res.selection === 5) {
      const p = saveLocProp(DISCO_OUT_LOC_KEY, player.dimension.id, player.location.x, player.location.y, player.location.z);
      player.sendMessage(`§a[DISCOTECA] Punto Exterior fijado en X:${p.x}, Y:${p.y}, Z:${p.z}!`);
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
      back();
    } else {
      goBack();
    }
  });
}

function openVipListMenu(player, goBack) {
  const vips = getVips();
  const form = new ActionFormData()
    .title("§b[LISTA VIP - PASAN GRATIS]§r")
    .body(vips.length === 0 ? "§7No hay VIPs registrados todavia." : `§fVIPs: §b${vips.join(", ")}`);
  form.button("§a[+ Agregar VIP]", "textures/items/emerald");
  for (const v of vips) {
    form.button(`§c[-] Quitar ${v}`, "textures/blocks/barrier");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openVipListMenu(player, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) {
      const modal = new ModalFormData()
        .title("§a[AGREGAR VIP]§r")
        .textField("Nombre exacto del jugador", "Ej: NombreJugador", "");
      showFormSafely(player, modal).then((mr) => {
        if (mr && !mr.canceled && mr.formValues) {
          const name = String(mr.formValues[0] || "").trim().toLowerCase();
          if (name && !vips.includes(name)) {
            vips.push(name);
            saveJson(DISCO_VIPS_KEY, vips);
            player.sendMessage(`§a[VIP] §e${name} §fahora entra gratis a la Discoteca!`);
          }
        }
        back();
      });
    } else if (res.selection <= vips.length) {
      const removed = vips[res.selection - 1];
      saveJson(DISCO_VIPS_KEY, vips.filter((x) => x !== removed));
      player.sendMessage(`§e[VIP] §f${removed} fue removido de la lista VIP.`);
      back();
    } else {
      goBack();
    }
  });
}

function openSongPickerMenu(player, loc, isPaidRequest, goBack) {
  const form = new ActionFormData()
    .title(isPaidRequest ? "§e[PEDIR CANCION - 1 Em]§r" : "§e[ELEGIR CANCION]§r")
    .body(isPaidRequest ? "§fCuesta §a1 Esmeralda§f (va al Gerente/DJ o a la Boveda):" : "§fSelecciona la pista para la Discoteca:");
  for (const t of VILLA_TRACKS) {
    form.button(`§f${t.title}`, "textures/items/record_cat");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection >= VILLA_TRACKS.length) {
      goBack();
      return;
    }
    const idx = res.selection;
    if (isPaidRequest) {
      if (!consumePlainEmeralds(player, 1)) {
        player.sendMessage("§c[DISCOTECA] Necesitas 1 Esmeralda para pedir una cancion al DJ.");
        goBack();
        return;
      }
      creditManagerOrVault(1, `Peticion de cancion de ${player.name}`);
      world.sendMessage(`§d[DJ] §e${player.name} §fpidio: §a${VILLA_TRACKS[idx].title}§f!`);
    }
    startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, idx, "order");
    goBack();
  });
}

function openDrinksMenu(player, canManage, goBack) {
  const form = new ActionFormData()
    .title("§b[BARRA DE TRAGOS]§r")
    .body(
      `§fCada trago cuesta §a${DRINK_PRICE} Esmeraldas §7(90% Gerente / 10% Boveda).\n` +
      `§7Te entrega una §ebotella bebible§7: el efecto y el roleo se activan al beberla!\n` +
      `§8Tip: con 2+ tragos en 5 min tu baile suelta chispas y notas en la pista.`
    );
  for (const d of DISCO_DRINKS) {
    form.button(`${d.itemName} §7(${d.effectDesc})`, "textures/items/potion_bottle_drinkable");
  }
  form.button("§6[Invitar Ronda a Toda la Pista]", "textures/items/gold_ingot");
  if (canManage) {
    form.button("§e[Bartender: Preparar Botellas de Agua]", "textures/items/potion_bottle_drinkable");
  }
  form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");

  const backDrinks = () => openDrinksMenu(player, canManage, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) {
      if (typeof goBack === "function") goBack();
      return;
    }
    const sel = res.selection;
    if (sel < DISCO_DRINKS.length) {
      const drink = DISCO_DRINKS[sel];
      if (!consumePlainEmeralds(player, DRINK_PRICE)) {
        player.sendMessage(`§c[BARRA] Necesitas ${DRINK_PRICE} Esmeraldas.`);
        backDrinks();
        return;
      }
      splitClubRevenue(DRINK_PRICE, true, `Trago vendido a ${player.name}`);
      giveItemSafe(player, createDiscoDrinkItem(drink));
      player.sendMessage(`§b[BARRA] §fServido! Recibiste ${drink.itemName}§f. Bebelo cuando quieras!`);
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
      backDrinks();
    } else if (sel === DISCO_DRINKS.length) {
      openRoundMenu(player, backDrinks);
    } else if (canManage && sel === DISCO_DRINKS.length + 1) {
      openBartenderPrepMenu(player, backDrinks);
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}

function getRoundTargets(player) {
  const loc = getDiscoLoc();
  if (loc) return getPlayersNearDisco(loc, 16);
  const out = [];
  const rSq = 14 * 14;
  for (const p of world.getAllPlayers()) {
    if (!p || !p.isValid() || p.dimension.id !== player.dimension.id) continue;
    const dx = p.location.x - player.location.x;
    const dy = p.location.y - player.location.y;
    const dz = p.location.z - player.location.z;
    if (dx * dx + dy * dy + dz * dz <= rSq) out.push(p);
  }
  return out;
}

function openRoundMenu(player, goBack) {
  const targets = getRoundTargets(player);
  const cost = targets.length * DRINK_PRICE;
  const form = new ActionFormData()
    .title("§6[INVITAR RONDA VIP]§r")
    .body(
      `§fJugadores en la pista: §a${targets.length}\n` +
      `§fCosto total: §e${cost} Esmeraldas §7(${DRINK_PRICE} Em x ${targets.length})\n` +
      `§fElige el trago para repartir a TODOS:`
    );
  for (const d of DISCO_DRINKS) {
    form.button(`${d.itemName} §7(${cost} Em)`, "textures/items/potion_bottle_drinkable");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined || res.selection >= DISCO_DRINKS.length) {
      goBack();
      return;
    }
    const freshTargets = getRoundTargets(player);
    const freshCost = freshTargets.length * DRINK_PRICE;
    if (freshTargets.length === 0) {
      player.sendMessage("§c[BARRA] No hay jugadores en la pista.");
      goBack();
      return;
    }
    if (!consumePlainEmeralds(player, freshCost)) {
      player.sendMessage(`§c[BARRA] Necesitas ${freshCost} Esmeraldas para esta ronda.`);
      goBack();
      return;
    }
    const drink = DISCO_DRINKS[res.selection];
    splitClubRevenue(freshCost, freshCost < 10, `Ronda VIP de ${player.name} (${freshTargets.length}x)`);
    for (const t of freshTargets) {
      giveItemSafe(t, createDiscoDrinkItem(drink));
      try { t.playSound("random.levelup", { volume: 0.7, pitch: 1.3 }); } catch (e) {}
      try {
        t.dimension.spawnParticle("minecraft:totem_particle", {
          x: t.location.x,
          y: t.location.y + 1.3,
          z: t.location.z
        });
      } catch (e) {}
    }
    world.sendMessage(`§6§l[RONDA VIP!]§r §e${player.name} §finvito una ronda de ${drink.itemName} §fa toda la pista (${freshTargets.length} jugadores)! SALUD!`);
    goBack();
  });
}

function openBartenderPrepMenu(player, goBack) {
  const waterCount = countPlainWaterBottles(player);
  const form = new ActionFormData()
    .title("§e[BARTENDER: PREPARAR TRAGOS]§r")
    .body(
      `§fBotellas de agua en tu inventario: §b${waterCount}\n` +
      `§7Convierte hasta §e8 botellas de agua§7 en tragos oficiales listos para entregar en la barra o guardar en un §aCofre-Tienda§7!`
    );
  for (const d of DISCO_DRINKS) {
    form.button(`§ePreparar ${d.itemName}`, "textures/items/potion_bottle_drinkable");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined || res.selection >= DISCO_DRINKS.length) {
      goBack();
      return;
    }
    const drink = DISCO_DRINKS[res.selection];
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) {
      goBack();
      return;
    }
    let converted = 0;
    for (let i = 0; i < inv.size && converted < 8; i++) {
      const it = inv.getItem(i);
      if (!isPlainWaterBottle(it)) continue;
      inv.setItem(i, createDiscoDrinkItem(drink));
      converted++;
    }
    if (converted === 0) {
      player.sendMessage("§c[BARTENDER] No tienes botellas de agua simples en tu inventario.");
    } else {
      player.sendMessage(
        `§a[BARTENDER] Preparaste §e${converted}x ${drink.itemName}§a! ` +
        `§7Puedes repartirlas o meterlas en un Cofre-Tienda de la barra.`
      );
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.25 }); } catch (e) {}
    }
    goBack();
  });
}

export function openAdminDiscotecaMenu(admin, callbacks, goBack) {
  try {
    if (!admin || !admin.isValid()) return;
    const mgr = getDiscoManagerName();
    const loc = getDiscoLoc();
    const form = new ActionFormData()
      .title("§d[ADMIN - DISCOTECA]§r")
      .body(
        `§fGerente / Dueno: §e${mgr || "Sin asignar"}\n` +
        `§fTocadiscos Disco: ${loc ? `§aX:${loc.x}, Y:${loc.y}, Z:${loc.z}` : "§cSin fijar"}\n\n` +
        `§7Comandos para tus 4 NPCs (al interactuar):\n` +
        `§b/execute as @initiator run scriptevent villa:disco_entrada\n` +
        `§b/execute as @initiator run scriptevent villa:disco_salida\n` +
        `§b/execute as @initiator run scriptevent villa:disco_dj\n` +
        `§b/execute as @initiator run scriptevent villa:disco_bar`
      )
      .button("§e[Asignar Gerente / Dueno DJ]", "textures/items/name_tag")
      .button("§a[Fijar Tocadiscos (Mirar o Cerca)]", "textures/items/record_cat")
      .button("§d[Abrir Panel DJ / Discoteca]", "textures/items/fireworks")
      .button("§7[Volver]", "textures/items/arrow");

    const back = () => openAdminDiscotecaMenu(admin, callbacks, goBack);
    showFormSafely(admin, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        const players = world.getAllPlayers().filter((p) => p && p.isValid());
        const names = players.map((p) => p.name);
        names.unshift("(Quitar gerente / usar nombre abajo)");
        const modal = new ModalFormData()
          .title("§e[GERENTE DE DISCOTECA]§r")
          .dropdown("Jugador conectado", names, 0)
          .textField("O nombre exacto (vacio = quitar)", "Ej: NombreJugador", mgr);
        showFormSafely(admin, modal).then((mr) => {
          if (mr && !mr.canceled && mr.formValues) {
            const idx = Number(mr.formValues[0]) || 0;
            const typed = String(mr.formValues[1] || "").trim();
            const chosen = idx > 0 ? names[idx] : typed;
            world.setDynamicProperty(DISCO_MANAGER_KEY, chosen);
            admin.sendMessage(
              chosen
                ? `§a[DISCOTECA] §e${chosen} §fahora es el Gerente / Dueno DJ!`
                : "§e[DISCOTECA] Gerente retirado (solo Admins)."
            );
          }
          back();
        });
      } else if (res.selection === 1) {
        try {
          let foundBlk = null;
          const hit = admin.getBlockFromViewDirection({ maxDistance: 10 });
          if (hit?.block && hit.block.typeId === "minecraft:jukebox") {
            foundBlk = hit.block;
          } else {
            const dim = admin.dimension;
            const ax = Math.floor(admin.location.x);
            const ay = Math.floor(admin.location.y);
            const az = Math.floor(admin.location.z);
            let bestDistSq = Infinity;
            for (let dx = -5; dx <= 5; dx++) {
              for (let dy = -2; dy <= 3; dy++) {
                for (let dz = -5; dz <= 5; dz++) {
                  try {
                    const b = dim.getBlock({ x: ax + dx, y: ay + dy, z: az + dz });
                    if (b && b.typeId === "minecraft:jukebox") {
                      const dsq = dx * dx + dy * dy + dz * dz;
                      if (dsq < bestDistSq) {
                        bestDistSq = dsq;
                        foundBlk = b;
                      }
                    }
                  } catch (err) {}
                }
              }
            }
          }
          if (!foundBlk) {
            admin.sendMessage("§c[DISCOTECA] Mira o acercate (5 bloques) a un Tocadiscos, o tocalo con el Reloj y pulsa [Admin: Fijar como Tocadiscos Disco].");
          } else {
            setDiscoLoc(admin, foundBlk.dimension.id, foundBlk.location.x, foundBlk.location.y, foundBlk.location.z);
          }
        } catch (e) {}
        back();
      } else if (res.selection === 2) {
        openDiscotecaMenu(admin, true, back);
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}
