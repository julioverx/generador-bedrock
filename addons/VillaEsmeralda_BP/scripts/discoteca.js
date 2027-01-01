import { world, system, ItemStack, MolangVariableMap, BlockPermutation } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";
import {
  VILLA_TRACKS,
  VILLA_DISCO_MIXES,
  startJukeboxExternal,
  stopJukeboxExternal,
  getJukeboxStateAt,
  stopRawPartyAudioForPlayer
} from "./music.js";

// ============================================================
// VILLA ESMERALDA - DISCOTECA NOMADIX (4 NPCs + 6 FIESTA FX)
// - 4 NPCs:
//   * Portero Entrada (villa:disco_entrada / villa:disco_portero)
//   * Portero Salida  (villa:disco_salida)
//   * DJ              (villa:disco_dj / villa:disco)
//   * Bartender       (villa:disco_bar)
// - Cover default 10 Em (90% Gerente / 10% Boveda) with
//   party-session wristbands valid until the party ends.
// - 3D NOMADIX Club Zone (Esquina A -> Esquina B) covering
//   both floors for automatic "Bienvenido a NOMADIX" title,
//   full-club FX, Hora Loca, Rounds & Shot de Tequila piche.
// - 8 official drinks: 5 hard (3 Em each), Vino (3 Em, sin alcoholismo),
//   Champan VIP (9 Em, vuelo 10 min en NOMADIX, sin alcoholismo),
//   y Shot de Tequila piche (128 Em).
// - Precios desde 2 Em. Reparto universal:
//   * Jugador normal: ~2/3 Gerente / resto Boveda (2->1/1, 3->2/1)
//   * Gerente o Admin: 50% Gerente / 50% Boveda
// - Laseres de colores en movimiento + Faro en el techo + Cohetes
//   desde techo/adentro/ambos + Pista LED + Propina al DJ (64 Em).
// - Logros [Bebedor Profesional] y [Borracho] (veneno+wither cada 2 dias).
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const DISCO_MANAGER_KEY = "villa_disco_manager";
const DISCO_LOC_KEY = "villa_disco_loc";
const DISCO_ZONE_KEY = "villa_disco_zone";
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
const DISCO_FACADE_GLOW_KEY = "villa_disco_facade_glow";
const DISCO_ROOF_BEACON_KEY = "villa_disco_roof_beacon";
const DISCO_FIREWORK_MODE_KEY = "villa_disco_fw_mode";
const DISCO_LED_ON_KEY = "villa_disco_led_on";
const DISCO_LED_ZONE_KEY = "villa_disco_led_zone";
const DISCO_LED_ORIGINALS_KEY = "villa_disco_led_originals";
const DISCO_LED_ACTIVE_KEY = "villa_disco_led_active";
const DISCO_DRINK_STATS_KEY = "villa_disco_drink_stats";
const CHAMPAGNE_MAYFLY_PROP = "villa_champagne_mayfly";

// Official NOMADIX 2-floor interior bounding box (Floor 1: Y=63, Floor 2: Y=67, Ceiling: Y=71)
const NOMADIX_DEFAULT_ZONE = {
  dimId: "minecraft:overworld",
  minX: 1666,
  maxX: 1683,
  minY: 63,
  maxY: 70,
  minZ: -1219,
  maxZ: -1205
};

const ANNOUNCE_COOLDOWN_MS = 15 * 60 * 1000;
const HORA_LOCA_COOLDOWN_MS = 3 * 60 * 1000;
const RAIN_COOLDOWN_MS = 20 * 1000;
const WELCOME_COOLDOWN_MS = 30 * 1000;
const DRINK_WINDOW_MS = 10 * 60 * 1000;
const REQUEST_PRICE = 2;
const DRINK_PRICE = 3;
const CHAMPAGNE_PRICE = 9;
const TIP_DJ_PRICE = 64; // 1 stack of Emeralds
const CHAMPAGNE_FLIGHT_MS = 10 * 60 * 1000; // 10 real minutes
const TEQUILA_PICHE_PRICE = 128; // 2 stacks of Emeralds
const BEBEDOR_PRO_DRINKS = 15;
const BORRACHO_SPENT_EM = 200;
const BORRACHO_DRINKS = 40;
const BORRACHO_POISON_INTERVAL_DAYS = 2;
const BORRACHO_SOBER_CURE_DAYS = 7;
const BORRACHO_SOBER_CURE_MS = BORRACHO_SOBER_CURE_DAYS * 24 * 60 * 60 * 1000; // 7 REAL days
const REAL_DAY_TZ_OFFSET_MS = 4 * 60 * 60 * 1000; // UTC-4 calendar day boundary
const BEBEDOR_PRO_DISCOUNT_MULT = 0.9; // ~10% discount on drinks while party & day are active
const MAX_DISCO_SPAN_XZ = 40;
const MAX_DISCO_SPAN_Y = 24;
const MAX_LED_SPAN = 10;

// Vivid neon Molang colors for minecraft:colored_flame_particle (zero RP changes needed!)
const LASER_PALETTE_RGB = [
  { red: 0.0, green: 0.95, blue: 1.0 },  // Cyan
  { red: 1.0, green: 0.05, blue: 0.95 }, // Magenta
  { red: 1.0, green: 0.92, blue: 0.0 },  // Yellow
  { red: 0.1, green: 1.0, blue: 0.25 },  // Lime
  { red: 1.0, green: 0.12, blue: 0.15 }, // Red
  { red: 0.15, green: 0.35, blue: 1.0 }  // Royal Blue
];

const LASER_MOLANGS = LASER_PALETTE_RGB.map((c) => {
  const m = new MolangVariableMap();
  m.setColorRGB("variable.color", c);
  return m;
});

const LED_BLOCK_IDS = [
  "minecraft:magenta_concrete",
  "minecraft:cyan_concrete",
  "minecraft:lime_concrete",
  "minecraft:yellow_concrete",
  "minecraft:red_concrete",
  "minecraft:blue_concrete",
  "minecraft:purple_concrete",
  "minecraft:orange_concrete"
];

const LED_UNSAFE_SUBSTRINGS = [
  "air", "water", "lava", "chest", "barrel", "hopper", "shulker", "jukebox",
  "furnace", "smoker", "dropper", "dispenser", "beacon", "sign", "door", "bed",
  "torch", "lantern", "barrier", "bedrock", "deny", "allow", "border", "command",
  "spawner", "portal", "lectern", "anvil", "enchanting", "brewing", "cauldron"
];

const DISCO_DRINK_PROP = "villa_disco_drink";
const DISCO_DRINK_LORE_TAG = "Trago Oficial NOMADIX";

const DISCO_DRINKS = [
  {
    id: "anis",
    price: DRINK_PRICE,
    countsForAlcoholic: true,
    itemName: "§aAnis Jumbera con Gatorade",
    label: "Anis Jumbera con Gatorade",
    effectDesc: "Vel I + Salto I (2m) + Mareo (12s)",
    particle: "minecraft:villager_happy",
    effects: [
      { id: "speed", dur: 2400, amp: 0 },
      { id: "jump_boost", dur: 2400, amp: 0 },
      { id: "nausea", dur: 240, amp: 0 }
    ]
  },
  {
    id: "ron_cola",
    price: DRINK_PRICE,
    countsForAlcoholic: true,
    itemName: "§6Ron con Coca-Cola",
    label: "Ron con Coca-Cola",
    effectDesc: "Res. Fuego (3m) + Fuerza I (90s) + Mareo (15s)",
    particle: "minecraft:basic_flame_particle",
    effects: [
      { id: "fire_resistance", dur: 3600, amp: 0 },
      { id: "strength", dur: 1800, amp: 0 },
      { id: "nausea", dur: 300, amp: 0 }
    ]
  },
  {
    id: "carta_roja",
    price: DRINK_PRICE,
    countsForAlcoholic: true,
    itemName: "§cCarta Roja",
    label: "Carta Roja",
    effectDesc: "Mareo Fuerte (30s) + Regen II (30s) + Vel II (60s)",
    particle: "minecraft:heart_particle",
    effects: [
      { id: "nausea", dur: 600, amp: 1 },
      { id: "regeneration", dur: 600, amp: 1 },
      { id: "speed", dur: 1200, amp: 1 }
    ]
  },
  {
    id: "buchannas",
    price: DRINK_PRICE,
    countsForAlcoholic: true,
    itemName: "§bBuchannas 18 A",
    label: "Buchannas 18 A",
    effectDesc: "Caida Lenta (2m) + Vision Noct. (3m) + Mareo (18s)",
    particle: "minecraft:endrod",
    effects: [
      { id: "slow_falling", dur: 2400, amp: 0 },
      { id: "night_vision", dur: 3600, amp: 0 },
      { id: "nausea", dur: 360, amp: 0 }
    ]
  },
  {
    id: "old_parr",
    price: DRINK_PRICE,
    countsForAlcoholic: true,
    itemName: "§eOld Parr 22 A",
    label: "Old Parr 22 A",
    effectDesc: "Mareo Intenso (45s) + Lentitud (20s) + Res I + Fuerza I (90s)",
    particle: "minecraft:basic_flame_particle",
    effects: [
      { id: "nausea", dur: 900, amp: 1 },
      { id: "slowness", dur: 400, amp: 0 },
      { id: "resistance", dur: 1800, amp: 0 },
      { id: "strength", dur: 1800, amp: 0 }
    ]
  },
  {
    id: "vino",
    price: DRINK_PRICE,
    countsForAlcoholic: false,
    itemName: "§5Vino de la Villa",
    label: "Vino de la Villa",
    effectDesc: "Mareo suave (20s) + Regen I (15s)",
    particle: "minecraft:heart_particle",
    effects: [
      { id: "nausea", dur: 400, amp: 0 },
      { id: "regeneration", dur: 300, amp: 0 }
    ]
  },
  {
    id: "champan",
    price: CHAMPAGNE_PRICE,
    countsForAlcoholic: false,
    isChampagne: true,
    itemName: "§eChampan VIP",
    label: "Champan VIP",
    effectDesc: "Vuelo en NOMADIX (10 min reales!)",
    particle: "minecraft:endrod",
    effects: [
      { id: "slow_falling", dur: 200, amp: 0 }
    ]
  },
  {
    id: "tequila_piche",
    isSpecialGroup: true,
    countsForAlcoholic: true,
    price: TEQUILA_PICHE_PRICE,
    itemName: "§4Shot de Tequila piche",
    label: "Shot de Tequila piche",
    effectDesc: "CAOS TOTAL: Ceguera + Mareo + Veneno + Glitch!",
    particle: "minecraft:basic_flame_particle",
    effects: [
      { id: "nausea", dur: 1000, amp: 1 },
      { id: "blindness", dur: 300, amp: 0 },
      { id: "darkness", dur: 400, amp: 0 },
      { id: "poison", dur: 160, amp: 0 },
      { id: "slowness", dur: 400, amp: 1 },
      { id: "levitation", dur: 30, amp: 0 }
    ]
  }
];

const REGULAR_DRINKS = DISCO_DRINKS.filter((d) => !d.isSpecialGroup);
const TEQUILA_PICHE = DISCO_DRINKS.find((d) => d.id === "tequila_piche");

let discoCtx = null;
const playerDrinkHistory = new Map();
const champagneFlightMap = new Map();
const discoDraftCornerA = new Map();
const ledDraftCornerA = new Map();
const playersInsideNomadix = new Set();
const nomadixWelcomeCooldown = new Map();
let discoShowTick = 0;
let discoBallAngle = 0;
let laserAngle = 0;
let ledPhase = 0;
let horaLocaUntilMs = 0;
let horaLocaLastMs = 0;
let rainLastMs = 0;

// ============================================================
// STORAGE & ZONE HELPERS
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

function getDiscoZone() {
  try {
    const raw = world.getDynamicProperty(DISCO_ZONE_KEY);
    if (!raw || typeof raw !== "string") return null;
    const z = JSON.parse(raw);
    if (
      !z || !z.dimId ||
      typeof z.minX !== "number" || typeof z.maxX !== "number" ||
      typeof z.minY !== "number" || typeof z.maxY !== "number" ||
      typeof z.minZ !== "number" || typeof z.maxZ !== "number"
    ) return null;
    return z;
  } catch (e) {
    return null;
  }
}

function saveDiscoZone(zone) {
  try { world.setDynamicProperty(DISCO_ZONE_KEY, JSON.stringify(zone)); } catch (e) {}
}

function isInsideDiscoZone(zone, dimId, loc) {
  if (!zone || !loc || zone.dimId !== dimId) return false;
  const x = Math.floor(loc.x);
  const y = Math.floor(loc.y);
  const z = Math.floor(loc.z);
  return (
    x >= zone.minX && x <= zone.maxX &&
    y >= zone.minY && y <= zone.maxY &&
    z >= zone.minZ && z <= zone.maxZ
  );
}

function isFacadeGlowOn() {
  const raw = world.getDynamicProperty(DISCO_FACADE_GLOW_KEY);
  return raw === undefined ? true : Boolean(raw);
}

function isRoofBeaconOn() {
  const raw = world.getDynamicProperty(DISCO_ROOF_BEACON_KEY);
  return raw === undefined ? true : Boolean(raw);
}

function getFireworkMode() {
  const raw = String(world.getDynamicProperty(DISCO_FIREWORK_MODE_KEY) || "techo");
  if (raw === "adentro" || raw === "ambos" || raw === "techo") return raw;
  return "techo";
}

function cycleFireworkMode() {
  const cur = getFireworkMode();
  const next = cur === "techo" ? "adentro" : (cur === "adentro" ? "ambos" : "techo");
  try { world.setDynamicProperty(DISCO_FIREWORK_MODE_KEY, next); } catch (e) {}
  return next;
}

function getFireworkModeLabel(mode = getFireworkMode()) {
  if (mode === "adentro") return "Adentro";
  if (mode === "ambos") return "Ambos";
  return "Techo";
}

function isLedFloorOn() {
  return world.getDynamicProperty(DISCO_LED_ON_KEY) === true;
}

function getLedZone() {
  try {
    const raw = world.getDynamicProperty(DISCO_LED_ZONE_KEY);
    if (!raw || typeof raw !== "string") return null;
    const z = JSON.parse(raw);
    if (
      !z || !z.dimId ||
      typeof z.minX !== "number" || typeof z.maxX !== "number" ||
      typeof z.y !== "number" ||
      typeof z.minZ !== "number" || typeof z.maxZ !== "number"
    ) return null;
    return z;
  } catch (e) {
    return null;
  }
}

function isLedBlockSafe(typeId) {
  if (!typeId) return false;
  const low = String(typeId).toLowerCase();
  return !LED_UNSAFE_SUBSTRINGS.some((bad) => low.includes(bad));
}

function snapshotLedZone(zone) {
  if (!zone) return 0;
  try {
    const dim = world.getDimension(zone.dimId);
    const snap = [];
    for (let x = zone.minX; x <= zone.maxX; x++) {
      for (let z = zone.minZ; z <= zone.maxZ; z++) {
        try {
          const blk = dim.getBlock({ x, y: zone.y, z });
          if (!blk) continue;
          const tId = blk.typeId;
          if (!isLedBlockSafe(tId)) continue;
          let states = null;
          try {
            const st = blk.permutation?.getAllStates?.();
            if (st && Object.keys(st).length > 0) states = st;
          } catch (e) {}
          snap.push({ x, z, t: tId, s: states });
        } catch (e) {}
      }
    }
    saveJson(DISCO_LED_ORIGINALS_KEY, { dimId: zone.dimId, y: zone.y, blocks: snap });
    return snap.length;
  } catch (e) {
    return 0;
  }
}

function restoreLedFloor() {
  try {
    if (world.getDynamicProperty(DISCO_LED_ACTIVE_KEY) !== true) return 0;
    const data = loadJson(DISCO_LED_ORIGINALS_KEY, null);
    if (!data || !data.dimId || !Array.isArray(data.blocks)) {
      try { world.setDynamicProperty(DISCO_LED_ACTIVE_KEY, false); } catch (e) {}
      return 0;
    }
    const dim = world.getDimension(data.dimId);
    let restored = 0;
    for (const b of data.blocks) {
      try {
        const blk = dim.getBlock({ x: b.x, y: data.y, z: b.z });
        if (!blk) continue;
        const perm = b.s ? BlockPermutation.resolve(b.t, b.s) : BlockPermutation.resolve(b.t);
        blk.setPermutation(perm);
        restored++;
      } catch (e) {}
    }
    try { world.setDynamicProperty(DISCO_LED_ACTIVE_KEY, false); } catch (e) {}
    return restored;
  } catch (e) {
    return 0;
  }
}

function stepLedFloor(inHoraLoca) {
  const zone = getLedZone();
  if (!zone) return;
  const orig = loadJson(DISCO_LED_ORIGINALS_KEY, null);
  if (!orig || !Array.isArray(orig.blocks) || orig.blocks.length === 0) return;

  try {
    const dim = world.getDimension(orig.dimId);
    ledPhase = (ledPhase + 1) % 64;
    const mode = Math.floor(ledPhase / 8) % 3; // 0=checker, 1=wave, 2=rings
    const cx = (zone.minX + zone.maxX) / 2;
    const cz = (zone.minZ + zone.maxZ) / 2;
    const paletteLen = LED_BLOCK_IDS.length;

    for (const b of orig.blocks) {
      let colorIdx = 0;
      if (mode === 0) {
        colorIdx = ((b.x + b.z) % 2 === 0)
          ? (ledPhase % paletteLen)
          : ((ledPhase + (inHoraLoca ? 3 : 4)) % paletteLen);
      } else if (mode === 1) {
        colorIdx = Math.abs(b.x - zone.minX + b.z - zone.minZ + ledPhase) % paletteLen;
      } else {
        const dist = Math.round(Math.hypot(b.x - cx, b.z - cz));
        colorIdx = Math.abs(dist + ledPhase) % paletteLen;
      }
      try {
        const blk = dim.getBlock({ x: b.x, y: orig.y, z: b.z });
        if (blk) blk.setType(LED_BLOCK_IDS[colorIdx]);
      } catch (e) {}
    }
    if (world.getDynamicProperty(DISCO_LED_ACTIVE_KEY) !== true) {
      try { world.setDynamicProperty(DISCO_LED_ACTIVE_KEY, true); } catch (e) {}
    }
  } catch (e) {}
}

function getStageBounds(loc) {
  const zone = getDiscoZone();
  if (!zone) return null;

  const rawCx = (zone.minX + zone.maxX + 1) / 2;
  const rawCz = (zone.minZ + zone.maxZ + 1) / 2;

  // Regular particles: inset 1.5 blocks from walls of A -> B
  let minX = zone.minX + 1.5;
  let maxX = zone.maxX - 0.5;
  let minZ = zone.minZ + 1.5;
  let maxZ = zone.maxZ - 0.5;
  if (maxX < minX) { minX = rawCx; maxX = rawCx; }
  if (maxZ < minZ) { minZ = rawCz; maxZ = rawCz; }

  // Explosive totem_particle core: inset 4 blocks so its ~4-block blast NEVER passes through walls/glass
  const coreMinX = zone.minX + 4.0;
  const coreMaxX = zone.maxX - 3.0;
  const coreMinZ = zone.minZ + 4.0;
  const coreMaxZ = zone.maxZ - 3.0;
  const canUseTotem = coreMaxX >= coreMinX && coreMaxZ >= coreMinZ;

  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const floorY = zone.minY + 0.3;
  const floor2Y = zone.minY + 4.3;
  const ceilY = Math.max(zone.minY + 2.5, zone.maxY + 0.4);

  // Flame pillars: inset 2.5 blocks from all 4 walls
  const flameMinX = Math.min(cx, zone.minX + 2.5);
  const flameMaxX = Math.max(cx, zone.maxX - 1.5);
  const flameMinZ = Math.min(cz, zone.minZ + 2.5);
  const flameMaxZ = Math.max(cz, zone.maxZ - 1.5);
  const ballY = Math.min(ceilY - 0.5, zone.minY + 6.4);

  // DJ-forward unit vector (points from Jukebox toward interior dancefloor center)
  let djX = null;
  let djY = null;
  let djZ = null;
  let djDirX = 1;
  let djDirZ = 0;
  if (loc) {
    djX = loc.x + 0.5;
    djY = loc.y + 0.5;
    djZ = loc.z + 0.5;
    const vx = cx - djX;
    const vz = cz - djZ;
    const len = Math.hypot(vx, vz);
    if (len > 0.1) {
      djDirX = vx / len;
      djDirZ = vz / len;
    }
  }

  return {
    dimId: zone.dimId,
    minX,
    maxX,
    minZ,
    maxZ,
    coreMinX: canUseTotem ? coreMinX : cx,
    coreMaxX: canUseTotem ? coreMaxX : cx,
    coreMinZ: canUseTotem ? coreMinZ : cz,
    coreMaxZ: canUseTotem ? coreMaxZ : cz,
    canUseTotem,
    cx,
    cz,
    floorY,
    floor2Y,
    ceilY,
    flameMinX,
    flameMaxX,
    flameMinZ,
    flameMaxZ,
    ballY,
    djX,
    djY,
    djZ,
    djDirX,
    djDirZ,
    hasTwoFloors: zone.maxY - zone.minY >= 5,
    zone
  };
}

function randInBounds(b, yMin, yMax) {
  return {
    x: b.minX + Math.random() * Math.max(0, b.maxX - b.minX),
    y: yMin + Math.random() * Math.max(0, yMax - yMin),
    z: b.minZ + Math.random() * Math.max(0, b.maxZ - b.minZ)
  };
}

function randInCore(b, yMin, yMax) {
  return {
    x: b.coreMinX + Math.random() * Math.max(0, b.coreMaxX - b.coreMinX),
    y: yMin + Math.random() * Math.max(0, yMax - yMin),
    z: b.coreMinZ + Math.random() * Math.max(0, b.coreMaxZ - b.coreMinZ)
  };
}

function showZoneOutline(player, zone) {
  if (!zone) return;
  const dim = world.getDimension(zone.dimId);
  const cx = ((zone.minX + zone.maxX + 1) / 2).toFixed(1);
  const cz = ((zone.minZ + zone.maxZ + 1) / 2).toFixed(1);
  if (player && player.isValid()) {
    player.sendMessage(
      `§b[BORDES NOMADIX] §f(${zone.minX},${zone.minY},${zone.minZ}) -> (${zone.maxX},${zone.maxY},${zone.maxZ})\n` +
      `§7Centro: X:${cx}, Z:${cz} | Tamano: ${zone.maxX - zone.minX + 1}x${zone.maxY - zone.minY + 1}x${zone.maxZ - zone.minZ + 1}`
    );
  }
  const ys = [zone.minY + 0.5, zone.maxY + 0.5];
  for (let pulse = 0; pulse < 6; pulse++) {
    system.runTimeout(() => {
      try {
        for (const y of ys) {
          for (let x = zone.minX; x <= zone.maxX; x += 2) {
            try { dim.spawnParticle("minecraft:endrod", { x: x + 0.5, y, z: zone.minZ + 0.5 }); } catch (e) {}
            try { dim.spawnParticle("minecraft:endrod", { x: x + 0.5, y, z: zone.maxZ + 0.5 }); } catch (e) {}
          }
          for (let z = zone.minZ; z <= zone.maxZ; z += 2) {
            try { dim.spawnParticle("minecraft:villager_happy", { x: zone.minX + 0.5, y, z: z + 0.5 }); } catch (e) {}
            try { dim.spawnParticle("minecraft:villager_happy", { x: zone.maxX + 0.5, y, z: z + 0.5 }); } catch (e) {}
          }
        }
      } catch (e) {}
    }, pulse * 10);
  }
}

function saveLocProp(key, dimId, x, y, z) {
  const obj = { dimId, x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) };
  try { world.setDynamicProperty(key, JSON.stringify(obj)); } catch (e) {}
  return obj;
}

export function setDiscoLoc(actor, dimId, x, y, z) {
  const newLoc = saveLocProp(DISCO_LOC_KEY, dimId, x, y, z);
  if (actor && actor.isValid()) {
    actor.sendMessage(`§a[NOMADIX] Tocadiscos oficial fijado en X:${newLoc.x}, Y:${newLoc.y}, Z:${newLoc.z}!`);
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
  if (raw === undefined || isNaN(n) || n < 2) return 10;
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

function showNomadixWelcome(player, force = false) {
  if (!player || !player.isValid()) return;
  const now = Date.now();
  if (!force) {
    const last = nomadixWelcomeCooldown.get(player.id) || 0;
    if (now - last < WELCOME_COOLDOWN_MS) return;
  }
  nomadixWelcomeCooldown.set(player.id, now);
  const loc = getDiscoLoc();
  const jbState = loc ? getJukeboxStateAt(loc.dimId, loc.x, loc.y, loc.z) : null;
  const sub = jbState
    ? `§aSonando: §e${jbState.title}`
    : `§7Fiesta #${getPartyId()} §8| §eDisfruta la pista y la barra!`;
  try {
    player.onScreenDisplay.setTitle("§d§lBienvenido a NOMADIX§r", {
      subtitle: sub,
      fadeInDuration: 6,
      stayDuration: 50,
      fadeOutDuration: 15
    });
    player.playSound("note.pling", { volume: 0.85, pitch: 1.2 });
  } catch (e) {}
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
    if (notifyEmpty) player.sendMessage("§7[NOMADIX] No tienes ganancias pendientes por cobrar.");
    return;
  }
  delete map[player.name];
  saveJson(DISCO_PAYOUTS_KEY, map);
  giveEmeraldsSafe(player, due);
  player.sendMessage(`§a[NOMADIX] Cobraste §e${due} Esmeraldas §ade ganancias de la Discoteca!`);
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
      mgrOnline.sendMessage(`§a[NOMADIX +${amt} Em] §7${sourceLabel}`);
    }
  } else {
    const map = loadJson(DISCO_PAYOUTS_KEY, {});
    const exactKey = Object.keys(map).find((k) => k.toLowerCase() === mgrName.toLowerCase()) || mgrName;
    map[exactKey] = Math.floor(Number(map[exactKey] || 0)) + amt;
    saveJson(DISCO_PAYOUTS_KEY, map);
  }
}

function splitClubRevenue(totalEm, sourceLabel = "", buyerPlayer = null, buyerIsAdmin = false) {
  const total = Math.max(0, Math.floor(totalEm));
  if (total <= 0) return { tax: 0, net: 0, isStaffSplit: false };

  const isStaff = Boolean(buyerIsAdmin || (buyerPlayer && isDiscoManager(buyerPlayer)));
  // Universal rule:
  // - Manager or Admin pays -> 50% Manager / 50% Vault (total >= 2)
  // - Regular player pays -> ~2/3 Manager / remainder Vault (2->1/1, 3->2/1, 9->6/3, 64->42/22, 128->85/43)
  let net = isStaff ? Math.floor(total / 2) : Math.floor((total * 2) / 3);
  if (total >= 2 && total - net < 1) net = total - 1;
  const tax = Math.max(0, total - net);

  if (tax > 0 && discoCtx && typeof discoCtx.depositToVaultAsync === "function") {
    discoCtx.depositToVaultAsync("minecraft:emerald", tax).catch(() => {});
  }
  if (net > 0) {
    creditManagerOrVault(net, sourceLabel);
  }
  if (isStaff && buyerPlayer && buyerPlayer.isValid()) {
    buyerPlayer.sendMessage(
      `§7[NOMADIX] Reparto staff (50/50): §a${net} Em Gerente §7/ §b${tax} Em Boveda§7.`
    );
  }
  return { tax, net, isStaffSplit: isStaff };
}

// ============================================================
// ALCOHOL STATS, BEBEDOR PRO & BORRACHO SYSTEM
// ============================================================

function getRealDayNumber(nowMs = Date.now()) {
  return Math.floor((nowMs - REAL_DAY_TZ_OFFSET_MS) / (24 * 60 * 60 * 1000));
}

function getDrinkStats() {
  const obj = loadJson(DISCO_DRINK_STATS_KEY, {});
  return obj && typeof obj === "object" ? obj : {};
}

function saveDrinkStats(stats) {
  saveJson(DISCO_DRINK_STATS_KEY, stats);
}

function getOrInitDrinkRec(stats, name) {
  const key = String(name || "").toLowerCase();
  if (!stats[key] || typeof stats[key] !== "object") {
    stats[key] = {
      name: String(name || key),
      drinks: 0,
      spent: 0,
      drinksSinceCure: 0,
      spentSinceCure: 0,
      lastAlcoholDay: 0,
      lastAlcoholAtMs: 0,
      lastDrinkDayNum: 0,
      proPartyId: 0,
      proDay: 0,
      pendingProClear: false,
      lastPoisonDay: 0,
      pendingCure: false,
      isBebedorPro: false,
      isBorracho: false
    };
  }
  const rec = stats[key];
  if (name) rec.name = name;
  rec.drinks = Math.floor(Number(rec.drinks || 0));
  rec.spent = Math.floor(Number(rec.spent || 0));
  rec.drinksSinceCure = Math.floor(Number(rec.drinksSinceCure || 0));
  rec.spentSinceCure = Math.floor(Number(rec.spentSinceCure || 0));
  rec.lastAlcoholDay = Math.floor(Number(rec.lastAlcoholDay || 0));
  rec.lastAlcoholAtMs = Math.floor(Number(rec.lastAlcoholAtMs || 0));
  rec.lastDrinkDayNum = Math.floor(Number(rec.lastDrinkDayNum || 0));
  rec.proPartyId = Math.floor(Number(rec.proPartyId || 0));
  rec.proDay = Math.floor(Number(rec.proDay || 0));
  rec.pendingProClear = Boolean(rec.pendingProClear);
  rec.lastPoisonDay = Math.floor(Number(rec.lastPoisonDay || 0));
  rec.pendingCure = Boolean(rec.pendingCure);
  rec.isBebedorPro = Boolean(rec.isBebedorPro);
  rec.isBorracho = Boolean(rec.isBorracho);
  return rec;
}

function clearBebedorProFromPlayer(player, rec = null) {
  if (player && player.isValid()) {
    try { player.removeTag("tag_bebedor_pro"); } catch (e) {}
    try { player.setDynamicProperty("custom_ach_bebedor_pro", false); } catch (e) {}
    try {
      if (player.getDynamicProperty("active_equipped_title") === "bebedor_pro") {
        player.setDynamicProperty("active_equipped_title", undefined);
      }
    } catch (e) {}
  }
  if (rec) {
    rec.isBebedorPro = false;
    rec.proPartyId = 0;
    rec.proDay = 0;
    rec.pendingProClear = false;
  }
}

function syncRecDailyAndPartyState(rec, player = null) {
  const curDay = getRealDayNumber();
  const curParty = getPartyId();
  const isBorracho = Boolean((player && player.isValid() && player.hasTag("tag_borracho")) || rec.isBorracho);
  let changed = false;

  // Expire [Bebedor Profesional] if party changed OR real day changed
  const proExpired =
    rec.isBebedorPro &&
    (rec.proPartyId !== curParty || rec.proDay !== curDay);
  const tagWithoutValidPro =
    player && player.isValid() && player.hasTag("tag_bebedor_pro") &&
    (!rec.isBebedorPro || rec.proPartyId !== curParty || rec.proDay !== curDay);

  if (rec.pendingProClear || proExpired || tagWithoutValidPro) {
    clearBebedorProFromPlayer(player, rec);
    if (!player && (rec.pendingProClear || proExpired)) {
      rec.pendingProClear = true;
    }
    changed = true;
  }

  // Daily real-life reset: applies ONLY if NOT [Borracho] and NOT active [Bebedor Profesional]
  const hasActivePro = Boolean(rec.isBebedorPro && rec.proPartyId === curParty && rec.proDay === curDay);
  if (!isBorracho && !hasActivePro) {
    if (rec.lastDrinkDayNum !== curDay) {
      if (rec.drinks > 0 || rec.spent > 0 || rec.drinksSinceCure > 0 || rec.spentSinceCure > 0 || rec.lastDrinkDayNum !== 0) {
        rec.drinks = 0;
        rec.spent = 0;
        rec.drinksSinceCure = 0;
        rec.spentSinceCure = 0;
      }
      rec.lastDrinkDayNum = curDay;
      changed = true;
    }
  }
  return changed;
}

function hasActiveBebedorProDiscount(player) {
  if (!player || !player.isValid()) return false;
  const stats = getDrinkStats();
  const rec = stats[player.name.toLowerCase()];
  if (!rec) return false;
  const r = getOrInitDrinkRec(stats, player.name);
  if (syncRecDailyAndPartyState(r, player)) saveDrinkStats(stats);
  return Boolean(
    r.isBebedorPro &&
    r.proPartyId === getPartyId() &&
    r.proDay === getRealDayNumber() &&
    player.hasTag("tag_bebedor_pro")
  );
}

function applyProDiscount(basePrice, hasDiscount) {
  const base = Math.max(2, Math.floor(basePrice));
  if (!hasDiscount) return base;
  return Math.max(2, Math.floor(base * BEBEDOR_PRO_DISCOUNT_MULT));
}

function resetAllBebedorProForPartyEnd(newPartyId) {
  const stats = getDrinkStats();
  const curDay = getRealDayNumber();
  const onlineByLower = new Map();
  for (const p of world.getAllPlayers()) {
    if (p && p.isValid()) onlineByLower.set(p.name.toLowerCase(), p);
  }
  let clearedCount = 0;

  for (const key of Object.keys(stats)) {
    const rec = getOrInitDrinkRec(stats, stats[key]?.name || key);
    const online = onlineByLower.get(key);
    const isBorracho = Boolean((online && online.hasTag("tag_borracho")) || rec.isBorracho);
    const hadPro = rec.isBebedorPro || Boolean(online && online.hasTag("tag_bebedor_pro"));

    if (hadPro) {
      clearedCount++;
      if (online) {
        clearBebedorProFromPlayer(online, rec);
        online.sendMessage(
          `§e[NOMADIX] §fLa fiesta termino: tu titulo §e[Bebedor Profesional] §fy el 10% de descuento han finalizado hasta la Fiesta #${newPartyId}!`
        );
      } else {
        rec.isBebedorPro = false;
        rec.proPartyId = 0;
        rec.proDay = 0;
        rec.pendingProClear = true;
      }
    }

    // Keep [Borracho] untouched; reset drink progress for everyone else for the new party
    if (!isBorracho) {
      rec.drinks = 0;
      rec.spent = 0;
      rec.drinksSinceCure = 0;
      rec.spentSinceCure = 0;
      rec.lastDrinkDayNum = curDay;
    }
  }

  // Safety sweep in case any online player had the tag without a stats entry
  for (const p of world.getAllPlayers()) {
    if (p && p.isValid() && p.hasTag("tag_bebedor_pro")) {
      clearBebedorProFromPlayer(p, null);
      clearedCount++;
    }
  }

  saveDrinkStats(stats);
  return clearedCount;
}

function evaluateAlcoholAchievements(player, stats, rec) {
  if (!player || !player.isValid()) return;
  const curDay = getRealDayNumber();
  const curParty = getPartyId();

  if (rec.drinks >= BEBEDOR_PRO_DRINKS && !(rec.isBebedorPro && rec.proPartyId === curParty && rec.proDay === curDay)) {
    try {
      player.addTag("tag_bebedor_pro");
      player.setDynamicProperty("custom_ach_bebedor_pro", true);
    } catch (e) {}
    rec.isBebedorPro = true;
    rec.proPartyId = curParty;
    rec.proDay = curDay;
    rec.pendingProClear = false;
    world.sendMessage(
      `§e§l[BEBEDOR PROFESIONAL!]§r §b${player.name} §flogro §e[Bebedor Profesional] §fen la Fiesta #${curParty}! ` +
      `§a10% de descuento en tragos §7hasta que termine la fiesta o cambie el dia.`
    );
    try { player.playSound("random.levelup", { volume: 1.0, pitch: 1.15 }); } catch (e) {}
  } else if (rec.isBebedorPro && rec.proPartyId === curParty && rec.proDay === curDay && player.hasTag("tag_bebedor_pro")) {
    rec.isBebedorPro = true;
  }

  if ((rec.spentSinceCure >= BORRACHO_SPENT_EM || rec.drinksSinceCure >= BORRACHO_DRINKS) && !player.hasTag("tag_borracho")) {
    try {
      player.addTag("tag_borracho");
      player.setDynamicProperty("custom_ach_borracho", true);
    } catch (e) {}
    rec.isBorracho = true;
    rec.lastPoisonDay = world.getDay();
    rec.lastAlcoholAtMs = Date.now();
    rec.pendingCure = false;
    world.sendMessage(
      `§4§l[ESTIGMA: BORRACHO!]§r §e${player.name} §fgasto demasiado en alcohol (${rec.spent} Em) y ahora es §4[Borracho]§f! ` +
      `§cSufrira ataques de veneno cada ${BORRACHO_POISON_INTERVAL_DAYS} dias hasta rehabilitarse.`
    );
    try { player.playSound("mob.wither.spawn", { volume: 0.45, pitch: 0.85 }); } catch (e) {}
    if (discoCtx && typeof discoCtx.sendDiscordEvent === "function") {
      discoCtx.sendDiscordEvent(
        "avisos",
        "Nuevo [Borracho] en Villa Esmeralda",
        `**Jugador:** ${player.name}\n**Gastado en alcohol:** ${rec.spent} Esmeraldas\n**Tragos tomados:** ${rec.drinks}\nSufrira ataques de veneno cada ${BORRACHO_POISON_INTERVAL_DAYS} dias hasta rehabilitarse (7 dias reales sobrio o Pocion de Rehabilitacion en el Ministro).`,
        10038562
      );
    }
  } else if (player.hasTag("tag_borracho")) {
    rec.isBorracho = true;
  }
  saveDrinkStats(stats);
}

function recordAlcoholSpend(player, amountEm) {
  if (!player || !player.isValid()) return;
  const amt = Math.max(0, Math.floor(amountEm));
  if (amt <= 0) return;
  const stats = getDrinkStats();
  const rec = getOrInitDrinkRec(stats, player.name);
  syncRecDailyAndPartyState(rec, player);
  rec.spent += amt;
  rec.spentSinceCure += amt;
  rec.lastAlcoholDay = world.getDay();
  rec.lastAlcoholAtMs = Date.now();
  rec.lastDrinkDayNum = getRealDayNumber();
  evaluateAlcoholAchievements(player, stats, rec);
}

function recordAlcoholDrink(player) {
  if (!player || !player.isValid()) return;
  const stats = getDrinkStats();
  const rec = getOrInitDrinkRec(stats, player.name);
  syncRecDailyAndPartyState(rec, player);
  rec.drinks += 1;
  rec.drinksSinceCure += 1;
  rec.lastAlcoholDay = world.getDay();
  rec.lastAlcoholAtMs = Date.now();
  rec.lastDrinkDayNum = getRealDayNumber();
  evaluateAlcoholAchievements(player, stats, rec);
}

export function rehabilitateBorrachoPlayer(player) {
  if (!player || !player.isValid()) return false;
  const stats = getDrinkStats();
  const rec = getOrInitDrinkRec(stats, player.name);
  const hadTag = player.hasTag("tag_borracho") || rec.isBorracho;
  try { player.removeTag("tag_borracho"); } catch (e) {}
  rec.isBorracho = false;
  rec.pendingCure = false;
  rec.drinksSinceCure = 0;
  rec.spentSinceCure = 0;
  rec.lastAlcoholAtMs = 0;
  saveDrinkStats(stats);
  try {
    player.removeEffect("poison");
    player.removeEffect("wither");
    player.removeEffect("nausea");
    player.removeEffect("weakness");
  } catch (e) {}
  return hadTag;
}

// ============================================================
// CHAMPAGNE 10-MIN IN-CLUB FLIGHT
// ============================================================

function isInsideDiscoZoneWithTolerance(zone, dimId, loc) {
  if (!zone || !loc || zone.dimId !== dimId) return false;
  const x = Math.floor(loc.x);
  const y = Math.floor(loc.y);
  const z = Math.floor(loc.z);
  return (
    x >= zone.minX && x <= zone.maxX &&
    y >= zone.minY - 1 && y <= zone.maxY + 1 &&
    z >= zone.minZ && z <= zone.maxZ
  );
}

function disableChampagneFlightForPlayer(player, state, notifyMsg = "") {
  if (!player || !player.isValid()) return;
  if (state && state.mode === "mayfly") {
    player.runCommandAsync("ability @s mayfly false").catch(() => {});
  }
  try { player.setDynamicProperty(CHAMPAGNE_MAYFLY_PROP, false); } catch (e) {}
  try { player.removeEffect("levitation"); } catch (e) {}
  try { player.addEffect("slow_falling", 80, { amplifier: 0, showParticles: false }); } catch (e) {}
  if (notifyMsg) {
    try { player.onScreenDisplay.setActionBar(notifyMsg); } catch (e) {}
  }
}

function activateChampagneFlight(player) {
  if (!player || !player.isValid()) return;
  const expiresAt = Date.now() + CHAMPAGNE_FLIGHT_MS;
  const zone = getDiscoZone();
  const inside = zone ? isInsideDiscoZoneWithTolerance(zone, player.dimension.id, player.location) : true;
  const state = {
    expiresAt,
    mode: "glide",
    activeInside: inside,
    lastHudMs: 0
  };
  champagneFlightMap.set(player.id, state);

  player.runCommandAsync("ability @s mayfly true").then((res) => {
    try {
      if (res && res.successCount > 0) {
        const cur = champagneFlightMap.get(player.id);
        if (!cur || cur.expiresAt !== expiresAt) {
          if (player.isValid()) player.runCommandAsync("ability @s mayfly false").catch(() => {});
          return;
        }
        cur.mode = "mayfly";
        player.setDynamicProperty(CHAMPAGNE_MAYFLY_PROP, true);
        if (!cur.activeInside) {
          player.runCommandAsync("ability @s mayfly false").catch(() => {});
          player.setDynamicProperty(CHAMPAGNE_MAYFLY_PROP, false);
        }
      }
    } catch (e) {}
  }).catch(() => {});

  try {
    player.onScreenDisplay.setTitle("§e§lCHAMPAN VIP!§r", {
      subtitle: "§fPuedes VOLAR dentro de NOMADIX por 10 min!",
      fadeInDuration: 4,
      stayDuration: 55,
      fadeOutDuration: 15
    });
    player.playSound("random.levelup", { volume: 0.9, pitch: 1.35 });
    const dim = player.dimension;
    const loc = player.location;
    for (let i = 0; i < 16; i++) {
      dim.spawnParticle("minecraft:endrod", {
        x: loc.x + (Math.random() - 0.5) * 1.8,
        y: loc.y + 0.5 + Math.random() * 1.6,
        z: loc.z + (Math.random() - 0.5) * 1.8
      });
    }
  } catch (e) {}
  player.sendMessage("§e[Champan VIP] §fEfecto activado: vuelo disponible durante §b10 minutos reales §fdentro de NOMADIX! (No cuenta para logros de alcoholismo.)");
}

// ============================================================
// DRINK & GLITCH HELPERS
// ============================================================

function createDiscoDrinkItem(drink) {
  const item = new ItemStack("minecraft:potion", 1);
  item.nameTag = drink.itemName;
  try {
    item.setLore([
      `§7${DISCO_DRINK_LORE_TAG}`,
      `§fEfecto: ${drink.effectDesc}`,
      drink.isSpecialGroup
        ? "§cADVERTENCIA: Bebelo bajo tu propio riesgo!"
        : "§8Bebelo para rolear y activar el efecto!"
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
    if (Array.isArray(lore) && lore.some((l) => l.includes(DISCO_DRINK_LORE_TAG) || l.includes("Trago Oficial Discoteca"))) {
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

function triggerTequilaPicheGlitch(player) {
  const waves = [
    { delay: 0, color: "190 0 255", title: "§k|||§4§l TEQUILA PICHE §k|||§r", sub: "§a§kXX§r §dQue tenia eso?! §a§kXX§r", sound: "mob.endermen.portal", pitch: 0.7 },
    { delay: 50, color: "40 255 40", title: "§k###§2§l ERROR: SOBRIEDAD §k###§r", sub: "§c§k!!§r §eSe mueve todo el piso! §c§k!!§r", sound: "portal.travel", pitch: 1.8 },
    { delay: 100, color: "210 0 40", title: "§k@@@§4§l 404 SYSTEM DOWN §k@@@§r", sub: "§5§kZZ§r §fNo siento las piernas... §5§kZZ§r", sound: "random.burp", pitch: 0.7 },
    { delay: 150, color: "0 0 0", title: "§k***§5§l G L I T C H §k***§r", sub: "§b§k??§r §aTodo da vueltas! §b§k??§r", sound: "mob.guardian.curse", pitch: 1.0 },
    { delay: 200, color: "0 230 255", title: "§k+++§b§l SOBREVIVIENDO... §k+++§r", sub: "§d§k==§r §6Alguien traiga leche! §d§k==§r", sound: "mob.endermen.portal", pitch: 1.4 }
  ];

  for (const w of waves) {
    system.runTimeout(() => {
      try {
        if (!player || !player.isValid()) return;
        player.runCommandAsync(`camera @s fade time 0.08 0.06 0.25 color ${w.color}`).catch(() => {});
        player.onScreenDisplay.setTitle(w.title, {
          subtitle: w.sub,
          fadeInDuration: 0,
          stayDuration: 28,
          fadeOutDuration: 8
        });
        player.playSound(w.sound, { volume: 0.7, pitch: w.pitch });
        const dim = player.dimension;
        const loc = player.location;
        for (let i = 0; i < 6; i++) {
          const pt = i % 3 === 0 ? "minecraft:basic_flame_particle" : (i % 3 === 1 ? "minecraft:totem_particle" : "minecraft:basic_smoke_particle");
          try {
            dim.spawnParticle(pt, {
              x: loc.x + (Math.random() - 0.5) * 1.8,
              y: loc.y + 0.6 + Math.random() * 1.4,
              z: loc.z + (Math.random() - 0.5) * 1.8
            });
          } catch (e) {}
        }
      } catch (e) {}
    }, w.delay);
  }
}

// ============================================================
// STAGE FX HELPERS (2-FLOOR ZONE-AWARE)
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

function getPlayersInDisco(fallbackPlayer = null, fallbackRadius = 16, includeBuyer = false) {
  const byId = new Map();
  const zone = getDiscoZone();
  let zoneMatchedCount = 0;

  if (zone) {
    for (const p of world.getAllPlayers()) {
      if (!p || !p.isValid() || p.dimension.id !== zone.dimId) continue;
      const x = Math.floor(p.location.x);
      const y = Math.floor(p.location.y);
      const z = Math.floor(p.location.z);
      if (
        x >= zone.minX && x <= zone.maxX &&
        y >= zone.minY - 1 && y <= zone.maxY + 1 &&
        z >= zone.minZ && z <= zone.maxZ
      ) {
        byId.set(p.id, p);
        zoneMatchedCount++;
      }
    }
  } else {
    const loc = getDiscoLoc();
    if (loc) {
      for (const p of getPlayersNearDisco(loc, fallbackRadius)) {
        byId.set(p.id, p);
        zoneMatchedCount++;
      }
    }
  }

  if (includeBuyer && fallbackPlayer && fallbackPlayer.isValid()) {
    byId.set(fallbackPlayer.id, fallbackPlayer);
    if (zoneMatchedCount === 0) {
      const rSq = 12 * 12;
      for (const p of world.getAllPlayers()) {
        if (!p || !p.isValid() || p.dimension.id !== fallbackPlayer.dimension.id) continue;
        const dx = p.location.x - fallbackPlayer.location.x;
        const dy = p.location.y - fallbackPlayer.location.y;
        const dz = p.location.z - fallbackPlayer.location.z;
        if (dx * dx + dy * dy + dz * dz <= rSq) {
          byId.set(p.id, p);
        }
      }
    }
  } else if (!zone && !getDiscoLoc() && fallbackPlayer && fallbackPlayer.isValid()) {
    const rSq = 14 * 14;
    for (const p of world.getAllPlayers()) {
      if (!p || !p.isValid() || p.dimension.id !== fallbackPlayer.dimension.id) continue;
      const dx = p.location.x - fallbackPlayer.location.x;
      const dy = p.location.y - fallbackPlayer.location.y;
      const dz = p.location.z - fallbackPlayer.location.z;
      if (dx * dx + dy * dy + dz * dz <= rSq) byId.set(p.id, p);
    }
  }

  return [...byId.values()];
}

const MISSING_ZONE_MSG = "§c[NOMADIX] Primero marca la Zona 3D (Esquina A -> Esquina B) en [Control de Fiesta y Porteros] para que los efectos salgan dentro de la pista!";

function triggerStageFlames(loc, withSound = true, actor = null) {
  const b = getStageBounds(loc);
  if (!b) {
    if (actor && actor.isValid()) actor.sendMessage(MISSING_ZONE_MSG);
    return;
  }
  const dim = world.getDimension(b.dimId);
  const corners = [
    { x: b.flameMaxX, z: b.flameMaxZ },
    { x: b.flameMinX, z: b.flameMaxZ },
    { x: b.flameMaxX, z: b.flameMinZ },
    { x: b.flameMinX, z: b.flameMinZ }
  ];
  for (const c of corners) {
    for (const dy of [0.3, 0.9, 1.5, 2.1, 2.7, 3.3]) {
      try { dim.spawnParticle("minecraft:basic_flame_particle", { x: c.x, y: b.floorY + dy, z: c.z }); } catch (e) {}
    }
    for (let s = 0; s < 3; s++) {
      try {
        dim.spawnParticle("minecraft:villager_happy", {
          x: Math.max(b.minX, Math.min(b.maxX, c.x + (Math.random() - 0.5) * 0.8)),
          y: b.floorY + 2.2 + Math.random() * 0.9,
          z: Math.max(b.minZ, Math.min(b.maxZ, c.z + (Math.random() - 0.5) * 0.8))
        });
      } catch (e) {}
    }
  }
  const centerPt = b.canUseTotem ? "minecraft:totem_particle" : "minecraft:villager_happy";
  for (let i = 0; i < 6; i++) {
    try {
      dim.spawnParticle(centerPt, randInCore(b, b.floorY + 0.6, Math.min(b.ceilY, b.floorY + 2.8)));
    } catch (e) {}
  }
  if (withSound) {
    for (const p of getPlayersInDisco(null, 18)) {
      try { p.playSound("fire.ignite", { volume: 0.9, pitch: 0.9 }); } catch (e) {}
    }
  }
}

function triggerStageConfetti(loc, actor = null) {
  const b = getStageBounds(loc);
  if (!b) {
    if (actor && actor.isValid()) actor.sendMessage(MISSING_ZONE_MSG);
    return;
  }
  const dim = world.getDimension(b.dimId);
  const types = [
    "minecraft:note_particle",
    "minecraft:villager_happy",
    "minecraft:heart_particle",
    "minecraft:endrod"
  ];
  const minY = b.floorY + 0.8;
  for (let i = 0; i < 30; i++) {
    try { dim.spawnParticle(types[i % types.length], randInBounds(b, minY, b.ceilY)); } catch (e) {}
  }
  if (b.canUseTotem) {
    for (let i = 0; i < 10; i++) {
      try { dim.spawnParticle("minecraft:totem_particle", randInCore(b, minY, b.ceilY)); } catch (e) {}
    }
  }
  for (const p of getPlayersInDisco(null, 18)) {
    try { p.playSound("firework.blast", { volume: 0.9, pitch: 1.1 }); } catch (e) {}
  }
}

function triggerStageFog(loc, actor = null) {
  const b = getStageBounds(loc);
  if (!b) {
    if (actor && actor.isValid()) actor.sendMessage(MISSING_ZONE_MSG);
    return;
  }
  const dim = world.getDimension(b.dimId);
  for (let i = 0; i < 30; i++) {
    const pt = i % 2 === 0 ? "minecraft:campfire_smoke_particle" : "minecraft:basic_smoke_particle";
    try { dim.spawnParticle(pt, randInBounds(b, b.floorY + 0.1, b.floorY + 0.8)); } catch (e) {}
  }
  if (b.hasTwoFloors) {
    for (let i = 0; i < 14; i++) {
      try { dim.spawnParticle("minecraft:basic_smoke_particle", randInBounds(b, b.floorY + 4.1, b.floorY + 4.7)); } catch (e) {}
    }
  }
  for (const p of getPlayersInDisco(null, 18)) {
    try { p.playSound("random.fizz", { volume: 0.7, pitch: 0.8 }); } catch (e) {}
  }
}

function spawnLaserLine(dim, x1, y1, z1, x2, y2, z2, molang, step = 0.6, maxPts = 28) {
  const dist = Math.hypot(x2 - x1, y2 - y1, z2 - z1);
  if (dist < 0.2) return;
  const count = Math.min(maxPts, Math.max(2, Math.ceil(dist / step)));
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    try {
      dim.spawnParticle(
        "minecraft:colored_flame_particle",
        { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t, z: z1 + (z2 - z1) * t },
        molang
      );
    } catch (e) {}
  }
}

function drawSweepingLasers(b, beamCount = 2, phaseOffset = 0, useDjOrigin = false) {
  const dim = world.getDimension(b.dimId);
  const radX = Math.max(2.0, (b.maxX - b.minX) * 0.48);
  const radZ = Math.max(2.0, (b.maxZ - b.minZ) * 0.48);
  const ceilingOriginY = b.ceilY - 0.5;

  for (let i = 0; i < beamCount; i++) {
    const a = laserAngle + phaseOffset + (i * Math.PI * 2) / beamCount;
    const molang = LASER_MOLANGS[(Math.floor(discoShowTick / 2) + i) % LASER_MOLANGS.length];
    const ox = useDjOrigin && b.djX !== null ? b.djX + b.djDirX * 1.4 : b.cx;
    const oy = useDjOrigin && b.djY !== null ? b.djY + 1.1 : ceilingOriginY;
    const oz = useDjOrigin && b.djZ !== null ? b.djZ + b.djDirZ * 1.4 : b.cz;
    const tx = Math.max(b.minX, Math.min(b.maxX, b.cx + Math.cos(a) * radX));
    const tz = Math.max(b.minZ, Math.min(b.maxZ, b.cz + Math.sin(a) * radZ));
    spawnLaserLine(dim, ox, oy, oz, tx, b.floorY + 0.2, tz, molang, 0.9, 16);
  }
}

function drawRooftopSkyBeacons(b, inHoraLoca = false) {
  if (!b.zone) return;
  const dim = world.getDimension(b.dimId);
  const roofY = b.zone.maxY + 2.2;
  const topY = roofY + (inHoraLoca ? 28 : 24);
  const step = inHoraLoca ? 1.4 : 1.3;
  const centerPt = {
    x: (b.zone.minX + b.zone.maxX + 1) / 2,
    z: (b.zone.minZ + b.zone.maxZ + 1) / 2
  };
  const points = inHoraLoca
    ? [
        { x: b.zone.minX + 1.5, z: b.zone.minZ + 1.5 },
        { x: b.zone.maxX - 0.5, z: b.zone.minZ + 1.5 },
        { x: b.zone.minX + 1.5, z: b.zone.maxZ - 0.5 },
        { x: b.zone.maxX - 0.5, z: b.zone.maxZ - 0.5 },
        centerPt
      ]
    : [centerPt];
  const colorShift = Math.floor(discoShowTick / (inHoraLoca ? 1 : 2));
  points.forEach((pt, idx) => {
    const molang = LASER_MOLANGS[(colorShift + idx * 2) % LASER_MOLANGS.length];
    spawnLaserLine(dim, pt.x, roofY, pt.z, pt.x, topY, pt.z, molang, step, 20);
  });
}

function triggerBeaconBeams(loc, actor = null, beamCount = 6) {
  const b = getStageBounds(loc);
  if (!b) {
    if (actor && actor.isValid()) actor.sendMessage(MISSING_ZONE_MSG);
    return;
  }
  const dim = world.getDimension(b.dimId);
  for (let pulse = 0; pulse < 6; pulse++) {
    system.runTimeout(() => {
      try {
        laserAngle = (laserAngle + 0.35) % (Math.PI * 2);
        drawSweepingLasers(b, beamCount, pulse * 0.4, pulse % 2 === 1);
        if (isRoofBeaconOn()) {
          drawRooftopSkyBeacons(b, true);
        }
        // Colored vertical strobe columns inside floor
        const pt = randInBounds(b, b.floorY, b.floorY);
        const molang = LASER_MOLANGS[pulse % LASER_MOLANGS.length];
        spawnLaserLine(dim, pt.x, b.floorY, pt.z, pt.x, b.ceilY - 0.2, pt.z, molang, 0.5, 18);
      } catch (e) {}
    }, pulse * 6);
  }
  for (const p of getPlayersInDisco(null, 18)) {
    try { p.playSound("beacon.activate", { volume: 0.55, pitch: 1.25 }); } catch (e) {}
  }
}

function getPlayersNearClubOutdoor(b, radius = 64) {
  const rSq = radius * radius;
  const out = [];
  for (const p of world.getAllPlayers()) {
    if (!p || !p.isValid() || p.dimension.id !== b.dimId) continue;
    const dx = p.location.x - b.cx;
    const dz = p.location.z - b.cz;
    if (dx * dx + dz * dz <= rSq) out.push(p);
  }
  return out;
}

function triggerDiscoFireworks(loc, actor = null, rocketCount = 2, modeOverride = null) {
  const b = getStageBounds(loc);
  if (!b) {
    if (actor && actor.isValid()) actor.sendMessage(MISSING_ZONE_MSG);
    return;
  }
  const dim = world.getDimension(b.dimId);
  const mode = modeOverride || getFireworkMode();
  const doRoof = mode === "techo" || mode === "ambos";
  const doIndoor = mode === "adentro" || mode === "ambos";
  const roofLaunchY = b.zone ? b.zone.maxY + 2.5 : b.ceilY + 1.5;

  for (let r = 0; r < rocketCount; r++) {
    const launchDelay = r * 7;
    system.runTimeout(() => {
      try {
        const colA = LASER_MOLANGS[(r * 2 + Math.floor(Math.random() * LASER_MOLANGS.length)) % LASER_MOLANGS.length];
        const colB = LASER_MOLANGS[(r * 2 + 3 + Math.floor(Math.random() * LASER_MOLANGS.length)) % LASER_MOLANGS.length];

        if (doRoof) {
          const rx = b.minX + 1.5 + Math.random() * Math.max(0.5, b.maxX - b.minX - 3.0);
          const rz = b.minZ + 1.5 + Math.random() * Math.max(0.5, b.maxZ - b.minZ - 3.0);
          try { dim.spawnEntity("minecraft:fireworks_rocket", { x: rx, y: roofLaunchY, z: rz }); } catch (e) {}
          const listeners = getPlayersNearClubOutdoor(b, 64);
          for (const p of listeners) {
            try { p.playSound("firework.launch", { volume: 0.75, pitch: 1.0 + Math.random() * 0.25 }); } catch (e) {}
          }

          const apexY = roofLaunchY + 11 + Math.random() * 6;
          system.runTimeout(() => {
            try {
              const spherePts = 24;
              const rad = 3.2;
              for (let i = 0; i < spherePts; i++) {
                const theta = Math.acos(1 - (2 * (i + 0.5)) / spherePts);
                const phi = Math.PI * (1 + Math.sqrt(5)) * i;
                const bx = rx + Math.sin(theta) * Math.cos(phi) * rad;
                const by = apexY + Math.cos(theta) * rad;
                const bz = rz + Math.sin(theta) * Math.sin(phi) * rad;
                try {
                  dim.spawnParticle("minecraft:colored_flame_particle", { x: bx, y: by, z: bz }, i % 2 === 0 ? colA : colB);
                } catch (e) {}
                if (i % 3 === 0) {
                  try { dim.spawnParticle("minecraft:endrod", { x: bx, y: by, z: bz }); } catch (e) {}
                }
              }
              for (let c = 0; c < 6; c++) {
                try { dim.spawnParticle("minecraft:totem_particle", { x: rx, y: apexY, z: rz }); } catch (e) {}
              }
              for (const p of getPlayersNearClubOutdoor(b, 64)) {
                try {
                  p.playSound("firework.large_blast", { volume: 0.9, pitch: 0.95 + Math.random() * 0.2 });
                  p.playSound("firework.twinkle", { volume: 0.75, pitch: 1.1 });
                } catch (e) {}
              }
            } catch (e) {}
          }, 18);
        }

        if (doIndoor) {
          const pt = randInCore(b, b.floorY + 0.5, b.floorY + 0.5);
          const apexY = Math.min(b.ceilY - 0.6, b.floorY + 5.8);
          try { dim.spawnEntity("minecraft:fireworks_rocket", pt); } catch (e) {}
          for (const p of getPlayersInDisco(null, 18)) {
            try { p.playSound("firework.launch", { volume: 0.7, pitch: 1.0 + Math.random() * 0.25 }); } catch (e) {}
          }
          system.runTimeout(() => {
            try {
              const spherePts = 18;
              const rad = 1.6;
              for (let i = 0; i < spherePts; i++) {
                const theta = Math.acos(1 - (2 * (i + 0.5)) / spherePts);
                const phi = Math.PI * (1 + Math.sqrt(5)) * i;
                const bx = pt.x + Math.sin(theta) * Math.cos(phi) * rad;
                const by = apexY + Math.cos(theta) * rad * 0.7;
                const bz = pt.z + Math.sin(theta) * Math.sin(phi) * rad;
                try {
                  dim.spawnParticle(
                    "minecraft:colored_flame_particle",
                    {
                      x: Math.max(b.minX, Math.min(b.maxX, bx)),
                      y: Math.max(b.floorY + 1.0, Math.min(b.ceilY - 0.2, by)),
                      z: Math.max(b.minZ, Math.min(b.maxZ, bz))
                    },
                    i % 2 === 0 ? colA : colB
                  );
                } catch (e) {}
              }
              if (b.canUseTotem) {
                for (let c = 0; c < 6; c++) {
                  try { dim.spawnParticle("minecraft:totem_particle", { x: pt.x, y: apexY, z: pt.z }); } catch (e) {}
                }
              }
              for (const p of getPlayersInDisco(null, 18)) {
                try {
                  p.playSound("firework.large_blast", { volume: 0.8, pitch: 0.95 + Math.random() * 0.2 });
                  p.playSound("firework.twinkle", { volume: 0.65, pitch: 1.1 });
                } catch (e) {}
              }
            } catch (e) {}
          }, 16);
        }
      } catch (e) {}
    }, launchDelay);
  }
}

function triggerHoraLoca(actor, loc) {
  const b = getStageBounds(loc);
  if (!b) {
    actor.sendMessage(MISSING_ZONE_MSG);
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
      for (const p of getPlayersInDisco(null, 18)) {
        try {
          p.onScreenDisplay.setTitle(txt, { subtitle: "§dPreparate para la HORA LOCA en NOMADIX!", fadeInDuration: 0, stayDuration: 18, fadeOutDuration: 4 });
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
    triggerBeaconBeams(loc, null, 3);
    triggerDiscoFireworks(loc, null, 3);
    world.sendMessage(`§6§l[HORA LOCA EN NOMADIX!]§r §e${actor.name} §factivo 30 segundos de locura en ambos pisos!`);
    for (const p of getPlayersInDisco(null, 18)) {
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
  const b = getStageBounds(loc);
  const dim = b ? world.getDimension(b.dimId) : player.dimension;
  const baseY = b ? Math.min(b.ceilY - 0.3, b.floorY + 3.8) : player.location.y + 3.5;

  world.sendMessage(`§a§l[LLUVIA DE ESMERALDAS!]§r §e${player.name} §flanzo 10 Esmeraldas desde el techo de NOMADIX!`);

  for (let i = 0; i < 10; i++) {
    system.runTimeout(() => {
      try {
        const pt = b
          ? randInBounds(b, baseY, baseY)
          : { x: player.location.x + (Math.random() - 0.5) * 4.5, y: baseY, z: player.location.z + (Math.random() - 0.5) * 4.5 };
        dim.spawnItem(new ItemStack("minecraft:emerald", 1), pt);
        dim.spawnParticle("minecraft:totem_particle", { x: pt.x, y: pt.y - 0.4, z: pt.z });
        const near = b ? getPlayersInDisco(null, 18) : [player];
        for (const p of near) {
          try { p.playSound("random.orb", { volume: 0.7, pitch: 1.1 + (i % 5) * 0.1 }); } catch (e) {}
        }
      } catch (e) {}
    }, i * 4);
  }
}

function spawnZoneCornersVfx(dim, zone) {
  const pts = [
    { x: zone.minX + 0.5, y: zone.minY + 0.5, z: zone.minZ + 0.5 },
    { x: zone.maxX + 0.5, y: zone.minY + 0.5, z: zone.minZ + 0.5 },
    { x: zone.minX + 0.5, y: zone.minY + 0.5, z: zone.maxZ + 0.5 },
    { x: zone.maxX + 0.5, y: zone.minY + 0.5, z: zone.maxZ + 0.5 },
    { x: zone.minX + 0.5, y: zone.maxY + 0.5, z: zone.minZ + 0.5 },
    { x: zone.maxX + 0.5, y: zone.maxY + 0.5, z: zone.minZ + 0.5 },
    { x: zone.minX + 0.5, y: zone.maxY + 0.5, z: zone.maxZ + 0.5 },
    { x: zone.maxX + 0.5, y: zone.maxY + 0.5, z: zone.maxZ + 0.5 }
  ];
  for (const pt of pts) {
    try { dim.spawnParticle("minecraft:villager_happy", pt); } catch (e) {}
  }
}

// ============================================================
// INIT, ENTRY BANNER & STAGE LOOP
// ============================================================

export function initDiscoteca(ctx) {
  discoCtx = ctx;

  world.afterEvents.playerLeave.subscribe((event) => {
    playerDrinkHistory.delete(event.playerId);
    champagneFlightMap.delete(event.playerId);
    discoDraftCornerA.delete(event.playerId);
    ledDraftCornerA.delete(event.playerId);
    playersInsideNomadix.delete(event.playerId);
    nomadixWelcomeCooldown.delete(event.playerId);
  });

  world.afterEvents.playerSpawn.subscribe((event) => {
    system.runTimeout(() => {
      try { deliverPendingDiscoPayout(event.player, false); } catch (e) {}
      try {
        const p = event.player;
        if (p && p.isValid() && p.getDynamicProperty(CHAMPAGNE_MAYFLY_PROP) && !champagneFlightMap.has(p.id)) {
          p.runCommandAsync("ability @s mayfly false").catch(() => {});
          p.setDynamicProperty(CHAMPAGNE_MAYFLY_PROP, false);
        }
      } catch (e) {}
    }, 60);
  });

  // Champagne 10-min in-club flight enforcer (4 ticks / 0.2s, independent of music)
  system.runInterval(() => {
    try {
      if (champagneFlightMap.size === 0) return;
      const now = Date.now();
      const zone = getDiscoZone();
      const inHoraLoca = now < horaLocaUntilMs;

      for (const p of world.getAllPlayers()) {
        if (!p || !p.isValid()) continue;
        const st = champagneFlightMap.get(p.id);
        if (!st) continue;

        if (now >= st.expiresAt) {
          disableChampagneFlightForPlayer(p, st, "§e[Champan VIP] §7Se acabo el efecto de vuelo.");
          p.sendMessage("§e[Champan VIP] §7Tus 10 minutos de vuelo en NOMADIX han terminado.");
          champagneFlightMap.delete(p.id);
          continue;
        }

        const inside = zone ? isInsideDiscoZoneWithTolerance(zone, p.dimension.id, p.location) : true;
        if (!inside && st.activeInside) {
          st.activeInside = false;
          if (st.mode === "mayfly") {
            p.runCommandAsync("ability @s mayfly false").catch(() => {});
            try { p.setDynamicProperty(CHAMPAGNE_MAYFLY_PROP, false); } catch (e) {}
          }
          try { p.removeEffect("levitation"); } catch (e) {}
          try { p.addEffect("slow_falling", 80, { amplifier: 0, showParticles: false }); } catch (e) {}
          try { p.onScreenDisplay.setActionBar("§e[Champan VIP] §7Saliste de NOMADIX (vuelo en pausa hasta volver)."); } catch (e) {}
          continue;
        }

        if (inside && !st.activeInside) {
          st.activeInside = true;
          if (st.mode === "mayfly") {
            p.runCommandAsync("ability @s mayfly true").catch(() => {});
            try { p.setDynamicProperty(CHAMPAGNE_MAYFLY_PROP, true); } catch (e) {}
          }
          try { p.onScreenDisplay.setActionBar("§e[Champan VIP] §aVolviste a NOMADIX! Vuelo reactivado."); } catch (e) {}
        }

        if (!inside) continue;

        if (st.mode === "glide") {
          try { p.addEffect("slow_falling", 40, { amplifier: 0, showParticles: false }); } catch (e) {}
          if (p.isSneaking) {
            try { p.removeEffect("levitation"); } catch (e) {}
          } else if (p.isJumping) {
            try { p.addEffect("levitation", 10, { amplifier: 1, showParticles: false }); } catch (e) {}
            try {
              p.dimension.spawnParticle("minecraft:endrod", {
                x: p.location.x + (Math.random() - 0.5) * 0.5,
                y: p.location.y + 0.1,
                z: p.location.z + (Math.random() - 0.5) * 0.5
              });
            } catch (e) {}
          }
        }

        if (!inHoraLoca && now - st.lastHudMs >= 5000) {
          st.lastHudMs = now;
          const remSec = Math.max(0, Math.ceil((st.expiresAt - now) / 1000));
          const mm = String(Math.floor(remSec / 60)).padStart(2, "0");
          const ss = String(remSec % 60).padStart(2, "0");
          try { p.onScreenDisplay.setActionBar(`§e[Champan VIP] §fVuelo en NOMADIX: §b${mm}:${ss}`); } catch (e) {}
        }
      }
    } catch (e) {}
  }, 4);

  // [Borracho] 2-MC-day lethal hangover/poison attack & 7-REAL-day sobriety cure (every 5s)
  system.runInterval(() => {
    try {
      const today = world.getDay();
      const nowMs = Date.now();
      const stats = getDrinkStats();
      let dirty = false;

      for (const p of world.getAllPlayers()) {
        if (!p || !p.isValid()) continue;
        const key = p.name.toLowerCase();
        const rec = stats[key];

        if (rec && rec.pendingCure) {
          try { p.removeTag("tag_borracho"); } catch (e) {}
          rec.pendingCure = false;
          rec.isBorracho = false;
          rec.drinksSinceCure = 0;
          rec.spentSinceCure = 0;
          rec.lastAlcoholAtMs = 0;
          dirty = true;
          p.sendMessage("§a§l[REHABILITADO!]§r §fUn Administrador te curo el estigma de §4[Borracho]§f. Cuida tu salud!");
          try { p.playSound("random.levelup", { volume: 0.9, pitch: 1.2 }); } catch (e) {}
          continue;
        }

        // Daily real-life reset & per-party [Bebedor Profesional] expiry check
        if (rec) {
          const rSync = getOrInitDrinkRec(stats, p.name);
          if (syncRecDailyAndPartyState(rSync, p)) dirty = true;
        } else if (p.hasTag("tag_bebedor_pro")) {
          clearBebedorProFromPlayer(p, null);
        }

        if (!p.hasTag("tag_borracho")) continue;
        if (discoCtx?.isBoxingActive?.()) continue;
        if (discoCtx?.isPlayerInActiveDuel?.(p.name)) continue;

        const r = getOrInitDrinkRec(stats, p.name);
        if (!r.isBorracho) { r.isBorracho = true; dirty = true; }
        if (!r.lastAlcoholAtMs || r.lastAlcoholAtMs <= 0) {
          r.lastAlcoholAtMs = nowMs;
          dirty = true;
        }

        if (nowMs - r.lastAlcoholAtMs >= BORRACHO_SOBER_CURE_MS) {
          try { p.removeTag("tag_borracho"); } catch (e) {}
          r.isBorracho = false;
          r.drinksSinceCure = 0;
          r.spentSinceCure = 0;
          r.lastAlcoholAtMs = 0;
          dirty = true;
          p.sendMessage(
            `§a§l[REHABILITADO!]§r §fPasaste ${BORRACHO_SOBER_CURE_DAYS} dias reales sin alcohol fuerte y te curaste de §4[Borracho]§f!`
          );
          try { p.playSound("random.levelup", { volume: 1.0, pitch: 1.25 }); } catch (e) {}
          continue;
        }

        const lastP = r.lastPoisonDay || 0;
        if (today - lastP >= BORRACHO_POISON_INTERVAL_DAYS) {
          r.lastPoisonDay = today;
          saveDrinkStats(stats);
          dirty = false;
          try {
            p.addEffect("poison", 300, { amplifier: 1, showParticles: true });
            p.addEffect("wither", 200, { amplifier: 0, showParticles: true });
            p.addEffect("nausea", 360, { amplifier: 1, showParticles: false });
            p.addEffect("weakness", 400, { amplifier: 0, showParticles: false });
            p.onScreenDisplay.setTitle("§4§lATAQUE DE RESACA!§r", {
              subtitle: "§cEl alcohol te envenena! Toma leche o curalo!",
              fadeInDuration: 4,
              stayDuration: 60,
              fadeOutDuration: 15
            });
            p.playSound("mob.wither.hurt", { volume: 0.8, pitch: 0.8 });
            p.sendMessage(
              `§4[BORRACHO] §cSufriste un ataque grave de intoxicacion por alcohol (Veneno + Wither)! ` +
              `§7La leche solo calma el ataque actual. Para curarte: ${BORRACHO_SOBER_CURE_DAYS} dias reales sobrio o compra la Pocion de Rehabilitacion en el Ministro.`
            );
          } catch (e) {}
        }
      }

      if (dirty) saveDrinkStats(stats);
    } catch (e) {}
  }, 100);

  // Auto-repair missing or flat-wall zone on startup to official 2-floor NOMADIX interior
  // Also restore LED floor if server restarted while music was playing
  system.runTimeout(() => {
    try {
      const z = getDiscoZone();
      if (!z || (z.maxX - z.minX < 4) || (z.maxZ - z.minZ < 4)) {
        saveDiscoZone(NOMADIX_DEFAULT_ZONE);
        console.warn("[NOMADIX] Zona 3D oficial auto-aplicada: 1666..1683, Y:63..70, Z:-1219..-1205.");
      }
      const loc = getDiscoLoc();
      const st = loc ? getJukeboxStateAt(loc.dimId, loc.x, loc.y, loc.z) : null;
      if (!st || !isLedFloorOn() || !areLightsOn()) {
        restoreLedFloor();
      }
    } catch (e) {}
  }, 40);

  // Always-active entry detector for "Bienvenido a NOMADIX" (even when music is OFF)
  system.runInterval(() => {
    try {
      const zone = getDiscoZone();
      if (!zone) return;
      for (const p of world.getAllPlayers()) {
        if (!p || !p.isValid()) continue;
        const inside = isInsideDiscoZone(zone, p.dimension.id, p.location);
        if (inside && !playersInsideNomadix.has(p.id)) {
          playersInsideNomadix.add(p.id);
          showNomadixWelcome(p, false);
        } else if (!inside && playersInsideNomadix.has(p.id)) {
          playersInsideNomadix.delete(p.id);
        }
      }
    } catch (e) {}
  }, 10);

  // Dynamic 2-floor club stage show (16 ticks / 0.8s cycle for mobile FPS)
  system.runInterval(() => {
    try {
      const loc = getDiscoLoc();
      const st = loc ? getJukeboxStateAt(loc.dimId, loc.x, loc.y, loc.z) : null;
      const lightsOn = areLightsOn();
      if (!lightsOn || !loc || !st) {
        if (world.getDynamicProperty(DISCO_LED_ACTIVE_KEY) === true) {
          restoreLedFloor();
        }
        return;
      }

      const b = getStageBounds(loc);
      if (!b) {
        // Without a saved A -> B zone, show only 1 tiny note right on the Jukebox (zero bleed outside)
        discoShowTick = (discoShowTick + 1) % 240;
        if (discoShowTick % 2 === 0) {
          try {
            world.getDimension(loc.dimId).spawnParticle("minecraft:note_particle", {
              x: loc.x + 0.5,
              y: loc.y + 1.2,
              z: loc.z + 0.5
            });
          } catch (e) {}
        }
        return;
      }

      discoShowTick = (discoShowTick + 1) % 240;
      discoBallAngle = (discoBallAngle + 0.55) % (Math.PI * 2);
      laserAngle = (laserAngle + (Date.now() < horaLocaUntilMs ? 0.42 : 0.22)) % (Math.PI * 2);
      const dim = world.getDimension(b.dimId);
      const rayRadiusX = Math.max(0.5, Math.min(3.2, (b.maxX - b.minX) / 2));
      const rayRadiusZ = Math.max(0.5, Math.min(3.2, (b.maxZ - b.minZ) / 2));
      const inHoraLoca = Date.now() < horaLocaUntilMs;

      // 0. Synced LED Dancefloor (every 1s normal / 0.5s Hora Loca)
      if (isLedFloorOn()) {
        if (inHoraLoca || discoShowTick % 2 === 0) {
          stepLedFloor(inHoraLoca);
        }
      } else if (world.getDynamicProperty(DISCO_LED_ACTIVE_KEY) === true) {
        restoreLedFloor();
      }

      // 0b. Moving Colored Particle Lasers (inside) + Rooftop Sky Beacon (visible across Villa!)
      drawSweepingLasers(b, inHoraLoca ? 4 : 2, 0, false);
      if (inHoraLoca) {
        drawSweepingLasers(b, 2, Math.PI / 4, true);
      }
      if (isRoofBeaconOn()) {
        drawRooftopSkyBeacons(b, inHoraLoca);
      }

      // 1. DJ Booth FORWARD Halo (fires toward dancefloor center, NEVER behind the DJ)
      if (b.djX !== null) {
        const perpX = -b.djDirZ;
        const perpZ = b.djDirX;
        for (let i = 0; i < 3; i++) {
          const fwd = 1.5 + Math.random() * 2.2;
          const side = (Math.random() - 0.5) * 2.6;
          try {
            dim.spawnParticle("minecraft:endrod", {
              x: b.djX + b.djDirX * fwd + perpX * side,
              y: b.djY + 0.4 + Math.random() * 1.6,
              z: b.djZ + b.djDirZ * fwd + perpZ * side
            });
          } catch (e) {}
        }
        try {
          dim.spawnParticle("minecraft:note_particle", {
            x: b.djX + b.djDirX * 2.0 + perpX * (Math.random() - 0.5) * 2.0,
            y: b.djY + 1.2 + Math.random() * 0.9,
            z: b.djZ + b.djDirZ * 2.0 + perpZ * (Math.random() - 0.5) * 2.0
          });
        } catch (e) {}
      }

      // 2. Rotating Disco Ball overhead (visible from Floor 1 Y=63 and Floor 2 Y=67)
      for (let i = 0; i < 6; i++) {
        const a = discoBallAngle + (i * Math.PI * 2) / 6;
        try {
          dim.spawnParticle("minecraft:endrod", {
            x: b.cx + Math.cos(a) * Math.min(1.4, rayRadiusX),
            y: b.ballY,
            z: b.cz + Math.sin(a) * Math.min(1.4, rayRadiusZ)
          });
        } catch (e) {}
      }
      for (let i = 0; i < 2; i++) {
        const a = -discoBallAngle * 1.3 + i * Math.PI;
        try {
          dim.spawnParticle("minecraft:endrod", {
            x: b.cx + Math.cos(a) * rayRadiusX,
            y: Math.max(b.floorY + 1.0, b.ballY - 2.0),
            z: b.cz + Math.sin(a) * rayRadiusZ
          });
        } catch (e) {}
      }

      // 3. Subtle elegant white starlight on the exterior glass facade (optional toggle)
      if (isFacadeGlowOn() && discoShowTick % 2 === 0 && b.zone) {
        const fz = b.zone.maxZ + 1.2;
        for (let i = 0; i < 4; i++) {
          try {
            dim.spawnParticle("minecraft:endrod", {
              x: b.zone.minX + Math.random() * (b.zone.maxX - b.zone.minX + 1),
              y: b.zone.minY + 1.0 + Math.random() * (b.zone.maxY - b.zone.minY + 0.5),
              z: fz
            });
          } catch (e) {}
        }
      }

      if (inHoraLoca) {
        // --- HORA LOCA (30s MASSIVE CONTRAST: impossible to miss!) ---
        const secsLeft = Math.max(0, Math.ceil((horaLocaUntilMs - Date.now()) / 1000));
        const inPlayers = getPlayersInDisco(null, 18);
        if (discoShowTick % 2 === 0) {
          for (const p of inPlayers) {
            try {
              p.onScreenDisplay.setActionBar(`§6§l[ HORA LOCA! ] §eQuedan ${secsLeft}s §7| Salto II + Vel I`);
            } catch (e) {}
          }
        }

        // 4 double-height flame pillars (Floor 1 Y=63 ALL THE WAY to Floor 2 Y=69.8!)
        const hlCorners = [
          { x: b.flameMaxX, z: b.flameMaxZ },
          { x: b.flameMinX, z: b.flameMaxZ },
          { x: b.flameMaxX, z: b.flameMinZ },
          { x: b.flameMinX, z: b.flameMinZ }
        ];
        for (const c of hlCorners) {
          for (let y = b.floorY; y <= b.ceilY - 0.5; y += 0.9) {
            try { dim.spawnParticle("minecraft:basic_flame_particle", { x: c.x, y, z: c.z }); } catch (e) {}
          }
        }
        // 2 DJ-forward flame jets shooting toward dancefloor center
        if (b.djX !== null) {
          const perpX = -b.djDirZ;
          const perpZ = b.djDirX;
          for (const side of [-1.4, 1.4]) {
            for (const step of [1.4, 2.2, 3.0]) {
              try {
                dim.spawnParticle("minecraft:basic_flame_particle", {
                  x: b.djX + b.djDirX * step + perpX * side,
                  y: b.djY + 0.6 + (step - 1.4) * 0.4,
                  z: b.djZ + b.djDirZ * step + perpZ * side
                });
              } catch (e) {}
            }
          }
        }

        // Wild particles across BOTH floors + core fireworks
        for (let i = 0; i < 14; i++) {
          const pt = i % 4 === 0
            ? "minecraft:note_particle"
            : (i % 4 === 1 ? "minecraft:heart_particle" : (i % 4 === 2 ? "minecraft:villager_happy" : "minecraft:endrod"));
          try { dim.spawnParticle(pt, randInBounds(b, b.floorY + 0.6, b.ceilY)); } catch (e) {}
        }
        if (b.canUseTotem) {
          for (let i = 0; i < 6; i++) {
            try { dim.spawnParticle("minecraft:totem_particle", randInCore(b, b.floorY + 1.0, b.ceilY)); } catch (e) {}
          }
        }
        if (discoShowTick % 4 === 2) {
          triggerDiscoFireworks(loc, null, 2);
        }
        if (discoShowTick % 4 === 0) {
          for (const p of inPlayers) {
            try { p.playSound("firework.blast", { volume: 0.65, pitch: 1.05 + Math.random() * 0.25 }); } catch (e) {}
          }
          for (let i = 0; i < 8; i++) {
            try { dim.spawnParticle("minecraft:campfire_smoke_particle", randInBounds(b, b.floorY + 0.1, b.floorY + 0.8)); } catch (e) {}
          }
        }
      } else {
        // --- NORMAL MODE (Classy VIP club glow on both floors) ---
        if (discoShowTick % 20 === 10) {
          triggerDiscoFireworks(loc, null, 1);
        }
        for (let i = 0; i < 6; i++) {
          try { dim.spawnParticle("minecraft:endrod", randInBounds(b, b.floorY + 0.4, Math.min(b.ceilY, b.floorY + 3.4))); } catch (e) {}
        }
        if (b.hasTwoFloors) {
          for (let i = 0; i < 4; i++) {
            try { dim.spawnParticle("minecraft:endrod", randInBounds(b, b.floor2Y + 0.2, b.ceilY)); } catch (e) {}
          }
        }
        if (discoShowTick % 8 === 0) {
          for (let i = 0; i < 6; i++) {
            try { dim.spawnParticle("minecraft:note_particle", randInBounds(b, b.floorY + 1.0, b.ceilY)); } catch (e) {}
          }
          for (let i = 0; i < 4; i++) {
            try { dim.spawnParticle("minecraft:villager_happy", randInBounds(b, b.floorY + 1.2, b.ceilY)); } catch (e) {}
          }
        }
        if (discoShowTick % 14 === 4) {
          for (let i = 0; i < 8; i++) {
            try { dim.spawnParticle("minecraft:basic_smoke_particle", randInBounds(b, b.floorY + 0.1, b.floorY + 0.8)); } catch (e) {}
          }
        }
        if (discoShowTick % 24 === 12) {
          const nCorners = [
            { x: b.flameMaxX, z: b.flameMaxZ },
            { x: b.flameMinX, z: b.flameMaxZ },
            { x: b.flameMaxX, z: b.flameMinZ },
            { x: b.flameMinX, z: b.flameMinZ }
          ];
          for (const c of nCorners) {
            for (const dy of [0.3, 1.0, 1.7, 2.4]) {
              try { dim.spawnParticle("minecraft:basic_flame_particle", { x: c.x, y: b.floorY + dy, z: c.z }); } catch (e) {}
            }
          }
        }
      }

      // 3. Interactive Dancefloor & Progressive Drunk Aura (strictly inside NOMADIX)
      const dancers = getPlayersInDisco(null, 16);
      for (const p of dancers) {
        const drinkCnt = getRecentDrinkCount(p.id);
        if (drinkCnt < 2) continue;
        let isDancing = false;
        try {
          const vel = p.getVelocity();
          isDancing = Boolean(p.isSneaking || p.isJumping || (vel && Math.abs(vel.y) > 0.12));
        } catch (e) {}
        if (drinkCnt < 4 && !isDancing) continue;
        try {
          dim.spawnParticle("minecraft:note_particle", { x: p.location.x, y: p.location.y + 0.4, z: p.location.z });
          dim.spawnParticle("minecraft:villager_happy", {
            x: p.location.x + (Math.random() - 0.5) * 0.9,
            y: p.location.y + 0.25,
            z: p.location.z + (Math.random() - 0.5) * 0.9
          });
          if (drinkCnt >= 3) {
            dim.spawnParticle("minecraft:totem_particle", { x: p.location.x, y: p.location.y + 0.8, z: p.location.z });
            dim.spawnParticle("minecraft:heart_particle", {
              x: p.location.x + (Math.random() - 0.5) * 0.7,
              y: p.location.y + 1.1,
              z: p.location.z + (Math.random() - 0.5) * 0.7
            });
          }
          if (drinkCnt >= 5) {
            dim.spawnParticle("minecraft:basic_flame_particle", { x: p.location.x, y: p.location.y + 0.3, z: p.location.z });
            if (discoShowTick % 10 === 0) {
              const ang = Math.random() * Math.PI * 2;
              try { p.applyKnockback(Math.cos(ang), Math.sin(ang), 0.28, 0.08); } catch (e) {}
            }
          }
        } catch (e) {}
      }
    } catch (e) {}
  }, 16);

  // Roleplay drink effects + 5-tier progressive intoxication + milk sober-up + Tequila piche glitch
  world.afterEvents.itemCompleteUse.subscribe((event) => {
    try {
      const player = event.source;
      if (!player || !player.isValid() || player.typeId !== "minecraft:player") return;

      if (event.itemStack?.typeId === "minecraft:milk_bucket") {
        if (playerDrinkHistory.has(player.id)) {
          playerDrinkHistory.delete(player.id);
          player.sendMessage("§a[NOMADIX] §fTe tomaste un cubo de leche y se te bajo la borrachera del momento!");
        }
        if (player.hasTag("tag_borracho")) {
          player.sendMessage("§7[BORRACHO] La leche solo calma el ataque actual; el estigma se cura con §e7 dias reales sobrio §7o la §aPocion de Rehabilitacion §7en el Ministro.");
        }
        return;
      }

      const drink = identifyDiscoDrink(event.itemStack);
      if (!drink) return;

      // Champan VIP: 10 real min flight inside NOMADIX, NO alcohol tracking or drunk escalation!
      if (drink.isChampagne) {
        activateChampagneFlight(player);
        const dimC = player.dimension;
        const locC = player.location;
        const maxDistSqC = 16 * 16;
        const rpC = `§e* §f${player.name} §7brindo con ${drink.itemName}§7! (Vuelo VIP en NOMADIX!) *`;
        for (const p of world.getAllPlayers()) {
          if (!p || !p.isValid() || p.dimension.id !== dimC.id) continue;
          const dx = p.location.x - locC.x;
          const dy = p.location.y - locC.y;
          const dz = p.location.z - locC.z;
          if (dx * dx + dy * dy + dz * dz <= maxDistSqC) {
            try { p.sendMessage(rpC); } catch (e) {}
          }
        }
        return;
      }

      // Vino de la Villa: mild buzz only, NO alcohol tracking or progressive drunkenness!
      if (drink.countsForAlcoholic === false) {
        for (const eff of drink.effects) {
          try { player.addEffect(eff.id, eff.dur, { amplifier: eff.amp, showParticles: false }); } catch (e) {}
        }
        try { player.playSound("random.orb", { volume: 1.0, pitch: 1.25 }); } catch (e) {}
        const dimV = player.dimension;
        const locV = player.location;
        for (let i = 0; i < 6; i++) {
          try {
            dimV.spawnParticle(drink.particle, {
              x: locV.x + (Math.random() - 0.5) * 1.2,
              y: locV.y + 1.1 + Math.random() * 0.6,
              z: locV.z + (Math.random() - 0.5) * 1.2
            });
          } catch (e) {}
        }
        const rpV = `§5* §e${player.name} §7se tomo una copa de ${drink.itemName}§7! (Suave y elegante.) *`;
        const maxDistSqV = 16 * 16;
        for (const p of world.getAllPlayers()) {
          if (!p || !p.isValid() || p.dimension.id !== dimV.id) continue;
          const dx = p.location.x - locV.x;
          const dy = p.location.y - locV.y;
          const dz = p.location.z - locV.z;
          if (dx * dx + dy * dy + dz * dz <= maxDistSqV) {
            try { p.sendMessage(rpV); } catch (e) {}
          }
        }
        return;
      }

      // Hard alcoholic drink: track persistent count & achievements
      recordAlcoholDrink(player);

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

      if (drink.id === "tequila_piche") {
        triggerTequilaPicheGlitch(player);
      } else if (recentCount === 2) {
        try { player.addEffect("nausea", 500, { amplifier: 1, showParticles: false }); } catch (e) {}
        try { player.onScreenDisplay.setActionBar("§d[Tragos: 2] §eEntonado! Tu baile ahora suelta notas y chispas."); } catch (e) {}
        player.sendMessage("§d[NOMADIX] §fYa llevas 2 tragos: se activo tu aura de baile al saltar o agacharte en la pista!");
      } else if (recentCount === 3) {
        try { player.addEffect("nausea", 800, { amplifier: 1, showParticles: false }); } catch (e) {}
        try { player.addEffect("slowness", 360, { amplifier: 0, showParticles: false }); } catch (e) {}
        try { player.addEffect("darkness", 80, { amplifier: 0, showParticles: false }); } catch (e) {}
        player.runCommandAsync("camera @s fade time 0.1 0.05 0.3 color 160 40 220").catch(() => {});
        try { player.playSound("random.burp", { volume: 0.75, pitch: 0.85 }); } catch (e) {}
        try { player.onScreenDisplay.setActionBar("§d[Tragos: 3] §cPrendidisimo! Aura dorada activada."); } catch (e) {}
      } else if (recentCount === 4) {
        try { player.addEffect("nausea", 1100, { amplifier: 1, showParticles: false }); } catch (e) {}
        try { player.addEffect("slowness", 560, { amplifier: 1, showParticles: false }); } catch (e) {}
        try { player.addEffect("blindness", 120, { amplifier: 0, showParticles: false }); } catch (e) {}
        try { player.addEffect("darkness", 240, { amplifier: 0, showParticles: false }); } catch (e) {}
        player.runCommandAsync("camera @s fade time 0.1 0.08 0.35 color 210 0 255").catch(() => {});
        system.runTimeout(() => {
          try { if (player.isValid()) player.runCommandAsync("camera @s fade time 0.1 0.06 0.3 color 255 200 30").catch(() => {}); } catch (e) {}
        }, 45);
        const ang = Math.random() * Math.PI * 2;
        try { player.applyKnockback(Math.cos(ang), Math.sin(ang), 0.3, 0.1); } catch (e) {}
        try { player.playSound("random.burp", { volume: 0.85, pitch: 0.7 }); } catch (e) {}
        try { player.onScreenDisplay.setActionBar("§4[Tragos: 4] §cBorrachera fuerte! Ya ves doble en NOMADIX."); } catch (e) {}
      } else if (recentCount >= 5) {
        try { player.addEffect("nausea", 1400, { amplifier: 1, showParticles: false }); } catch (e) {}
        try { player.addEffect("slowness", 700, { amplifier: 1, showParticles: false }); } catch (e) {}
        try { player.addEffect("blindness", 200, { amplifier: 0, showParticles: false }); } catch (e) {}
        try { player.addEffect("darkness", 360, { amplifier: 0, showParticles: false }); } catch (e) {}
        try { player.addEffect("weakness", 600, { amplifier: 0, showParticles: false }); } catch (e) {}
        const ang = Math.random() * Math.PI * 2;
        try { player.applyKnockback(Math.cos(ang), Math.sin(ang), 0.35, 0.12); } catch (e) {}
        try { player.playSound("random.burp", { volume: 0.9, pitch: 0.65 }); } catch (e) {}
        const colors = ["200 0 255", "40 255 80", "255 40 80"];
        colors.forEach((col, i) => {
          system.runTimeout(() => {
            try {
              if (!player.isValid()) return;
              player.runCommandAsync(`camera @s fade time 0.08 0.06 0.25 color ${col}`).catch(() => {});
              player.onScreenDisplay.setTitle("§d§lDEMASIADOS TRAGOS!§r", {
                subtitle: `§eLlevas ${recentCount} tragos en NOMADIX... busca leche!`,
                fadeInDuration: 0,
                stayDuration: 28,
                fadeOutDuration: 8
              });
            } catch (e) {}
          }, i * 40);
        });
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
      if (drink.id === "tequila_piche") {
        rpMsg = `§4* §e${player.name} §7se tomo un §4Shot de Tequila piche §7y entro en colapso glitcheado! *`;
      } else if (recentCount === 2) {
        rpMsg = `§d* §e${player.name} §7se tomo un ${drink.itemName}§7! (Ya lleva 2 tragos y empieza a tambalearse...) *`;
      } else if (recentCount === 3) {
        rpMsg = `§d* §e${player.name} §7se tomo un ${drink.itemName}§7! (Lleva 3 tragos y esta prendidisimo en la pista!) *`;
      } else if (recentCount === 4) {
        rpMsg = `§c* §e${player.name} §7se tomo un ${drink.itemName}§7! (Lleva 4 tragos y ya ve doble!) *`;
      } else if (recentCount >= 5) {
        rpMsg = `§4* §e${player.name} §7lleva §e${recentCount} tragos §7en NOMADIX y esta en ESTADO LEGENDARIO! Alguien dele leche! *`;
      }

      const maxDistSq = 16 * 16;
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
      playersInsideNomadix.add(player.id);
      try {
        player.teleport(
          { x: inLoc.x + 0.5, y: inLoc.y + 0.1, z: inLoc.z + 0.5 },
          { dimension: world.getDimension(inLoc.dimId) }
        );
      } catch (e) {}
      showNomadixWelcome(player, true);
      player.sendMessage(`§a[PORTERO] §fPase valido para la §eFiesta #${pid}§f. Adelante!`);
      return;
    }

    const fee = getEntryFee();
    const have = countPlainEmeralds(player);
    const form = new ActionFormData()
      .title("§d[PORTERO - NOMADIX]§r")
      .body(
        `§fBienvenido a §dNOMADIX§f! §7(Fiesta #${pid})\n\n` +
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
      splitClubRevenue(fee, `Entrada de ${player.name} (${fee} Em)`, player, isAdmin);
      grantPass(player.name);
      playersInsideNomadix.add(player.id);
      try {
        player.teleport(
          { x: inLoc.x + 0.5, y: inLoc.y + 0.1, z: inLoc.z + 0.5 },
          { dimension: world.getDimension(inLoc.dimId) }
        );
      } catch (e) {}
      showNomadixWelcome(player, true);
      player.sendMessage(`§a[PORTERO] §fBrazalete activado (Fiesta #${pid})! Disfruta NOMADIX!`);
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
    playersInsideNomadix.delete(player.id);
    try {
      player.teleport(
        { x: outLoc.x + 0.5, y: outLoc.y + 0.1, z: outLoc.z + 0.5 },
        { dimension: world.getDimension(outLoc.dimId) }
      );
    } catch (e) {}
    player.sendMessage(`§7[PORTERO SALIDA] §fSaliste de NOMADIX. Tu brazalete sigue valido si regresas en la §eFiesta #${getPartyId()}§f!`);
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
      .title("§d[DJ - NOMADIX]§r")
      .body(
        (jbState ? `§aSonando: §e${jbState.title}\n` : `§7Musica: §fEn silencio\n`) +
        `§7Pide tu cancion o haz llover esmeraldas en la pista!`
      );

    const actions = [];
    if (loc && reqOn) {
      form.button(`§d[Pedir Mix de Discoteca (${REQUEST_PRICE} Em)]`, "textures/items/record_mellohi");
      actions.push("request_mix");
      form.button(`§e[Pedir Cancion al DJ (${REQUEST_PRICE} Em)]`, "textures/items/emerald");
      actions.push("request");
    }
    form.button(`§d[Dar Propina al DJ (${TIP_DJ_PRICE} Em - 1 Stack)]`, "textures/items/nether_star");
    actions.push("tip_dj");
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
      if (act === "request_mix" && loc) openMixRequestMenu(player, loc, isAdmin, () => openDiscoDjNpcMenu(player, isAdmin));
      else if (act === "request" && loc) openSongPickerMenu(player, loc, true, isAdmin, () => openDiscoDjNpcMenu(player, isAdmin));
      else if (act === "tip_dj") openTipDjMenu(player, isAdmin, () => openDiscoDjNpcMenu(player, isAdmin));
      else if (act === "rain") triggerMakeItRain(player);
      else if (act === "mute") {
        stopRawPartyAudioForPlayer(player);
        player.sendMessage("§7[NOMADIX] Silenciaste la musica en tu dispositivo.");
      }
    });
  } catch (e) {}
}

export function openDiscoBarNpcMenu(player, isAdmin) {
  try {
    if (!player || !player.isValid()) return;
    openDrinksMenu(player, isAdmin, isAdmin || isDiscoManager(player), null);
  } catch (e) {}
}

// ============================================================
// MANAGER / ADMIN MENUS
// ============================================================

export function openDiscotecaMenu(player, isAdmin, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const loc = getDiscoLoc();
    const zone = getDiscoZone();
    const mgrName = getDiscoManagerName();
    const canManage = isAdmin || isDiscoManager(player);
    const jbState = loc ? getJukeboxStateAt(loc.dimId, loc.x, loc.y, loc.z) : null;
    const lightsOn = areLightsOn();
    const reqOn = areRequestsOn();
    const dueEm = getPendingPayoutFor(player.name);

    let body = `§fGerente / DJ Oficial: §e${mgrName || "Sin asignar"}\n`;
    body += `§fFiesta actual: §d#${getPartyId()} §7| Brazaletes activos: §a${countActivePasses()}\n`;
    body += loc ? `§7Tocadiscos: §fX:${loc.x}, Y:${loc.y}, Z:${loc.z}\n` : `§cTocadiscos aun no fijado por Admin.\n`;
    body += zone
      ? `§7Zona NOMADIX: §a${zone.maxX - zone.minX + 1}x${zone.maxY - zone.minY + 1}x${zone.maxZ - zone.minZ + 1}\n`
      : `§7Zona NOMADIX: §eSin marcar (ve a Control de Fiesta)\n`;
    body += jbState ? `§aSonando: §e${jbState.title}\n` : `§7Musica: §fEn silencio\n`;
    if (canManage) {
      body += `§7Luces: ${lightsOn ? "§aON" : "§cOFF"} §7| Peticiones: ${reqOn ? "§aON" : "§cOFF"} §7| Entrada: ${isFreeEntryOn() ? "§aGRATIS" : `§e${getEntryFee()} Em`}`;
    }
    if (dueEm > 0) body += `\n§aGanancias pendientes: §e${dueEm} Esmeraldas`;

    const form = new ActionFormData()
      .title("§d[NOMADIX - PANEL DISCOTECA]§r")
      .body(body);

    const actions = [];
    if (dueEm > 0) {
      form.button(`§a[Cobrar Ganancias (${dueEm} Em)]`, "textures/items/emerald");
      actions.push("claim");
    }
    if (canManage && loc) {
      form.button(`§d[Mixes NOMADIX 3D (${VILLA_DISCO_MIXES.length} Mixes)]`, "textures/items/record_mellohi");
      actions.push("mixes");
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
      form.button(reqOn ? `§a[Peticiones al DJ (${REQUEST_PRICE} Em): ON]` : "§7[Peticiones al DJ: OFF]", "textures/items/emerald");
      actions.push("toggle_req");
      form.button("§d[Anunciar Fiesta en NOMADIX!]", "textures/items/compass_item");
      actions.push("announce");
    } else if (loc && reqOn) {
      form.button(`§e[Pedir Cancion al DJ (${REQUEST_PRICE} Em)]`, "textures/items/emerald");
      actions.push("request_song");
    }

    form.button(`§d[Dar Propina al DJ (${TIP_DJ_PRICE} Em - 1 Stack)]`, "textures/items/nether_star");
    actions.push("tip_dj");

    if (canManage) {
      form.button("§e[Control de Fiesta y Porteros]", "textures/items/name_tag");
      actions.push("party");
      form.button("§e[Registro de Bebedores]", "textures/items/book_writable");
      actions.push("drink_stats");
    }

    form.button("§b[Barra de Tragos NOMADIX]", "textures/items/potion_bottle_drinkable");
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
      } else if (act === "mixes" && loc) {
        openMixesMenu(player, loc, back);
      } else if (act === "order" && loc) {
        startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, 0, "order", "tracks");
        back();
      } else if (act === "shuffle" && loc) {
        const idx = Math.floor(Math.random() * VILLA_TRACKS.length);
        startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, idx, "shuffle", "tracks");
        back();
      } else if (act === "pick_mgr" && loc) {
        openSongPickerMenu(player, loc, false, isAdmin, back);
      } else if (act === "next" && loc && jbState) {
        const nextPool = jbState.pool === "mixes" ? "mixes" : "tracks";
        const poolList = nextPool === "mixes" ? VILLA_DISCO_MIXES : VILLA_TRACKS;
        const nextIdx = (jbState.trackIdx + 1) % poolList.length;
        startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, nextIdx, jbState.mode === "shuffle" ? "shuffle" : "order", nextPool);
        back();
      } else if (act === "stop" && loc) {
        stopJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z);
        back();
      } else if (act === "fx" && loc) {
        openLiveFxMenu(player, loc, back);
      } else if (act === "lights") {
        world.setDynamicProperty(DISCO_LIGHTS_KEY, !lightsOn);
        player.sendMessage(`§d[NOMADIX] Luces ambientales ${!lightsOn ? "§aACTIVADAS" : "§cDESACTIVADAS"}§d.`);
        back();
      } else if (act === "toggle_req") {
        world.setDynamicProperty(DISCO_REQUESTS_KEY, !reqOn);
        player.sendMessage(`§d[NOMADIX] Peticiones al DJ ${!reqOn ? "§aACTIVADAS" : "§cDESACTIVADAS"}§d.`);
        back();
      } else if (act === "announce" && loc) {
        const last = Number(world.getDynamicProperty(DISCO_LAST_ANNOUNCE_KEY) || 0);
        const now = Date.now();
        if (now - last < ANNOUNCE_COOLDOWN_MS) {
          const mins = Math.ceil((ANNOUNCE_COOLDOWN_MS - (now - last)) / 60000);
          player.sendMessage(`§e[NOMADIX] Espera ${mins} min para volver a anunciar fiesta.`);
          back();
          return;
        }
        world.setDynamicProperty(DISCO_LAST_ANNOUNCE_KEY, now);
        world.sendMessage(
          `§d§l[FIESTA EN NOMADIX!]§r §e${player.name} §festa poniendo musica ahora en §bX:${loc.x}, Y:${loc.y}, Z:${loc.z}§f!`
        );
        if (discoCtx && typeof discoCtx.sendDiscordEvent === "function") {
          discoCtx.sendDiscordEvent(
            "avisos",
            "Fiesta en NOMADIX!",
            `**DJ:** ${player.name}\n**Ubicacion:** \`X:${loc.x}, Y:${loc.y}, Z:${loc.z}\`\nVengan a bailar y pedir sus tragos!`,
            15277667
          );
        }
        back();
      } else if (act === "party") {
        openPartyControlMenu(player, back);
      } else if (act === "drink_stats") {
        openDrinkStatsMenu(player, isAdmin, back);
      } else if (act === "request_song" && loc) {
        openSongPickerMenu(player, loc, true, isAdmin, back);
      } else if (act === "tip_dj") {
        openTipDjMenu(player, isAdmin, back);
      } else if (act === "drinks") {
        openDrinksMenu(player, isAdmin, canManage, back);
      } else if (act === "mute") {
        stopRawPartyAudioForPlayer(player);
        player.sendMessage("§7[NOMADIX] Silenciaste la musica en tu dispositivo.");
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}

function openLiveFxMenu(player, loc, goBack) {
  const fwMode = getFireworkMode();
  const fwLabel = getFireworkModeLabel(fwMode);
  const roofOn = isRoofBeaconOn();
  const ledOn = isLedFloorOn();

  const form = new ActionFormData()
    .title("§6[EFECTOS EN VIVO Y HORA LOCA]§r")
    .body(
      `§fDispara efectos en ambos pisos y en el techo de NOMADIX!\n` +
      `§7Cohetes: §e${fwLabel} §7| Faro Techo: ${roofOn ? "§aON" : "§cOFF"} §7| Pista LED: ${ledOn ? "§aON" : "§cOFF"}`
    )
    .button("§6[ACTIVAR HORA LOCA (30s)]", "textures/items/nether_star")
    .button("§b[Disparar Laseres de Colores]", "textures/items/glowstone_dust")
    .button(`§c[Lanzar Cohetes BOOM! (${fwLabel})]`, "textures/items/fireworks")
    .button(`§e[Modo Cohetes: ${fwLabel} (Cambiar)]`, "textures/items/compass_item")
    .button(roofOn ? "§a[Faro Laser en el Techo: ON]" : "§7[Faro Laser en el Techo: OFF]", "textures/items/nether_star")
    .button(ledOn ? "§a[Pista LED: ON]" : "§7[Pista LED: OFF]", "textures/items/glowstone_dust")
    .button("§c[Fuego del Escenario]", "textures/items/fireworks")
    .button("§e[Explosion de Confeti]", "textures/items/glowstone_dust")
    .button("§b[Bomba de Niebla]", "textures/items/paper")
    .button("§a[Hacer Llover Esmeraldas (10 Em)]", "textures/items/emerald")
    .button("§7[Volver]", "textures/items/arrow");

  const back = () => openLiveFxMenu(player, loc, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) { triggerHoraLoca(player, loc); back(); }
    else if (res.selection === 1) { triggerBeaconBeams(loc, player, 6); back(); }
    else if (res.selection === 2) { triggerDiscoFireworks(loc, player, 3); back(); }
    else if (res.selection === 3) {
      const next = cycleFireworkMode();
      player.sendMessage(`§e[NOMADIX] Cohetes ahora se lanzan en: §a${getFireworkModeLabel(next)}§e!`);
      back();
    } else if (res.selection === 4) {
      try { world.setDynamicProperty(DISCO_ROOF_BEACON_KEY, !roofOn); } catch (e) {}
      player.sendMessage(`§b[NOMADIX] Faro Laser en el Techo ${!roofOn ? "§aACTIVADO" : "§cDESACTIVADO"}§b.`);
      back();
    } else if (res.selection === 5) {
      if (!ledOn && !getLedZone()) {
        player.sendMessage("§c[PISTA LED] Primero marca la Pista LED en [Control de Fiesta y Porteros]!");
      } else {
        try { world.setDynamicProperty(DISCO_LED_ON_KEY, !ledOn); } catch (e) {}
        if (ledOn) restoreLedFloor();
        player.sendMessage(`§d[NOMADIX] Pista LED ${!ledOn ? "§aACTIVADA" : "§cDESACTIVADA (piso restaurado)"}§d.`);
      }
      back();
    } else if (res.selection === 6) { triggerStageFlames(loc, true, player); back(); }
    else if (res.selection === 7) { triggerStageConfetti(loc, player); back(); }
    else if (res.selection === 8) { triggerStageFog(loc, player); back(); }
    else if (res.selection === 9) { triggerMakeItRain(player); back(); }
    else goBack();
  });
}

function openTipDjMenu(player, isAdmin, goBack) {
  const have = countPlainEmeralds(player);
  const isStaff = Boolean(isAdmin || isDiscoManager(player));
  const form = new ActionFormData()
    .title("§d[PROPINA AL DJ - 1 STACK]§r")
    .body(
      `§fMonto: §a${TIP_DJ_PRICE} Esmeraldas (1 stack) §7(Tienes: ${have})\n` +
      `§fAl dar propina al DJ:\n` +
      `§e- Anuncio global en el chat y Discord\n` +
      `§e- Explosion de corazones y laseres arcoiris\n` +
      `§e- 3 Cohetes BOOM! desde el techo de NOMADIX\n` +
      `§e- Tu dedicatoria en vivo!\n\n` +
      `§7${isStaff ? "Reparto staff: 32 Em Gerente / 32 Em Boveda (50/50)" : "Reparto: 42 Em Gerente / 22 Em Boveda (2/3 - 1/3)"}`
    )
    .button("§d[Que siga la rumba en NOMADIX!]", "textures/items/nether_star")
    .button("§e[Saludos a toda Villa Esmeralda!]", "textures/items/emerald")
    .button("§6[Feliz celebracion / Cumpleanos!]", "textures/items/fireworks")
    .button("§b[Escribir dedicatoria personalizada...]", "textures/items/book_writable")
    .button("§7[Volver]", "textures/items/arrow");

  const executeTip = (dedication) => {
    if (!consumePlainEmeralds(player, TIP_DJ_PRICE)) {
      player.sendMessage(`§c[PROPINA] Necesitas ${TIP_DJ_PRICE} Esmeraldas (1 stack) para darle propina al DJ.`);
      if (typeof goBack === "function") goBack();
      return;
    }
    splitClubRevenue(TIP_DJ_PRICE, `Propina al DJ de ${player.name} (${TIP_DJ_PRICE} Em)`, player, isAdmin);
    const loc = getDiscoLoc();
    const b = getStageBounds(loc);
    const cleanMsg = String(dedication || "Que siga la rumba en NOMADIX!").trim().slice(0, 80);

    world.sendMessage(
      `§d§l[PROPINA AL DJ EN NOMADIX!]§r §e${player.name} §fdejo §a1 stack de Esmeraldas §fal DJ!\n` +
      `§fDedicatoria: §b"${cleanMsg}"`
    );
    if (discoCtx && typeof discoCtx.sendDiscordEvent === "function") {
      discoCtx.sendDiscordEvent(
        "avisos",
        "Propina al DJ en NOMADIX!",
        `**De:** ${player.name}\n**Monto:** 64 Esmeraldas (1 stack)\n**Dedicatoria:** "${cleanMsg}"`,
        15277667
      );
    }

    if (b) {
      const dim = world.getDimension(b.dimId);
      const hx = b.djX !== null ? b.djX : b.cx;
      const hy = b.djY !== null ? b.djY + 1.2 : b.floorY + 2.0;
      const hz = b.djZ !== null ? b.djZ : b.cz;
      for (let i = 0; i < 16; i++) {
        try {
          dim.spawnParticle(i % 2 === 0 ? "minecraft:heart_particle" : "minecraft:totem_particle", {
            x: hx + (Math.random() - 0.5) * 2.5,
            y: hy + Math.random() * 1.8,
            z: hz + (Math.random() - 0.5) * 2.5
          });
        } catch (e) {}
      }
      if (loc) {
        triggerBeaconBeams(loc, null, 6);
        triggerDiscoFireworks(loc, null, 3, "techo");
      }
    }
    for (const p of world.getAllPlayers()) {
      try { if (p && p.isValid()) p.playSound("random.levelup", { volume: 0.75, pitch: 1.2 }); } catch (e) {}
    }
    if (typeof goBack === "function") goBack();
  };

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) {
      if (typeof goBack === "function") goBack();
      return;
    }
    if (res.selection === 0) executeTip("Que siga la rumba en NOMADIX!");
    else if (res.selection === 1) executeTip("Saludos a toda Villa Esmeralda!");
    else if (res.selection === 2) executeTip("Feliz celebracion / Cumpleanos!");
    else if (res.selection === 3) {
      const modal = new ModalFormData()
        .title("§d[DEDICATORIA PARA EL DJ]§r")
        .textField("Tu mensaje (max 80 caracteres)", "Ej: Gracias por el temazo!", "");
      showFormSafely(player, modal).then((mr) => {
        if (mr && !mr.canceled && mr.formValues) {
          executeTip(String(mr.formValues[0] || "").trim() || "Que siga la rumba en NOMADIX!");
        } else if (typeof goBack === "function") {
          goBack();
        }
      });
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}

function openDrinkStatsMenu(player, isAdmin, goBack) {
  const stats = getDrinkStats();
  const onlineByLower = new Map();
  for (const p of world.getAllPlayers()) {
    if (p && p.isValid()) onlineByLower.set(p.name.toLowerCase(), p);
  }
  let dirty = false;
  for (const k of Object.keys(stats)) {
    const rec = getOrInitDrinkRec(stats, stats[k]?.name || k);
    if (syncRecDailyAndPartyState(rec, onlineByLower.get(k) || null)) dirty = true;
  }
  if (dirty) saveDrinkStats(stats);

  const rows = Object.entries(stats)
    .map(([k, v]) => {
      const online = onlineByLower.get(k);
      const isBorracho = online ? online.hasTag("tag_borracho") : Boolean(v.isBorracho);
      const isPro = online ? online.hasTag("tag_bebedor_pro") : Boolean(v.isBebedorPro);
      return {
        key: k,
        name: online ? online.name : String(v.name || k),
        drinks: Math.floor(Number(v.drinks || 0)),
        spent: Math.floor(Number(v.spent || 0)),
        isBorracho,
        isPro,
        online
      };
    })
    .filter((r) => r.drinks > 0 || r.spent > 0 || r.isBorracho || r.isPro)
    .sort((a, b) => (b.spent - a.spent) || (b.drinks - a.drinks));

  let body = `§fLogros de alcohol fuerte §7(Vino y Champan NO cuentan):\n`;
  body += `§e[Bebedor Profesional]§7: ${BEBEDOR_PRO_DRINKS} tragos (por fiesta/dia -> §a-10% en tragos§7)\n`;
  body += `§4[Borracho]§7: ${BORRACHO_SPENT_EM} Em en alcohol o ${BORRACHO_DRINKS} tragos (fijo hasta 7 dias reales sobrio o Pocion).\n`;
  body += `§8* El contador de tragos se reinicia cada 1 dia real (excepto [Borracho] o [Bebedor Pro] activo).\n\n`;

  if (rows.length === 0) {
    body += "§7Todavia nadie ha tomado alcohol fuerte en NOMADIX.";
  } else {
    for (const r of rows.slice(0, 20)) {
      const badge = r.isBorracho ? "§4[Borracho]" : (r.isPro ? "§e[Bebedor Pro]" : "§7Normal");
      body += `§f- ${r.name}: ${badge} §7| §b${r.drinks} tragos §7| §a${r.spent} Em\n`;
    }
  }

  const form = new ActionFormData()
    .title("§e[REGISTRO DE BEBEDORES]§r")
    .body(body);

  const cureTargets = isAdmin ? rows.filter((r) => r.isBorracho) : [];
  for (const r of cureTargets) {
    form.button(`§a[Rehabilitar a ${r.name} (Quitar Borracho)]`, "textures/items/milk_bucket");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openDrinkStatsMenu(player, isAdmin, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) {
      if (typeof goBack === "function") goBack();
      return;
    }
    if (res.selection < cureTargets.length) {
      const target = cureTargets[res.selection];
      const freshStats = getDrinkStats();
      const rec = getOrInitDrinkRec(freshStats, target.name);
      rec.drinksSinceCure = 0;
      rec.spentSinceCure = 0;
      rec.lastAlcoholAtMs = 0;
      rec.isBorracho = false;
      if (target.online && target.online.isValid()) {
        try { target.online.removeTag("tag_borracho"); } catch (e) {}
        rec.pendingCure = false;
        target.online.sendMessage("§a§l[REHABILITADO!]§r §fUn Administrador te quito el estigma de §4[Borracho]§f!");
        try { target.online.playSound("random.levelup", { volume: 0.9, pitch: 1.2 }); } catch (e) {}
      } else {
        rec.pendingCure = true;
      }
      saveDrinkStats(freshStats);
      player.sendMessage(`§a[NOMADIX] Rehabilitaste a §e${target.name}§a (estigma [Borracho] retirado).`);
      back();
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}

function openPartyControlMenu(player, goBack) {
  const pid = getPartyId();
  const fee = getEntryFee();
  const freeOn = isFreeEntryOn();
  const inLoc = getDiscoInLoc();
  const outLoc = getDiscoOutLoc();
  const zone = getDiscoZone();
  const draftA = discoDraftCornerA.get(player.id);
  const vips = getVips();

  const zoneLine = zone
    ? `§a(${zone.minX},${zone.minY},${zone.minZ}) -> (${zone.maxX},${zone.maxY},${zone.maxZ}) §7[${zone.maxX - zone.minX + 1}x${zone.maxY - zone.minY + 1}x${zone.maxZ - zone.minZ + 1}]`
    : "§cSin marcar";
  const ledZone = getLedZone();
  const ledOn = isLedFloorOn();
  const ledDraftA = ledDraftCornerA.get(player.id);
  const fwLabel = getFireworkModeLabel();
  const roofOn = isRoofBeaconOn();

  const form = new ActionFormData()
    .title("§e[CONTROL DE FIESTA Y PORTEROS]§r")
    .body(
      `§fFiesta actual: §d#${pid} §7| Brazaletes: §a${countActivePasses()}\n` +
      `§fEntrada: ${freeOn ? "§aGRATIS (Entrada Libre)" : `§e${fee} Esmeraldas`} §7(2/3 Gerente / resto Boveda | Staff 50/50)\n` +
      `§fZona NOMADIX: ${zoneLine}\n` +
      `§fCohetes: §e${fwLabel} §7| Faro Techo: ${roofOn ? "§aON" : "§cOFF"}\n` +
      `§fPista LED: ${ledOn ? "§aON" : "§cOFF"} ${ledZone ? `§7(${ledZone.maxX - ledZone.minX + 1}x${ledZone.maxZ - ledZone.minZ + 1} en Y=${ledZone.y})` : "§c(Sin marcar)"}\n` +
      `§fBorrador LED A: ${ledDraftA ? `§aX:${ledDraftA.x}, Y:${ledDraftA.y}, Z:${ledDraftA.z}` : "§7No marcada"}\n` +
      `§fBorrador Esquina A: ${draftA ? `§aX:${draftA.x}, Y:${draftA.y}, Z:${draftA.z}` : "§7No marcada"}\n` +
      `§fPunto Interior: ${inLoc ? `§aX:${inLoc.x}, Y:${inLoc.y}, Z:${inLoc.z}` : "§cSin fijar"}\n` +
      `§fPunto Exterior: ${outLoc ? `§aX:${outLoc.x}, Y:${outLoc.y}, Z:${outLoc.z}` : "§cSin fijar"}\n` +
      `§fVIPs gratis: §b${vips.length}`
    );
  const facadeOn = isFacadeGlowOn();
  const actions = [];
  form.button(ledOn ? "§a[Pista LED: ON]" : "§7[Pista LED: OFF]", "textures/items/glowstone_dust");
  actions.push("ledToggle");
  form.button("§d[Pista LED: 1. Fijar Esquina A (Piso)]", "textures/items/compass_item");
  actions.push("ledSetA");
  form.button("§d[Pista LED: 2. Fijar Esquina B y Guardar]", "textures/items/nether_star");
  actions.push("ledSetB");
  if (zone) {
    form.button("§e[Pista LED: Usar Centro 6x6 (Piso 1)]", "textures/items/emerald");
    actions.push("ledAutoCenter");
  }
  if (ledZone) {
    form.button("§c[Pista LED: Restaurar Piso Original]", "textures/blocks/barrier");
    actions.push("ledRestore");
  }
  form.button(`§c[Modo Cohetes: ${fwLabel} (Cambiar)]`, "textures/items/fireworks");
  actions.push("fwMode");
  form.button(roofOn ? "§a[Faro Laser en el Techo: ON]" : "§7[Faro Laser en el Techo: OFF]", "textures/items/glowstone_dust");
  actions.push("roofBeacon");
  form.button("§a[Aplicar Medidas Oficiales NOMADIX]", "textures/items/emerald");
  actions.push("applyPreset");
  form.button("§d[Zona Disco: 1. Fijar Esquina A (Aqui)]", "textures/items/compass_item");
  actions.push("setA");
  form.button("§d[Zona Disco: 2. Fijar Esquina B y Guardar]", "textures/items/nether_star");
  actions.push("setB");
  if (zone) {
    form.button("§b[Ver Bordes de Zona A -> B]", "textures/items/glowstone_dust");
    actions.push("showZone");
  }
  form.button(facadeOn ? "§b[Brillo Exterior Fachada: ON]" : "§7[Brillo Exterior Fachada: OFF]", "textures/items/glowstone_dust");
  actions.push("facadeGlow");
  form.button("§c[Terminar Fiesta / Reiniciar Brazaletes]", "textures/blocks/barrier");
  actions.push("endParty");
  form.button(freeOn ? "§a[Entrada Libre: ON]" : "§7[Entrada Libre: OFF]", "textures/items/emerald");
  actions.push("freeEntry");
  form.button(`§e[Cambiar Precio Entrada (${fee} Em)]`, "textures/items/gold_ingot");
  actions.push("fee");
  form.button(`§b[Lista VIP (${vips.length})]`, "textures/items/name_tag");
  actions.push("vips");
  form.button("§a[Fijar Punto Interior (Aqui)]", "textures/items/compass_item");
  actions.push("setIn");
  form.button("§7[Fijar Punto Exterior (Aqui)]", "textures/items/compass_item");
  actions.push("setOut");
  form.button("§7[Volver]", "textures/items/arrow");
  actions.push("back");

  const back = () => openPartyControlMenu(player, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    const act = actions[res.selection];
    if (act === "ledToggle") {
      if (!ledOn && !ledZone) {
        player.sendMessage("§c[PISTA LED] Primero marca la Pista LED (o pulsa [Usar Centro 6x6]).");
      } else {
        try { world.setDynamicProperty(DISCO_LED_ON_KEY, !ledOn); } catch (e) {}
        if (ledOn) restoreLedFloor();
        player.sendMessage(`§d[NOMADIX] Pista LED ${!ledOn ? "§aACTIVADA (se prende al sonar musica)" : "§cDESACTIVADA (piso restaurado)"}§d.`);
      }
      back();
    } else if (act === "ledSetA") {
      const a = {
        dimId: player.dimension.id,
        x: Math.floor(player.location.x),
        y: Math.floor(player.location.y) - 1,
        z: Math.floor(player.location.z)
      };
      ledDraftCornerA.set(player.id, a);
      player.sendMessage(`§d[PISTA LED] Esquina A del piso fijada en X:${a.x}, Y:${a.y}, Z:${a.z}. Parate en la esquina opuesta y pulsa [2. Fijar Esquina B].`);
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
      back();
    } else if (act === "ledSetB") {
      const a = ledDraftCornerA.get(player.id);
      if (!a) {
        player.sendMessage("§c[PISTA LED] Primero fija la Esquina A.");
        back();
        return;
      }
      if (a.dimId !== player.dimension.id) {
        player.sendMessage("§c[PISTA LED] Ambos puntos deben estar en la misma dimension.");
        back();
        return;
      }
      const bx = Math.floor(player.location.x);
      const bz = Math.floor(player.location.z);
      const minX = Math.min(a.x, bx);
      const maxX = Math.max(a.x, bx);
      const minZ = Math.min(a.z, bz);
      const maxZ = Math.max(a.z, bz);
      const sx = maxX - minX + 1;
      const sz = maxZ - minZ + 1;
      if (sx > MAX_LED_SPAN || sz > MAX_LED_SPAN) {
        player.sendMessage(`§c[PISTA LED] Maximo ${MAX_LED_SPAN}x${MAX_LED_SPAN} para evitar lag en moviles (tu area: ${sx}x${sz}).`);
        back();
        return;
      }
      restoreLedFloor();
      const lz = { dimId: a.dimId, y: a.y, minX, maxX, minZ, maxZ };
      saveJson(DISCO_LED_ZONE_KEY, lz);
      const saved = snapshotLedZone(lz);
      ledDraftCornerA.delete(player.id);
      try { world.setDynamicProperty(DISCO_LED_ON_KEY, true); } catch (e) {}
      player.sendMessage(`§a[PISTA LED] Guardada (${sx}x${sz}, Y=${a.y}, ${saved} bloques seguros respaldados) y ACTIVADA!`);
      back();
    } else if (act === "ledAutoCenter" && zone) {
      restoreLedFloor();
      const cx = Math.floor((zone.minX + zone.maxX) / 2);
      const cz = Math.floor((zone.minZ + zone.maxZ) / 2);
      const lz = { dimId: zone.dimId, y: zone.minY - 1, minX: cx - 2, maxX: cx + 3, minZ: cz - 2, maxZ: cz + 3 };
      saveJson(DISCO_LED_ZONE_KEY, lz);
      const saved = snapshotLedZone(lz);
      try { world.setDynamicProperty(DISCO_LED_ON_KEY, true); } catch (e) {}
      player.sendMessage(`§a[PISTA LED] Centro 6x6 fijado en Y=${lz.y} (${lz.minX}..${lz.maxX}, ${lz.minZ}..${lz.maxZ} | ${saved} bloques respaldados) y ACTIVADO!`);
      back();
    } else if (act === "ledRestore") {
      const n = restoreLedFloor();
      try { world.setDynamicProperty(DISCO_LED_ON_KEY, false); } catch (e) {}
      player.sendMessage(`§a[PISTA LED] ${n} bloques restaurados a su estado original.`);
      back();
    } else if (act === "fwMode") {
      const next = cycleFireworkMode();
      player.sendMessage(`§e[NOMADIX] Cohetes ahora se lanzan en: §a${getFireworkModeLabel(next)}§e!`);
      back();
    } else if (act === "roofBeacon") {
      try { world.setDynamicProperty(DISCO_ROOF_BEACON_KEY, !roofOn); } catch (e) {}
      player.sendMessage(`§b[NOMADIX] Faro Laser en el Techo ${!roofOn ? "§aACTIVADO" : "§cDESACTIVADO"}§b.`);
      back();
    } else if (act === "applyPreset") {
      saveDiscoZone(NOMADIX_DEFAULT_ZONE);
      showZoneOutline(player, NOMADIX_DEFAULT_ZONE);
      try { player.playSound("random.levelup", { volume: 0.9, pitch: 1.2 }); } catch (e) {}
      player.sendMessage("§a[NOMADIX] Medidas oficiales aplicadas (X:1666..1683, Y:63..70, Z:-1219..-1205)!");
      back();
    } else if (act === "facadeGlow") {
      try { world.setDynamicProperty(DISCO_FACADE_GLOW_KEY, !facadeOn); } catch (e) {}
      player.sendMessage(`§b[NOMADIX] Brillo exterior en fachada ${!facadeOn ? "§aACTIVADO" : "§cDESACTIVADO"}§b.`);
      back();
    } else if (act === "setA") {
      const a = {
        dimId: player.dimension.id,
        x: Math.floor(player.location.x),
        y: Math.floor(player.location.y),
        z: Math.floor(player.location.z)
      };
      discoDraftCornerA.set(player.id, a);
      player.sendMessage(`§d[NOMADIX] Esquina A fijada en X:${a.x}, Y:${a.y}, Z:${a.z}. Ahora sube al techo de la esquina opuesta y pulsa [2. Fijar Esquina B y Guardar].`);
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
      back();
    } else if (act === "setB") {
      const a = discoDraftCornerA.get(player.id);
      if (!a) {
        player.sendMessage("§c[NOMADIX] Primero fija la Esquina A.");
        back();
        return;
      }
      if (a.dimId !== player.dimension.id) {
        player.sendMessage("§c[NOMADIX] La Esquina B debe estar en la misma dimension que la Esquina A.");
        back();
        return;
      }
      const bx = Math.floor(player.location.x);
      const by = Math.floor(player.location.y);
      const bz = Math.floor(player.location.z);
      const minX = Math.min(a.x, bx);
      const maxX = Math.max(a.x, bx);
      const minY = Math.min(a.y, by);
      const maxY = Math.max(a.y, by);
      const minZ = Math.min(a.z, bz);
      const maxZ = Math.max(a.z, bz);
      const sx = maxX - minX + 1;
      const sy = maxY - minY + 1;
      const sz = maxZ - minZ + 1;
      if (sx < 4 || sz < 4) {
        player.sendMessage(`§c[NOMADIX] Esquina A y Esquina B estan en la misma pared (${sx}x${sy}x${sz})! Marca esquinas diagonales opuestas.`);
        back();
        return;
      }
      if (sx > MAX_DISCO_SPAN_XZ || sz > MAX_DISCO_SPAN_XZ || sy > MAX_DISCO_SPAN_Y) {
        player.sendMessage(`§c[NOMADIX] Zona demasiado grande (${sx}x${sy}x${sz}). Maximo: ${MAX_DISCO_SPAN_XZ}x${MAX_DISCO_SPAN_Y}x${MAX_DISCO_SPAN_XZ}.`);
        back();
        return;
      }
      const newZone = { dimId: a.dimId, minX, maxX, minY, maxY, minZ, maxZ };
      saveDiscoZone(newZone);
      discoDraftCornerA.delete(player.id);
      spawnZoneCornersVfx(player.dimension, newZone);
      showZoneOutline(player, newZone);
      try { player.playSound("random.levelup", { volume: 0.9, pitch: 1.2 }); } catch (e) {}
      player.sendMessage(
        `§a[NOMADIX] Zona 3D guardada (${sx}x${sy}x${sz})!\n` +
        `§f(${minX},${minY},${minZ}) -> (${maxX},${maxY},${maxZ})\n` +
        `§7Todos los que entren recibiran "Bienvenido a NOMADIX" y los efectos cubrirán ambos pisos.`
      );
      back();
    } else if (act === "showZone" && zone) {
      showZoneOutline(player, zone);
      back();
    } else if (act === "endParty") {
      const nextId = pid + 1;
      try {
        world.setDynamicProperty(DISCO_PARTY_ID_KEY, nextId);
        saveJson(DISCO_PASSES_KEY, {});
      } catch (e) {}
      const clearedPros = resetAllBebedorProForPartyEnd(nextId);
      world.sendMessage(
        `§d[NOMADIX] §e${player.name} §fcerro la Fiesta #${pid}. Brazaletes` +
        `${clearedPros > 0 ? ` y ${clearedPros} [Bebedor Profesional]` : ""} reiniciados para la §dFiesta #${nextId}§f!`
      );
      back();
    } else if (act === "freeEntry") {
      try { world.setDynamicProperty(DISCO_FREE_ENTRY_KEY, !freeOn); } catch (e) {}
      player.sendMessage(`§d[NOMADIX] Entrada Libre ${!freeOn ? "§aACTIVADA" : "§cDESACTIVADA"}§d.`);
      back();
    } else if (act === "fee") {
      const modal = new ModalFormData()
        .title("§e[PRECIO DE ENTRADA]§r")
        .textField("Esmeraldas por entrada (2 a 64)", "Ej: 10", String(fee));
      showFormSafely(player, modal).then((mr) => {
        if (mr && !mr.canceled && mr.formValues) {
          const val = Math.max(2, Math.min(64, parseInt(String(mr.formValues[0]).trim(), 10) || fee));
          try { world.setDynamicProperty(DISCO_ENTRY_FEE_KEY, val); } catch (e) {}
          player.sendMessage(`§a[NOMADIX] Entrada actualizada a §e${val} Esmeraldas§a!`);
        }
        back();
      });
    } else if (act === "vips") {
      openVipListMenu(player, back);
    } else if (act === "setIn") {
      const p = saveLocProp(DISCO_IN_LOC_KEY, player.dimension.id, player.location.x, player.location.y, player.location.z);
      player.sendMessage(`§a[NOMADIX] Punto Interior fijado en X:${p.x}, Y:${p.y}, Z:${p.z}!`);
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
      back();
    } else if (act === "setOut") {
      const p = saveLocProp(DISCO_OUT_LOC_KEY, player.dimension.id, player.location.x, player.location.y, player.location.z);
      player.sendMessage(`§a[NOMADIX] Punto Exterior fijado en X:${p.x}, Y:${p.y}, Z:${p.z}!`);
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
            player.sendMessage(`§a[VIP] §e${name} §fahora entra gratis a NOMADIX!`);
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

function openMixesMenu(player, loc, goBack) {
  const form = new ActionFormData()
    .title("§d[MIXES NOMADIX 3D]§r")
    .body("§fMixes largos exclusivos en §dMono 3D§f para la Discoteca (no salen en el Reloj):")
    .button(`§a[Todos los Mixes en Orden (1 -> ${VILLA_DISCO_MIXES.length})]`, "textures/items/record_cat")
    .button("§b[Mixes Aleatorios (Shuffle)]", "textures/items/record_mellohi");
  for (const m of VILLA_DISCO_MIXES) {
    form.button(`§d${m.title}`, "textures/items/record_chirp");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openMixesMenu(player, loc, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) {
      startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, 0, "order", "mixes");
      goBack();
    } else if (res.selection === 1) {
      const idx = Math.floor(Math.random() * VILLA_DISCO_MIXES.length);
      startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, idx, "shuffle", "mixes");
      goBack();
    } else if (res.selection - 2 < VILLA_DISCO_MIXES.length) {
      openMixSingleOrLoopMenu(player, loc, res.selection - 2, back);
    } else {
      goBack();
    }
  });
}

function openMixSingleOrLoopMenu(player, loc, mixIdx, goBack) {
  const mix = VILLA_DISCO_MIXES[mixIdx];
  const form = new ActionFormData()
    .title("§d[MODO MIX NOMADIX]§r")
    .body(`§e${mix.title}\n§fElige como reproducirlo en 3D:`)
    .button("§a[Reproducir 1 Vez]", "textures/items/record_cat")
    .button("§b[Repetir en Bucle]", "textures/items/record_mellohi")
    .button("§7[Volver]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) {
      startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, mixIdx, "single", "mixes");
      goBack();
    } else if (res.selection === 1) {
      startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, mixIdx, "loop", "mixes");
      goBack();
    } else {
      goBack();
    }
  });
}

function openMixRequestMenu(player, loc, isAdmin, goBack) {
  const form = new ActionFormData()
    .title(`§d[PEDIR MIX - ${REQUEST_PRICE} Em]§r`)
    .body(`§fCuesta §a${REQUEST_PRICE} Esmeraldas§f (2/3 Gerente / resto Boveda | Staff 50/50). Elige el Mix 3D:`);
  for (const m of VILLA_DISCO_MIXES) {
    form.button(`§d${m.title}`, "textures/items/record_mellohi");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined || res.selection >= VILLA_DISCO_MIXES.length) {
      goBack();
      return;
    }
    const idx = res.selection;
    if (!consumePlainEmeralds(player, REQUEST_PRICE)) {
      player.sendMessage(`§c[NOMADIX] Necesitas ${REQUEST_PRICE} Esmeraldas para pedir un mix al DJ.`);
      goBack();
      return;
    }
    splitClubRevenue(REQUEST_PRICE, `Peticion de mix de ${player.name}`, player, isAdmin);
    world.sendMessage(`§d[DJ NOMADIX] §e${player.name} §fpidio el mix: §a${VILLA_DISCO_MIXES[idx].title}§f!`);
    startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, idx, "single", "mixes");
    goBack();
  });
}

function openSongPickerMenu(player, loc, isPaidRequest, isAdmin, goBack) {
  const form = new ActionFormData()
    .title(isPaidRequest ? `§e[PEDIR CANCION - ${REQUEST_PRICE} Em]§r` : "§e[ELEGIR CANCION]§r")
    .body(isPaidRequest ? `§fCuesta §a${REQUEST_PRICE} Esmeraldas§f (2/3 Gerente / resto Boveda | Staff 50/50):` : "§fSelecciona la pista para NOMADIX:");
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
      if (!consumePlainEmeralds(player, REQUEST_PRICE)) {
        player.sendMessage(`§c[NOMADIX] Necesitas ${REQUEST_PRICE} Esmeraldas para pedir una cancion al DJ.`);
        goBack();
        return;
      }
      splitClubRevenue(REQUEST_PRICE, `Peticion de cancion de ${player.name}`, player, isAdmin);
      world.sendMessage(`§d[DJ NOMADIX] §e${player.name} §fpidio: §a${VILLA_TRACKS[idx].title}§f!`);
    }
    startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, idx, "order");
    goBack();
  });
}

function openDrinksMenu(player, isAdmin, canManage, goBack) {
  const hasProDiscount = hasActiveBebedorProDiscount(player);
  const form = new ActionFormData()
    .title("§b[BARRA DE TRAGOS - NOMADIX]§r")
    .body(
      (hasProDiscount ? `§e[Bebedor Profesional ACTIVO] §a10% de descuento aplicado!\n` : "") +
      `§fTragos de la casa: §a${applyProDiscount(DRINK_PRICE, hasProDiscount)} Esmeraldas${hasProDiscount ? " §7(antes 3)" : " §7(2 Gerente / 1 Boveda | Staff 50/50)"}.\n` +
      `§eChampan VIP: §a${applyProDiscount(CHAMPAGNE_PRICE, hasProDiscount)} Esmeraldas${hasProDiscount ? " §7(antes 9)" : " §7(6 Gerente / 3 Boveda)"} - Vuelo 10m!\n` +
      `§7Vino y Champan NO cuentan para logros de alcoholismo.\n` +
      `§8El contador diario se reinicia cada 1 dia real (excepto [Borracho] o [Bebedor Pro] activo).`
    );
  for (const d of REGULAR_DRINKS) {
    const baseP = d.price || DRINK_PRICE;
    const p = applyProDiscount(baseP, hasProDiscount);
    form.button(`${d.itemName} §a(${p} Em${hasProDiscount ? " -10%" : ""})\n§7${d.effectDesc}`, "textures/items/potion_bottle_drinkable");
  }
  const tequilaPriceShown = applyProDiscount(TEQUILA_PICHE_PRICE, hasProDiscount);
  form.button(`§4[Shot de Tequila piche - TODOS (${tequilaPriceShown} Em${hasProDiscount ? " -10%" : ""})]`, "textures/items/nether_star");
  form.button("§6[Invitar Ronda a Toda la Pista]", "textures/items/gold_ingot");
  if (canManage) {
    form.button("§e[Bartender: Preparar Botellas de Agua]", "textures/items/potion_bottle_drinkable");
  }
  form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");

  const tequilaIdx = REGULAR_DRINKS.length;
  const roundIdx = tequilaIdx + 1;
  const prepIdx = tequilaIdx + 2;

  const backDrinks = () => openDrinksMenu(player, isAdmin, canManage, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) {
      if (typeof goBack === "function") goBack();
      return;
    }
    const sel = res.selection;
    if (sel < REGULAR_DRINKS.length) {
      const drink = REGULAR_DRINKS[sel];
      const price = applyProDiscount(drink.price || DRINK_PRICE, hasActiveBebedorProDiscount(player));
      if (!consumePlainEmeralds(player, price)) {
        player.sendMessage(`§c[BARRA] Necesitas ${price} Esmeraldas.`);
        backDrinks();
        return;
      }
      splitClubRevenue(price, `${drink.label} vendido a ${player.name}`, player, isAdmin);
      if (drink.countsForAlcoholic) {
        recordAlcoholSpend(player, price);
      }
      giveItemSafe(player, createDiscoDrinkItem(drink));
      player.sendMessage(`§b[BARRA] §fServido! Recibiste ${drink.itemName}§f. Bebelo cuando quieras!`);
      try { player.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
      backDrinks();
    } else if (sel === tequilaIdx) {
      openTequilaPicheConfirmMenu(player, isAdmin, backDrinks);
    } else if (sel === roundIdx) {
      openRoundMenu(player, isAdmin, backDrinks);
    } else if (canManage && sel === prepIdx) {
      openBartenderPrepMenu(player, backDrinks);
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}

function openTequilaPicheConfirmMenu(player, isAdmin, goBack) {
  const targets = getPlayersInDisco(player, 18, true);
  const have = countPlainEmeralds(player);
  const hasProDiscount = hasActiveBebedorProDiscount(player);
  const finalPrice = applyProDiscount(TEQUILA_PICHE_PRICE, hasProDiscount);
  const form = new ActionFormData()
    .title("§4[SHOT DE TEQUILA PICHE]§r")
    .body(
      `§fCosto: §c${finalPrice} Esmeraldas ${hasProDiscount ? "§a(-10% Bebedor Pro!) " : "§7(2 stacks "}§7| Tienes: ${have}${hasProDiscount ? "" : ")"}\n` +
      `§fReparte 1 botella a §eTODOS en NOMADIX §7(${targets.length} jugador(es) ahora).\n\n` +
      `§4Efecto al beberlo:\n` +
      `§c- Ceguera + Oscuridad\n` +
      `§c- Mareo extremo + Lentitud II\n` +
      `§c- Veneno + Flotacion breve\n` +
      `§c- Flashes neon y textos glitcheados!\n\n` +
      `§7(Reparto: Normal 2/3 Gerente - 1/3 Boveda | Staff 50/50)`
    )
    .button(`§4[PAGAR ${finalPrice} Em Y REPARTIR A TODOS]`, "textures/items/nether_star")
    .button("§7[Cancelar]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection !== 0) {
      goBack();
      return;
    }
    const freshTargets = getPlayersInDisco(player, 18, true);
    if (freshTargets.length === 0) {
      player.sendMessage("§c[BARRA] No se encontro ningun jugador para entregar el trago.");
      goBack();
      return;
    }
    const payPrice = applyProDiscount(TEQUILA_PICHE_PRICE, hasActiveBebedorProDiscount(player));
    if (!consumePlainEmeralds(player, payPrice)) {
      player.sendMessage(`§c[BARRA] Necesitas ${payPrice} Esmeraldas para pedir el Shot de Tequila piche.`);
      goBack();
      return;
    }
    splitClubRevenue(payPrice, `Shot de Tequila piche de ${player.name} (${payPrice} Em)`, player, isAdmin);
    recordAlcoholSpend(player, payPrice);
    for (const t of freshTargets) {
      giveItemSafe(t, createDiscoDrinkItem(TEQUILA_PICHE));
      try { t.playSound("ambient.weather.thunder", { volume: 0.65, pitch: 1.4 }); } catch (e) {}
      try {
        t.dimension.spawnParticle("minecraft:basic_flame_particle", {
          x: t.location.x,
          y: t.location.y + 1.2,
          z: t.location.z
        });
      } catch (e) {}
    }
    world.sendMessage(
      `§4§l[TEQUILA PICHE EN NOMADIX!]§r §e${player.name} §fgasto ${payPrice} Esmeraldas y repartio un §4Shot de Tequila piche §fa TODOS en la disco (${freshTargets.length} jugadores)! Beban bajo su propio riesgo!`
    );
    goBack();
  });
}

function openRoundMenu(player, isAdmin, goBack) {
  const targets = getPlayersInDisco(player, 16, true);
  const hasProDiscount = hasActiveBebedorProDiscount(player);
  const form = new ActionFormData()
    .title("§6[INVITAR RONDA VIP]§r")
    .body(
      `§fJugadores en NOMADIX: §a${targets.length}${hasProDiscount ? " §e(-10% Bebedor Pro)" : ""}\n` +
      `§fElige el trago para repartir a TODOS (2/3 Gerente / resto Boveda | Staff 50/50):`
    );
  for (const d of REGULAR_DRINKS) {
    const unit = d.price || DRINK_PRICE;
    const cost = applyProDiscount(targets.length * unit, hasProDiscount);
    form.button(`${d.itemName} §7(${cost} Em total${hasProDiscount ? " -10%" : ""})`, "textures/items/potion_bottle_drinkable");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined || res.selection >= REGULAR_DRINKS.length) {
      goBack();
      return;
    }
    const freshTargets = getPlayersInDisco(player, 16, true);
    const drink = REGULAR_DRINKS[res.selection];
    const unit = drink.price || DRINK_PRICE;
    const freshCost = applyProDiscount(freshTargets.length * unit, hasActiveBebedorProDiscount(player));
    if (freshTargets.length === 0) {
      player.sendMessage("§c[BARRA] No se encontro ningun jugador.");
      goBack();
      return;
    }
    if (!consumePlainEmeralds(player, freshCost)) {
      player.sendMessage(`§c[BARRA] Necesitas ${freshCost} Esmeraldas para esta ronda.`);
      goBack();
      return;
    }
    splitClubRevenue(freshCost, `Ronda VIP de ${player.name} (${freshTargets.length}x ${drink.label})`, player, isAdmin);
    if (drink.countsForAlcoholic) {
      recordAlcoholSpend(player, freshCost);
    }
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
    world.sendMessage(`§6§l[RONDA VIP NOMADIX!]§r §e${player.name} §finvito una ronda de ${drink.itemName} §fa toda la disco (${freshTargets.length} jugadores)! SALUD!`);
    goBack();
  });
}

function openBartenderPrepMenu(player, goBack) {
  const waterCount = countPlainWaterBottles(player);
  const form = new ActionFormData()
    .title("§e[BARTENDER: PREPARAR TRAGOS]§r")
    .body(
      `§fBotellas de agua en tu inventario: §b${waterCount}\n` +
      `§7Convierte hasta §e8 botellas de agua§7 en tragos oficiales de NOMADIX para repartir en la barra o guardar en un §aCofre-Tienda§7!`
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
      .title("§d[ADMIN - NOMADIX]§r")
      .body(
        `§fGerente / Dueno: §e${mgr || "Sin asignar"}\n` +
        `§fTocadiscos Disco: ${loc ? `§aX:${loc.x}, Y:${loc.y}, Z:${loc.z}` : "§cSin fijar"}\n\n` +
        `§7Comandos para tus 4 NPCs (al interactuar):\n` +
        `§b/execute as @initiator run scriptevent villa:disco_entrada\n` +
        `§b/execute as @initiator run scriptevent villa:disco_salida\n` +
        `§b/execute as @initiator run scriptevent villa:disco_dj\n` +
        `§b/execute as @initiator run scriptevent villa:disco_bar`
      )
      .button("§e[Asignar Gerente / Dueno DJ]", "textures/items/name_tag");
    const adminActions = ["assign"];
    if (mgr) {
      form.button(`§c[Quitar Gerente Actual (${mgr})]`, "textures/blocks/barrier");
      adminActions.push("remove_mgr");
    }
    form.button("§a[Fijar Tocadiscos (Mirar o Cerca)]", "textures/items/record_cat");
    adminActions.push("bind_jb");
    form.button("§d[Abrir Panel DJ / NOMADIX]", "textures/items/fireworks");
    adminActions.push("open_panel");
    form.button("§7[Volver]", "textures/items/arrow");
    adminActions.push("back");

    const back = () => openAdminDiscotecaMenu(admin, callbacks, goBack);
    showFormSafely(admin, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = adminActions[res.selection];
      if (act === "assign") {
        const players = world.getAllPlayers().filter((p) => p && p.isValid());
        const names = players.map((p) => p.name);
        names.unshift("(Usar nombre escrito abajo)");
        const modal = new ModalFormData()
          .title("§e[GERENTE DE NOMADIX]§r")
          .dropdown("Jugador conectado", names, 0)
          .textField("O nombre exacto", "Ej: NombreJugador", "");
        showFormSafely(admin, modal).then((mr) => {
          if (mr && !mr.canceled && mr.formValues) {
            const idx = Number(mr.formValues[0]) || 0;
            const typed = String(mr.formValues[1] || "").trim();
            const chosen = idx > 0 ? names[idx] : typed;
            if (chosen) {
              world.setDynamicProperty(DISCO_MANAGER_KEY, chosen);
              admin.sendMessage(`§a[NOMADIX] §e${chosen} §fahora es el Gerente / Dueno DJ!`);
            } else {
              admin.sendMessage("§e[NOMADIX] Elige un jugador o escribe un nombre (para quitar usa el boton rojo).");
            }
          }
          back();
        });
      } else if (act === "remove_mgr") {
        world.setDynamicProperty(DISCO_MANAGER_KEY, "");
        admin.sendMessage(`§e[NOMADIX] Se retiro a ${mgr} como Gerente (ahora solo Admins).`);
        back();
      } else if (act === "bind_jb") {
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
            admin.sendMessage("§c[NOMADIX] Mira o acercate (5 bloques) a un Tocadiscos, o tocalo con el Reloj y pulsa [Admin: Fijar como Tocadiscos Disco].");
          } else {
            setDiscoLoc(admin, foundBlk.dimension.id, foundBlk.location.x, foundBlk.location.y, foundBlk.location.z);
          }
        } catch (e) {}
        back();
      } else if (act === "open_panel") {
        openDiscotecaMenu(admin, true, back);
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}
