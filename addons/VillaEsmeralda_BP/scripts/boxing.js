import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - ARENA DE BOXEO OFICIAL (1v1 & 2v2)
// Classic (16H) & Heavyweight (20H) | 3x60s rounds | 15s 100% heal rest
// Round 3 Adrenaline | Random Power-Ups | TKO <= 1 heart | Round Sign Runner
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const RING_KEY = "villa_boxing_ring";
const SIGN_TAG = "villa_round_sign";
const SIDEBAR_OBJ_ID = "villa_boxeo_hud";
const SIGN_ITEM_IDS = new Set([
  "minecraft:dragon_head",
  "minecraft:player_head",
  "minecraft:skull",
  "minecraft:golden_chestplate",
  "minecraft:golden_leggings",
  "minecraft:golden_boots",
  "minecraft:iron_chestplate",
  "minecraft:iron_leggings",
  "minecraft:iron_boots",
  "minecraft:diamond_chestplate",
  "minecraft:diamond_leggings",
  "minecraft:diamond_boots",
  "minecraft:chainmail_chestplate",
  "minecraft:netherite_chestplate",
  "minecraft:netherite_leggings",
  "minecraft:netherite_boots",
  "minecraft:oak_sign",
  "minecraft:bamboo_sign",
  "minecraft:acacia_sign",
  "minecraft:cherry_sign",
  "minecraft:crimson_sign",
  "minecraft:emerald",
  "minecraft:bell",
  "minecraft:lantern",
  "minecraft:soul_lantern",
  "minecraft:blaze_rod",
  "minecraft:nether_star"
]);
const ROUND_SECONDS = 60;
const REST_SECONDS = 15;
const COUNTDOWN_SECONDS = 5;
const POWERUP_INTERVAL_TICKS = 100; // 20s (loop runs every 4 ticks)

let boxingCtx = null;
let ringCache = null;
let activeMatch = null;
let signEntityId = null;
let signIntervalId = null;
let signStep = 0;
let signRound = 1;
let lastSignHeadIdx = -1;
let lastSignPos = null;
let signProtectedUntilTick = 0;

export function isBoxingActive() {
  return Boolean(activeMatch);
}

const BET_PAYOUTS_KEY = "villa_bet_payouts";

function loadBetPayouts() {
  try {
    const raw = world.getDynamicProperty(BET_PAYOUTS_KEY);
    return raw && typeof raw === "string" ? JSON.parse(raw) : {};
  } catch (e) { return {}; }
}

function saveBetPayouts(map) {
  try { world.setDynamicProperty(BET_PAYOUTS_KEY, JSON.stringify(map)); } catch (e) {}
}

function giveEmeraldsSafe(player, amount) {
  let rem = Math.max(0, Math.floor(amount));
  if (rem <= 0) return;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    while (rem > 0) {
      const take = Math.min(64, rem);
      const stack = new ItemStack("minecraft:emerald", take);
      const left = inv ? inv.addItem(stack) : stack;
      if (left) player.dimension.spawnItem(left, player.location);
      rem -= take;
    }
  } catch (e) {}
}

function queueBetPayout(playerName, amount) {
  const map = loadBetPayouts();
  map[playerName] = (map[playerName] || 0) + amount;
  saveBetPayouts(map);
}

function countPlainEmeraldsForBet(player) {
  let total = 0;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return 0;
    for (let i = 0; i < inv.size; i++) {
      const it = inv.getItem(i);
      if (it && it.typeId === "minecraft:emerald" && !it.nameTag) total += it.amount;
    }
  } catch (e) {}
  return total;
}

function removePlainEmeraldsForBet(player, amount) {
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv || countPlainEmeraldsForBet(player) < amount) return false;
    let rem = amount;
    for (let i = 0; i < inv.size && rem > 0; i++) {
      const it = inv.getItem(i);
      if (!it || it.typeId !== "minecraft:emerald" || it.nameTag) continue;
      if (it.amount <= rem) { rem -= it.amount; inv.setItem(i, undefined); }
      else { it.amount -= rem; inv.setItem(i, it); rem = 0; }
    }
    return rem === 0;
  } catch (e) { return false; }
}

export function isBoxingBettingOpen() {
  return Boolean(activeMatch && (activeMatch.phase === "countdown" || activeMatch.round === 1));
}

function settleMatchBets(match, winningTeam) {
  if (!match || !match.bets || match.bets.size === 0) return;
  let totalPot = 0;
  let winPool = 0;
  for (const b of match.bets.values()) {
    totalPot += b.amount;
    if (winningTeam && b.team === winningTeam) winPool += b.amount;
  }
  if (totalPot <= 0) return;

  if (!winningTeam || winPool === 0) {
    // Refund 100% if canceled or nobody bet on the winner
    for (const [pid, b] of match.bets.entries()) {
      const p = world.getEntity(pid);
      if (p && p.isValid()) {
        giveEmeraldsSafe(p, b.amount);
        p.sendMessage(`§e[APUESTAS BOXEO] Se te reembolsaron §a${b.amount} Esmeraldas§e.`);
      } else {
        queueBetPayout(b.name, b.amount);
      }
    }
    match.bets.clear();
    return;
  }

  for (const [pid, b] of match.bets.entries()) {
    if (b.team !== winningTeam) continue;
    const payout = Math.max(b.amount, Math.floor((b.amount / winPool) * totalPot));
    const p = world.getEntity(pid);
    if (p && p.isValid()) {
      giveEmeraldsSafe(p, payout);
      p.sendMessage(`§a[APUESTAS BOXEO] Ganaste! Recibiste §e${payout} Esmeraldas§a.`);
    } else {
      queueBetPayout(b.name, payout);
    }
  }
  world.sendMessage(`§6[APUESTAS BOXEO] §fPozo total repartido: §a${totalPot} Esmeraldas §7entre los ganadores de ${winningTeam === "red" ? "§cROJO" : "§9AZUL"}!`);
  if (boxingCtx && typeof boxingCtx.sendDiscordEvent === "function") {
    boxingCtx.sendDiscordEvent(
      "avisos",
      "Apuestas de Boxeo Liquidadas",
      `**Equipo Ganador:** ${winningTeam === "red" ? "Rojo" : "Azul"}\n**Pozo repartido:** ${totalPot} Esmeraldas`,
      15844367
    );
  }
  match.bets.clear();
}

export function openBoxingBetMenu(player, goBack) {
  try {
    if (!player || !player.isValid()) return;
    if (!isBoxingBettingOpen()) {
      player.sendMessage("§e[APUESTAS] Las apuestas solo estan abiertas durante el inicio o Round 1 de un combate.");
      if (typeof goBack === "function") goBack();
      return;
    }
    if (activeMatch.fighters.some((f) => f.id === player.id)) {
      player.sendMessage("§c[APUESTAS] Los peleadores no pueden apostar en su propio combate.");
      if (typeof goBack === "function") goBack();
      return;
    }

    let redPot = 0;
    let bluePot = 0;
    for (const b of activeMatch.bets.values()) {
      if (b.team === "red") redPot += b.amount;
      else bluePot += b.amount;
    }
    const myBet = activeMatch.bets.get(player.id);
    const redNames = activeMatch.fighters.filter((f) => f.team === "red").map((f) => f.name).join(" & ");
    const blueNames = activeMatch.fighters.filter((f) => f.team === "blue").map((f) => f.name).join(" & ");

    if (myBet) {
      const form = new ActionFormData()
        .title("§6[APUESTAS DE BOXEO]§r")
        .body(
          `§fYa apostaste §a${myBet.amount} Esmeraldas §fa ${myBet.team === "red" ? "§cROJO" : "§9AZUL"}§f.\n\n` +
          `§cPozo Rojo (${redNames}): §e${redPot} Em\n` +
          `§9Pozo Azul (${blueNames}): §e${bluePot} Em`
        )
        .button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
      showFormSafely(player, form).then(() => { if (typeof goBack === "function") goBack(); });
      return;
    }

    const have = countPlainEmeraldsForBet(player);
    const modal = new ModalFormData()
      .title("§6[APUESTAS DE BOXEO]§r")
      .dropdown(`Equipo a apostar (Pozo Rojo: ${redPot} | Azul: ${bluePot})`, [
        `Rojo: ${redNames}`,
        `Azul: ${blueNames}`
      ], 0)
      .textField(`Esmeraldas a apostar (1 a 64 | Tienes ${have})`, "Ej: 8", "4");

    showFormSafely(player, modal).then((res) => {
      if (!res || res.canceled || !res.formValues) {
        if (typeof goBack === "function") goBack();
        return;
      }
      if (!isBoxingBettingOpen()) {
        player.sendMessage("§e[APUESTAS] Ya cerro la ventana de apuestas.");
        if (typeof goBack === "function") goBack();
        return;
      }
      const team = Number(res.formValues[0]) === 1 ? "blue" : "red";
      const amount = parseInt(String(res.formValues[1] || "").trim(), 10);
      if (isNaN(amount) || amount < 1 || amount > 64) {
        player.sendMessage("§c[APUESTAS] Monto invalido (1 a 64 Esmeraldas).");
        if (typeof goBack === "function") goBack();
        return;
      }
      if (!removePlainEmeraldsForBet(player, amount)) {
        player.sendMessage(`§c[APUESTAS] No tienes ${amount} Esmeraldas.`);
        if (typeof goBack === "function") goBack();
        return;
      }
      activeMatch.bets.set(player.id, { name: player.name, team, amount });
      player.sendMessage(`§a[APUESTAS] Apostaste §e${amount} Esmeraldas §apor ${team === "red" ? "§cROJO" : "§9AZUL"}§a!`);
      world.sendMessage(`§6[APUESTAS] §e${player.name} §faposto §a${amount} Em §fpor ${team === "red" ? "§cEQUIPO ROJO" : "§9EQUIPO AZUL"}!`);
      if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

export function getBoxingRing() {
  if (ringCache !== undefined && ringCache !== null) return ringCache;
  try {
    const raw = world.getDynamicProperty(RING_KEY);
    if (!raw || typeof raw !== "string") {
      ringCache = null;
      return null;
    }
    const parsed = JSON.parse(raw);
    ringCache = parsed && parsed.center ? parsed : null;
    return ringCache;
  } catch (e) {
    ringCache = null;
    return null;
  }
}

function saveBoxingRing(data) {
  try {
    ringCache = data;
    world.setDynamicProperty(RING_KEY, JSON.stringify(data));
    return true;
  } catch (e) {
    return false;
  }
}

function getRingPartial() {
  const cur = getBoxingRing();
  if (cur) return { ...cur };
  return { redCorner: null, blueCorner: null, center: null, radius: 5, dim: "minecraft:overworld" };
}

function clearStandEquipment(stand) {
  try {
    stand.runCommandAsync("replaceitem entity @s slot.armor.head 0 air").catch(() => {});
    stand.runCommandAsync("replaceitem entity @s slot.armor.chest 0 air").catch(() => {});
    stand.runCommandAsync("replaceitem entity @s slot.armor.legs 0 air").catch(() => {});
    stand.runCommandAsync("replaceitem entity @s slot.armor.feet 0 air").catch(() => {});
    stand.runCommandAsync("replaceitem entity @s slot.weapon.mainhand 0 air").catch(() => {});
    stand.runCommandAsync("replaceitem entity @s slot.weapon.offhand 0 air").catch(() => {});
    signProtectedUntilTick = system.currentTick + 25;
  } catch (e) {}
}

function clearBoxingSidebar() {
  try {
    const existing = world.scoreboard.getObjective(SIDEBAR_OBJ_ID);
    if (existing) world.scoreboard.removeObjective(SIDEBAR_OBJ_ID);
  } catch (e) {}
  try {
    world.getDimension("minecraft:overworld").runCommandAsync("scoreboard objectives setdisplay sidebar").catch(() => {});
  } catch (e) {}
}

function updateBoxingSidebar(match, secsLeft) {
  if (!match) return;
  try {
    let obj = world.scoreboard.getObjective(SIDEBAR_OBJ_ID);
    if (!obj || match._sidebarRound !== match.round) {
      if (obj) {
        try { world.scoreboard.removeObjective(SIDEBAR_OBJ_ID); } catch (e) {}
      }
      obj = world.scoreboard.addObjective(SIDEBAR_OBJ_ID, `§6§l[BOXEO R${match.round}/3]`);
      world.getDimension("minecraft:overworld")
        .runCommandAsync(`scoreboard objectives setdisplay sidebar ${SIDEBAR_OBJ_ID}`)
        .catch(() => {});
      match._sidebarRound = match.round;
    }
    obj.setScore("§eTiempo (seg)", Math.max(0, Math.floor(secsLeft)));
    obj.setScore("§cPuntos Rojo", match.redHits || 0);
    obj.setScore("§9Puntos Azul", match.blueHits || 0);
    for (const f of match.fighters) {
      const label = `${f.team === "red" ? "§c" : "§9"}${f.name.slice(0, 11)} (H)`;
      let hearts = 0;
      if (!f.ko) {
        try {
          const p = world.getEntity(f.id);
          const hp = p?.getComponent("minecraft:health");
          if (hp) hearts = Math.max(0, Math.ceil(hp.currentValue / 2));
        } catch (e) {}
      }
      obj.setScore(label, hearts);
    }
  } catch (e) {}
}

function isIllegalMainhand(item) {
  return Boolean(item && item.typeId !== "minecraft:golden_apple");
}

function healTeamPercent(match, team, pct) {
  if (!match) return;
  for (const f of match.fighters) {
    if (f.team !== team || f.ko) continue;
    try {
      const p = world.getEntity(f.id);
      if (!p || !p.isValid()) continue;
      const hp = p.getComponent("minecraft:health");
      if (hp) {
        const nextVal = pct >= 1
          ? hp.effectiveMax
          : Math.min(hp.effectiveMax, hp.currentValue + hp.effectiveMax * pct);
        hp.setCurrentValue(nextVal);
      }
      p.playSound("random.orb", { volume: 0.9, pitch: 1.4 });
      p.dimension.spawnParticle("minecraft:heart_particle", {
        x: p.location.x,
        y: p.location.y + 1.8,
        z: p.location.z
      });
    } catch (e) {}
  }
}

function playAnnouncerPose(ent, roundNum, poseIdx) {
  const pools = {
    1: [
      "animation.armor_stand.entertain_pose",
      "animation.armor_stand.cancan_a_pose",
      "animation.armor_stand.cancan_b_pose",
      "animation.armor_stand.salute_pose"
    ],
    2: [
      "animation.armor_stand.brandish_pose",
      "animation.armor_stand.cancan_a_pose",
      "animation.armor_stand.entertain_pose",
      "animation.armor_stand.cancan_b_pose"
    ],
    3: [
      "animation.armor_stand.hero_pose",
      "animation.armor_stand.entertain_pose",
      "animation.armor_stand.brandish_pose",
      "animation.armor_stand.riposte_pose"
    ]
  };
  const pool = pools[roundNum] || pools[1];
  const pose = pool[poseIdx % pool.length];
  try {
    ent.playAnimation(pose, { blendOutTime: 0.15, stopExpression: "0" });
  } catch (e) {}
}

function cleanupRoundSigns() {
  if (signIntervalId !== null) {
    try { system.clearRun(signIntervalId); } catch (e) {}
    signIntervalId = null;
  }
  try {
    const dimIds = ["minecraft:overworld", "minecraft:nether", "minecraft:the_end"];
    for (const dId of dimIds) {
      try {
        const dim = world.getDimension(dId);
        const stands = dim.getEntities({ tags: [SIGN_TAG] });
        for (const s of stands) {
          clearStandEquipment(s);
          try { s.remove(); } catch (e) {}
        }
      } catch (e) {}
    }
  } catch (e) {}
  signEntityId = null;
}

function spawnRoundSign(ring, roundNum) {
  cleanupRoundSigns();
  try {
    const dim = world.getDimension(ring.dim || "minecraft:overworld");
    const r = (ring.radius || 5) + 0.65;
    const pos = { x: ring.center.x + r, y: ring.center.y, z: ring.center.z };
    const stand = dim.spawnEntity("minecraft:armor_stand", pos);
    stand.addTag(SIGN_TAG);
    stand.nameTag = roundNum === 3
      ? "§4§l=== [ ROUND FINAL ] ===§r\n§c¡Ultimo Aliento Activado!"
      : roundNum === 2
        ? "§e§l=== [ ROUND 2 ] ===§r\n§6¡Sube la intensidad!"
        : "§6§l=== [ ROUND 1 ] ===§r\n§aVilla Esmeralda Boxing";

    lastSignPos = pos;
    signProtectedUntilTick = system.currentTick + 400;

    // Random Head: none / dragon_head / player_head (always varies from previous round)
    const headPool = [null, "dragon_head", "player_head"];
    let headIdx = Math.floor(Math.random() * headPool.length);
    if (headIdx === lastSignHeadIdx) {
      headIdx = (headIdx + 1 + Math.floor(Math.random() * (headPool.length - 1))) % headPool.length;
    }
    lastSignHeadIdx = headIdx;
    const headId = headPool[headIdx];

    // Full armor presets per round (2 outfits per round, always Chest + Legs + Feet + Mainhand + Offhand)
    const presetPick = Math.floor(Math.random() * 2);
    let outfit;
    if (roundNum === 1) {
      outfit = presetPick === 0
        ? {
            chest: "golden_chestplate",
            legs: "golden_leggings",
            feet: "golden_boots",
            main: "bamboo_sign",
            off: "emerald"
          }
        : {
            chest: "iron_chestplate",
            legs: "iron_leggings",
            feet: "iron_boots",
            main: "oak_sign",
            off: "bell"
          };
    } else if (roundNum === 2) {
      outfit = presetPick === 0
        ? {
            chest: "diamond_chestplate",
            legs: "diamond_leggings",
            feet: "diamond_boots",
            main: "cherry_sign",
            off: "lantern"
          }
        : {
            chest: "chainmail_chestplate",
            legs: "golden_leggings",
            feet: "diamond_boots",
            main: "acacia_sign",
            off: "blaze_rod"
          };
    } else {
      outfit = presetPick === 0
        ? {
            chest: "netherite_chestplate",
            legs: "netherite_leggings",
            feet: "netherite_boots",
            main: "crimson_sign",
            off: "nether_star"
          }
        : {
            chest: "netherite_chestplate",
            legs: "diamond_leggings",
            feet: "golden_boots",
            main: "crimson_sign",
            off: "soul_lantern"
          };
    }

    try { stand.addEffect("resistance", 600, { amplifier: 255, showParticles: false }); } catch (e) {}
    try { stand.addEffect("fire_resistance", 600, { amplifier: 255, showParticles: false }); } catch (e) {}
    try { stand.addEffect("slow_falling", 600, { amplifier: 0, showParticles: false }); } catch (e) {}
    signEntityId = stand.id;
    signStep = 0;
    signRound = roundNum;
    playAnnouncerPose(stand, roundNum, 0);

    // Equip 2 ticks after spawn so clients have the armor stand loaded before replaceitem packets arrive
    system.runTimeout(() => {
      try {
        if (!stand.isValid() || signEntityId !== stand.id) return;
        if (headId === "dragon_head") {
          stand.runCommandAsync("replaceitem entity @s slot.armor.head 0 dragon_head 1")
            .catch(() => stand.runCommandAsync("replaceitem entity @s slot.armor.head 0 skull 1 5").catch(() => {}));
        } else if (headId === "player_head") {
          stand.runCommandAsync("replaceitem entity @s slot.armor.head 0 player_head 1")
            .catch(() => stand.runCommandAsync("replaceitem entity @s slot.armor.head 0 skull 1 3").catch(() => {}));
        }
        stand.runCommandAsync(`replaceitem entity @s slot.armor.chest 0 ${outfit.chest} 1`).catch(() => {});
        stand.runCommandAsync(`replaceitem entity @s slot.armor.legs 0 ${outfit.legs} 1`).catch(() => {});
        stand.runCommandAsync(`replaceitem entity @s slot.armor.feet 0 ${outfit.feet} 1`).catch(() => {});
        stand.runCommandAsync(`replaceitem entity @s slot.weapon.mainhand 0 ${outfit.main} 1`).catch(() => {});
        stand.runCommandAsync(`replaceitem entity @s slot.weapon.offhand 0 ${outfit.off} 1`).catch(() => {});
      } catch (e) {}
    }, 2);

    signIntervalId = system.runInterval(() => glideRoundSign(ring), 1);
  } catch (e) {}
}

function glideRoundSign(ring) {
  if (!signEntityId || !activeMatch) {
    cleanupRoundSigns();
    return;
  }
  try {
    const ent = world.getEntity(signEntityId);
    if (!ent || !ent.isValid()) {
      cleanupRoundSigns();
      return;
    }
    signStep++;
    const totalTicks = activeMatch.phase === "rest" ? REST_SECONDS * 20 : COUNTDOWN_SECONDS * 20;
    const progress = Math.min(1, signStep / Math.max(1, totalTicks));
    const maxClimb = activeMatch.phase === "rest" ? 8.5 : 5.0;
    const r = (ring.radius || 5) + 0.65 - progress * 0.5;
    const angle = (signStep * 0.068) % (Math.PI * 2);
    const tx = ring.center.x + Math.cos(angle) * r;
    const tz = ring.center.z + Math.sin(angle) * r;
    const ty = ring.center.y + progress * maxClimb + Math.sin(signStep * 0.22) * 0.08;
    lastSignPos = { x: tx, y: ty, z: tz };
    signProtectedUntilTick = system.currentTick + 25;
    ent.teleport(
      { x: tx, y: ty, z: tz },
      {
        facingLocation: {
          x: ring.center.x + Math.cos(angle) * (r + 4),
          y: ty + 1,
          z: ring.center.z + Math.sin(angle) * (r + 4)
        }
      }
    );
    if (signStep % 18 === 0) {
      playAnnouncerPose(ent, signRound, Math.floor(signStep / 18));
    }
    if (signStep % 3 === 0) {
      try {
        // Ascending spiral ribbon beneath the announcer's feet
        ent.dimension.spawnParticle("minecraft:totem_particle", { x: tx, y: ty + 0.15, z: tz });
        if (signRound === 1) {
          ent.dimension.spawnParticle("minecraft:totem_particle", { x: tx, y: ty + 2.15, z: tz });
        } else if (signRound === 2) {
          ent.dimension.spawnParticle("minecraft:basic_flame_particle", { x: tx, y: ty + 1.2, z: tz });
          ent.dimension.spawnParticle("minecraft:totem_particle", { x: tx, y: ty + 2.15, z: tz });
        } else {
          ent.dimension.spawnParticle("minecraft:lava_particle", { x: tx, y: ty + 1.5, z: tz });
          ent.dimension.spawnParticle("minecraft:basic_flame_particle", { x: tx, y: ty + 2.15, z: tz });
        }
      } catch (e) {}
    }
  } catch (e) {}
}

function makeTeamHelmet(team) {
  const isRed = team === "red";
  const helmet = new ItemStack("minecraft:leather_helmet", 1);
  helmet.nameTag = isRed ? "§cCasco Boxeo Rojo§r" : "§9Casco Boxeo Azul§r";
  try {
    const dye = helmet.getComponent("minecraft:dyeable");
    if (dye) {
      dye.color = isRed
        ? { red: 0.92, green: 0.12, blue: 0.12 }
        : { red: 0.12, green: 0.35, blue: 0.95 };
    }
  } catch (e) {}
  try {
    helmet.setLore([isRed ? "§7Esquina Roja - Villa Esmeralda" : "§7Esquina Azul - Villa Esmeralda"]);
  } catch (e) {}
  return helmet;
}

function isBoxingHelmet(item) {
  if (!item || item.typeId !== "minecraft:leather_helmet") return false;
  const n = item.nameTag || "";
  return n.includes("Casco Boxeo");
}

function saveAndEquipFighter(fighter) {
  const player = world.getEntity(fighter.id);
  if (!player || !player.isValid()) return;
  try {
    const eq = player.getComponent("minecraft:equippable");
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (eq) {
      // Save & restore original helmet safely
      const oldHead = eq.getEquipment("Head");
      if (oldHead && !isBoxingHelmet(oldHead)) {
        fighter.savedHelmet = oldHead.clone();
      }
      // Gently unequip other armor slots to inventory if space exists
      for (const slot of ["Chest", "Legs", "Feet"]) {
        const piece = eq.getEquipment(slot);
        if (piece && inv) {
          const leftover = inv.addItem(piece);
          if (!leftover) eq.setEquipment(slot, undefined);
        }
      }
      eq.setEquipment("Head", makeTeamHelmet(fighter.team));
    }
    if (inv) {
      inv.addItem(new ItemStack("minecraft:golden_apple", 1));
    }
  } catch (e) {}
}

function restoreFighterEquipment(fighter) {
  try {
    const player = world.getEntity(fighter.id);
    if (!player || !player.isValid()) return;
    const eq = player.getComponent("minecraft:equippable");
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (eq) {
      const cur = eq.getEquipment("Head");
      if (isBoxingHelmet(cur)) {
        eq.setEquipment("Head", fighter.savedHelmet ? fighter.savedHelmet.clone() : undefined);
      } else if (fighter.savedHelmet && inv) {
        inv.addItem(fighter.savedHelmet.clone());
      }
    }
    // Remove leftover boxing helmets from inventory if player moved them
    if (inv) {
      for (let i = 0; i < inv.size; i++) {
        const item = inv.getItem(i);
        if (isBoxingHelmet(item)) {
          inv.setItem(i, undefined);
        }
      }
    }
    player.removeEffect("health_boost");
    player.removeEffect("slowness");
    player.removeEffect("strength");
    player.removeEffect("speed");
    player.removeEffect("weakness");
    player.removeEffect("resistance");
  } catch (e) {}
}

function healFighterFull(player) {
  try {
    if (!player || !player.isValid()) return;
    const hp = player.getComponent("minecraft:health");
    if (hp) {
      hp.setCurrentValue(hp.effectiveMax);
    }
  } catch (e) {}
}

function getFighterHpText(fighter) {
  if (fighter.ko) return "§8KO";
  try {
    const p = world.getEntity(fighter.id);
    if (!p || !p.isValid()) return "§8OFF";
    const hp = p.getComponent("minecraft:health");
    if (!hp) return "?";
    return `${Math.max(0, Math.ceil(hp.currentValue / 2))}H`;
  } catch (e) {
    return "?";
  }
}

function getTeamRemainingHp(team) {
  if (!activeMatch) return 0;
  let sum = 0;
  for (const f of activeMatch.fighters) {
    if (f.team !== team || f.ko) continue;
    try {
      const p = world.getEntity(f.id);
      const hp = p?.getComponent("minecraft:health");
      if (hp) sum += hp.currentValue;
    } catch (e) {}
  }
  return sum;
}

function getFighterById(id) {
  if (!activeMatch) return null;
  return activeMatch.fighters.find((f) => f.id === id) || null;
}

function findOutsidePos(ring, fromPos) {
  const r = (ring.radius || 5) + 2;
  const dx = fromPos.x - ring.center.x;
  const dz = fromPos.z - ring.center.z;
  const len = Math.sqrt(dx * dx + dz * dz) || 1;
  return {
    x: ring.center.x + (dx / len) * r,
    y: ring.center.y + 0.5,
    z: ring.center.z + (dz / len) * r
  };
}

function broadcastNearby(ring, title, subtitle, soundId = null, pitch = 1.0) {
  try {
    const dim = world.getDimension(ring.dim || "minecraft:overworld");
    for (const p of world.getAllPlayers()) {
      if (!p || !p.isValid()) continue;
      const dx = p.location.x - ring.center.x;
      const dz = p.location.z - ring.center.z;
      const isFighter = Boolean(getFighterById(p.id));
      if (!isFighter && (p.dimension.id !== dim.id || dx * dx + dz * dz > 900)) continue;
      if (title) {
        try {
          p.onScreenDisplay.setTitle(title, {
            subtitle: subtitle || "",
            fadeInDuration: 5,
            stayDuration: 35,
            fadeOutDuration: 10
          });
        } catch (e) {}
      }
      if (soundId) {
        try { p.playSound(soundId, { volume: 1.0, pitch }); } catch (e) {}
      }
    }
  } catch (e) {}
}

function grantBoxingPrize(player, withPrize) {
  try {
    if (!player || !player.isValid()) return;
    player.addTag("tag_campeon_boxeo");
    const wins = (player.getDynamicProperty("boxing_wins") ?? 0) + 1;
    player.setDynamicProperty("boxing_wins", wins);

    if (!withPrize) return;

    player.runCommandAsync("give @s elytra 1").catch(() => {});
    if (boxingCtx && typeof boxingCtx.giveEnchantedBookItem === "function") {
      boxingCtx.giveEnchantedBookItem(player, [{ id: "unbreaking", level: 3 }]);
      boxingCtx.giveEnchantedBookItem(player, [{ id: "mending", level: 1 }]);
    }
    player.runCommandAsync("give @s anvil 1").catch(() => {});
    player.runCommandAsync("xp 200L @s").catch(() => {});
    player.runCommandAsync("give @s diamond_block 128").catch(() => {});
    player.runCommandAsync("give @s emerald_block 320").catch(() => {});
    player.runCommandAsync("give @s firework_rocket 320").catch(() => {});
    player.sendMessage("§a[BOXEO] ¡Has recibido tu premio oficial de campeon! (Elytra, libros Irromp. III y Reparacion, yunque, 200L XP, 2 stacks Diamante, 5 stacks Esmeralda y 5 stacks Cohetes.)");
  } catch (e) {}
}

function endMatch(winningTeam, reasonText) {
  if (!activeMatch) return;
  const match = activeMatch;
  activeMatch = null;
  cleanupRoundSigns();
  clearBoxingSidebar();

  const ring = match.ring;
  const winLabel = winningTeam === "red" ? "§cEQUIPO ROJO" : "§9EQUIPO AZUL";
  const winnerNames = match.fighters.filter((f) => f.team === winningTeam).map((f) => f.name).join(" y ");
  const loserNames = match.fighters.filter((f) => f.team !== winningTeam).map((f) => f.name).join(" y ");

  settleMatchBets(match, winningTeam);
  if (match.withPrize && boxingCtx && typeof boxingCtx.recordServerFirst === "function") {
    boxingCtx.recordServerFirst("first_boxing", winnerNames);
  }

  for (const f of match.fighters) {
    restoreFighterEquipment(f);
    try {
      const p = world.getEntity(f.id);
      if (p && p.isValid()) {
        try { p.onScreenDisplay.setActionBar(""); } catch (e) {}
        healFighterFull(p);
        if (f.team === winningTeam) {
          grantBoxingPrize(p, match.withPrize);
          try {
            p.dimension.spawnParticle("minecraft:totem_particle", {
              x: p.location.x,
              y: p.location.y + 1.5,
              z: p.location.z
            });
          } catch (e) {}
        }
      }
    } catch (e) {}
  }

  broadcastNearby(ring, `§6§l[GANADOR: ${winningTeam === "red" ? "§cROJO" : "§9AZUL"}§6]§r`, `§f${winnerNames}`, "block.bell.hit", 1.1);
  system.runTimeout(() => broadcastNearby(ring, null, null, "block.bell.hit", 1.1), 8);
  system.runTimeout(() => broadcastNearby(ring, null, null, "block.bell.hit", 1.25), 16);

  const modeName = match.mode === "heavy" ? "Peso Pesado (20H)" : "Boxeo Clasico (16H)";
  world.sendMessage(
    `\n§6§l===========================================§r\n` +
    `§e§l[BOXEO OFICIAL FINALIZADO]§r §7(${match.format} - ${modeName})\n` +
    `§fGanador(es): ${winLabel} §f- §e${winnerNames}\n` +
    `§fMotivo: §7${reasonText}\n` +
    `§fGolpes: §cRojo ${match.redHits} §7vs §9Azul ${match.blueHits}\n` +
    (match.withPrize ? `§aPremio oficial entregado + Titulo [Campeon de Boxeo]!\n` : `§7(Combate de practica - sin premio material)\n`) +
    `§6===========================================§r\n`
  );

  if (boxingCtx && typeof boxingCtx.sendDiscordEvent === "function") {
    boxingCtx.sendDiscordEvent(
      "anuncios",
      `Boxeo Oficial (${match.format}) - Ganador!`,
      `**${winnerNames}** (${winningTeam === "red" ? "Esquina Roja" : "Esquina Azul"}) vencio a **${loserNames}**.\nModo: **${modeName}** | Motivo: **${reasonText}**\nGolpes: Rojo **${match.redHits}** vs Azul **${match.blueHits}**`,
      winningTeam === "red" ? 15158332 : 3447003
    );
  }
}

function triggerFighterKO(fighter, attackerName = "") {
  if (!activeMatch || fighter.ko) return;
  fighter.ko = true;

  const p = world.getEntity(fighter.id);
  const ring = activeMatch.ring;

  if (p && p.isValid()) {
    try {
      p.addEffect("resistance", 80, { amplifier: 255, showParticles: false });
      p.addEffect("instant_health", 20, { amplifier: 10, showParticles: false });
      p.addEffect("blindness", 60, { amplifier: 0, showParticles: false });
      p.addEffect("nausea", 140, { amplifier: 1, showParticles: false });
      p.addEffect("slowness", 120, { amplifier: 2, showParticles: false });
      p.runCommandAsync("camera @s fade time 0.15 0.3 0.9 color 190 0 0").catch(() => {});
      p.dimension.spawnParticle("minecraft:large_explosion", {
        x: p.location.x,
        y: p.location.y + 1,
        z: p.location.z
      });
    } catch (e) {}
  }

  broadcastNearby(ring, "§c§l[ K.O.! ]§r", `§f${fighter.name} ha caido a la lona!`, "ambient.weather.thunder", 0.9);
  system.runTimeout(() => broadcastNearby(ring, null, null, "block.bell.hit", 0.85), 6);
  system.runTimeout(() => broadcastNearby(ring, null, null, "block.bell.hit", 0.85), 14);
  system.runTimeout(() => broadcastNearby(ring, null, null, "block.bell.hit", 0.95), 22);

  if (attackerName) {
    try {
      const att = world.getAllPlayers().find((x) => x.name === attackerName);
      if (att) {
        att.setDynamicProperty("boxing_kos", (att.getDynamicProperty("boxing_kos") ?? 0) + 1);
      }
    } catch (e) {}
  }

  const redAlive = activeMatch.fighters.some((f) => f.team === "red" && !f.ko);
  const blueAlive = activeMatch.fighters.some((f) => f.team === "blue" && !f.ko);

  if (!redAlive || !blueAlive) {
    const winTeam = redAlive ? "red" : "blue";
    system.runTimeout(() => {
      endMatch(winTeam, `Nocaut Tecnico (TKO) en Round ${activeMatch ? activeMatch.round : 1}`);
    }, 24);
  } else if (p && p.isValid()) {
    // 2v2: move knocked-out fighter just outside the ropes so teammate keeps fighting
    system.runTimeout(() => {
      try {
        if (p.isValid()) p.teleport(findOutsidePos(ring, p.location));
      } catch (e) {}
    }, 20);
    world.sendMessage(`§e[BOXEO 2v2] §f${fighter.name} fue noqueado! Su companero sigue en pie.`);
  }
}

function teleportTeamsToCorners(match, healAll) {
  const ring = match.ring;
  const dim = world.getDimension(ring.dim || "minecraft:overworld");
  let rIdx = 0;
  let bIdx = 0;
  for (const f of match.fighters) {
    if (f.ko) continue;
    const p = world.getEntity(f.id);
    if (!p || !p.isValid()) continue;
    const corner = f.team === "red" ? ring.redCorner : ring.blueCorner;
    const idx = f.team === "red" ? rIdx++ : bIdx++;
    const offset = idx === 0 ? 0 : 1;
    try {
      p.teleport(
        { x: corner.x + offset * 0.6, y: corner.y + 0.1, z: corner.z + offset * 0.6 },
        { dimension: dim, facingLocation: { x: ring.center.x, y: ring.center.y + 1, z: ring.center.z } }
      );
      if (healAll) {
        healFighterFull(p);
      }
    } catch (e) {}
  }
}

function spawnRandomPowerUp(match) {
  const ring = match.ring;
  const maxR = Math.max(1, (ring.radius || 5) - 1);
  const px = ring.center.x + (Math.random() * 2 - 1) * maxR;
  const pz = ring.center.z + (Math.random() * 2 - 1) * maxR;
  const types = [
    { id: "strength", label: "Fuerza I (6s)", effect: "strength", amp: 0, ticks: 120 },
    { id: "speed", label: "Velocidad II (6s)", effect: "speed", amp: 1, ticks: 120 },
    { id: "shield", label: "Resistencia I (5s)", effect: "resistance", amp: 0, ticks: 100 }
  ];
  const chosen = types[Math.floor(Math.random() * types.length)];
  match.powerUp = { x: px, y: ring.center.y, z: pz, ...chosen };
  broadcastNearby(ring, null, null, "random.orb", 1.5);
  world.sendMessage(`§e[BOXEO] §f¡Power-Up aparecio en el ring: §a${chosen.label}§f!`);
}

function startMatch(admin, redPlayers, bluePlayers, mode, withPrize) {
  const ring = getBoxingRing();
  if (!ring || !ring.center || !ring.redCorner || !ring.blueCorner) {
    admin.sendMessage("§c[BOXEO] Primero configura el ring (Centro, Esquina Roja y Esquina Azul).");
    return false;
  }
  if (activeMatch) {
    admin.sendMessage("§c[BOXEO] Ya hay un combate en curso.");
    return false;
  }

  for (const p of [...redPlayers, ...bluePlayers]) {
    try {
      const eq = p.getComponent("minecraft:equippable");
      if (!eq) continue;
      if (eq.getEquipment("Chest") || eq.getEquipment("Legs") || eq.getEquipment("Feet")) {
        const msg = `§c[BOXEO] ${p.name} debe quitarse su armadura y dejarla en el cofre del vestuario antes de iniciar.`;
        admin.sendMessage(msg);
        if (p.id !== admin.id) {
          p.sendMessage(msg);
        }
        return false;
      }
    } catch (e) {}
  }

  const fighters = [];
  for (const p of redPlayers) {
    fighters.push({ id: p.id, name: p.name, team: "red", ko: false, adrenalineUsed: false, savedHelmet: null, lastFoulTick: 0, illegalHitGraceUntilTick: 0 });
  }
  for (const p of bluePlayers) {
    fighters.push({ id: p.id, name: p.name, team: "blue", ko: false, adrenalineUsed: false, savedHelmet: null, lastFoulTick: 0, illegalHitGraceUntilTick: 0 });
  }

  activeMatch = {
    ring,
    mode, // "classic" (16H) or "heavy" (20H)
    format: redPlayers.length === 2 ? "2 vs 2" : "1 vs 1",
    withPrize: Boolean(withPrize),
    phase: "countdown", // countdown | fighting | rest
    round: 1,
    timerTicks: COUNTDOWN_SECONDS * 5, // 4-tick loop = 5 ticks/sec
    powerUpCooldown: POWERUP_INTERVAL_TICKS,
    powerUp: null,
    redHits: 0,
    blueHits: 0,
    bets: new Map(),
    fighters,
    signTicks: 0,
    _forceHud: true,
    _sidebarRound: 0
  };

  for (const f of fighters) {
    saveAndEquipFighter(f);
  }
  teleportTeamsToCorners(activeMatch, false);

  // Give health boost immediately then heal to 100%
  const hbAmp = mode === "heavy" ? 4 : 2; // 4 -> 40HP (20H) | 2 -> 32HP (16H)
  for (const f of fighters) {
    const p = world.getEntity(f.id);
    if (p && p.isValid()) {
      try { p.addEffect("health_boost", 400, { amplifier: hbAmp, showParticles: false }); } catch (e) {}
    }
  }
  system.runTimeout(() => {
    for (const f of fighters) {
      const p = world.getEntity(f.id);
      if (p && p.isValid()) healFighterFull(p);
    }
  }, 4);

  spawnRoundSign(ring, 1);
  broadcastNearby(ring, "§6§l[ ROUND 1 ]§r", "§fPreparados en sus esquinas...", "block.bell.hit", 0.9);
  world.sendMessage(`§6[BOXEO] §fInicia combate §e${activeMatch.format} §7(${mode === "heavy" ? "Peso Pesado 20H" : "Clasico 16H"})§f! §c${redPlayers.map((p) => p.name).join(" & ")} §7vs §9${bluePlayers.map((p) => p.name).join(" & ")}`);
  return true;
}

export function initBoxing(ctx) {
  boxingCtx = ctx;
  system.runTimeout(() => {
    cleanupRoundSigns();
    clearBoxingSidebar();
  }, 40);
  world.afterEvents.playerSpawn.subscribe((event) => {
    system.runTimeout(() => {
      try {
        const p = event.player;
        if (!p || !p.isValid()) return;
        const map = loadBetPayouts();
        const due = Math.floor(Number(map[p.name] || 0));
        if (due > 0) {
          delete map[p.name];
          saveBetPayouts(map);
          giveEmeraldsSafe(p, due);
          p.sendMessage(`§a[APUESTAS BOXEO] Recibiste §e${due} Esmeraldas §ade tu apuesta!`);
        }
      } catch (e) {}
    }, 60);
  });

  world.beforeEvents.playerInteractWithEntity.subscribe((event) => {
    if (event.target?.hasTag(SIGN_TAG)) {
      event.cancel = true;
    }
  });

  world.afterEvents.entitySpawn.subscribe((event) => {
    const ent = event.entity;
    if (!ent || ent.typeId !== "minecraft:item") return;
    if (!lastSignPos || system.currentTick > signProtectedUntilTick) return;
    try {
      const dx = ent.location.x - lastSignPos.x;
      const dy = ent.location.y - lastSignPos.y;
      const dz = ent.location.z - lastSignPos.z;
      if (dx * dx + dy * dy + dz * dz > 16) return;
      const stack = ent.getComponent("minecraft:item")?.itemStack;
      if (stack && SIGN_ITEM_IDS.has(stack.typeId)) {
        ent.remove();
      }
    } catch (e) {}
  });

  world.afterEvents.entityHitEntity.subscribe((event) => {
    const hit = event.hitEntity;
    if (!hit || !hit.hasTag(SIGN_TAG)) return;
    clearStandEquipment(hit);
    if (event.damagingEntity && event.damagingEntity.typeId === "minecraft:player") {
      try {
        event.damagingEntity.sendMessage("§e[BOXEO] No puedes golpear ni robar al Anunciador Oficial.");
      } catch (e) {}
    }
    if (activeMatch && (activeMatch.phase === "countdown" || activeMatch.phase === "rest")) {
      system.run(() => {
        if (activeMatch && (activeMatch.phase === "countdown" || activeMatch.phase === "rest")) {
          spawnRoundSign(activeMatch.ring, activeMatch.round);
        }
      });
    }
  });

  world.afterEvents.playerLeave.subscribe((event) => {
    if (!activeMatch) return;
    const f = getFighterById(event.playerId);
    if (f && !f.ko) {
      triggerFighterKO(f, "");
    }
  });

  world.afterEvents.entityHurt.subscribe((event) => {
    if (!activeMatch || activeMatch.phase !== "fighting") return;
    const victim = event.hurtEntity;
    if (!victim || victim.typeId !== "minecraft:player") return;
    const vf = getFighterById(victim.id);
    if (!vf || vf.ko) return;

    const damager = event.damageSource?.damagingEntity;
    let attackerName = "";
    if (damager && damager.typeId === "minecraft:player") {
      const af = getFighterById(damager.id);
      if (af && af.team !== vf.team && !af.ko) {
        const dEq = damager.getComponent("minecraft:equippable");
        const illegalHit =
          isIllegalMainhand(dEq?.getEquipment("Mainhand")) ||
          Boolean(dEq?.getEquipment("Offhand")) ||
          event.damageSource?.cause === "projectile" ||
          (typeof event.damage === "number" && event.damage >= 6);
        if (illegalHit) {
          vf.illegalHitGraceUntilTick = system.currentTick + 10;
          healFighterFull(victim);
          system.run(() => {
            try {
              if (victim.isValid()) healFighterFull(victim);
            } catch (e) {}
          });
          if (vf.team === "red") activeMatch.redHits += 3;
          else activeMatch.blueHits += 3;
          activeMatch._forceHud = true;
          try {
            damager.addEffect("weakness", 60, { amplifier: 255, showParticles: false });
            damager.playSound("mob.villager.no", { volume: 1.0, pitch: 0.9 });
          } catch (e) {}
          try {
            victim.playSound("random.levelup", { volume: 0.9, pitch: 1.3 });
            victim.dimension.spawnParticle("minecraft:heart_particle", {
              x: victim.location.x,
              y: victim.location.y + 1.8,
              z: victim.location.z
            });
          } catch (e) {}
          world.sendMessage(`§4§l[FALTA GRAVE] §f${af.name} golpeo con un arma ilegal! §a${vf.name} recupera 100% de vida §f(+3 puntos al rival)!`);
          return;
        }
        attackerName = af.name;
        if (af.team === "red") activeMatch.redHits++;
        else activeMatch.blueHits++;
        activeMatch._forceHud = true;
      }
    }

    const hp = victim.getComponent("minecraft:health");
    if (hp && hp.currentValue <= 2) {
      triggerFighterKO(vf, attackerName);
    }
  });

  world.afterEvents.entityHealthChanged.subscribe((event) => {
    if (!activeMatch || activeMatch.phase !== "fighting") return;
    const ent = event.entity;
    if (!ent || ent.typeId !== "minecraft:player") return;
    const vf = getFighterById(ent.id);
    if (!vf || vf.ko || event.newValue > 2) return;
    system.run(() => {
      if (!activeMatch || activeMatch.phase !== "fighting") return;
      const curF = getFighterById(ent.id);
      if (!curF || curF.ko) return;
      if (curF.illegalHitGraceUntilTick && system.currentTick <= curF.illegalHitGraceUntilTick) return;
      try {
        const p = world.getEntity(curF.id);
        const hp = p?.getComponent("minecraft:health");
        if (p && p.isValid() && hp && hp.currentValue <= 2) {
          triggerFighterKO(curF, "");
        }
      } catch (e) {}
    });
  });

  // Main 4-tick (0.2s) combat loop - instant return when idle!
  system.runInterval(() => {
    if (!activeMatch) return;
    try {
      const m = activeMatch;
      const ring = m.ring;
      const hbAmp = m.mode === "heavy" ? 4 : 2;

      m.timerTicks--;
      m.signTicks++;

      // Anti-intruder barrier for spectators inside the ring
      for (const p of world.getAllPlayers()) {
        if (!p || !p.isValid()) continue;
        if (p.dimension.id !== (ring.dim || "minecraft:overworld")) continue;
        const dx = p.location.x - ring.center.x;
        const dz = p.location.z - ring.center.z;
        const dy = Math.abs(p.location.y - ring.center.y);
        const inside = Math.abs(dx) <= (ring.radius || 5) && Math.abs(dz) <= (ring.radius || 5) && dy <= 4;
        if (inside && !getFighterById(p.id)) {
          try {
            p.teleport(findOutsidePos(ring, p.location));
            p.sendMessage("§e[BOXEO] Solo los peleadores pueden estar dentro del ring durante el combate.");
          } catch (e) {}
        }
      }

      // Keep health boost and mode buffs active
      for (const f of m.fighters) {
        if (f.ko) continue;
        const p = world.getEntity(f.id);
        if (!p || !p.isValid()) continue;
        try {
          p.addEffect("health_boost", 80, { amplifier: hbAmp, showParticles: false });
          if (m.mode === "heavy") {
            p.addEffect("slowness", 40, { amplifier: 0, showParticles: false });
            p.addEffect("strength", 40, { amplifier: 0, showParticles: false });
          }
        } catch (e) {}
      }

      if (m.phase === "countdown" || m.phase === "rest") {
        for (const f of m.fighters) {
          if (f.ko) continue;
          const p = world.getEntity(f.id);
          if (!p || !p.isValid()) continue;
          try {
            p.addEffect("weakness", 20, { amplifier: 255, showParticles: false });
            p.addEffect("resistance", 20, { amplifier: 255, showParticles: false });
            if (m.phase === "rest") healFighterFull(p);
          } catch (e) {}
        }

        const secsLeft = Math.max(0, Math.ceil(m.timerTicks / 5));
        if (m.timerTicks % 5 === 0 || m._forceHud) {
          const barText = m.phase === "countdown"
            ? `§6§l[ROUND ${m.round}] §fInicia en §e${secsLeft}s`
            : `§a§l[DESCANSO] §fRound ${m.round} en §e${secsLeft}s §7(Vida 100%)`;
          for (const p of world.getAllPlayers()) {
            if (!p || !p.isValid()) continue;
            const dx = p.location.x - ring.center.x;
            const dz = p.location.z - ring.center.z;
            if (getFighterById(p.id) || dx * dx + dz * dz <= 625) {
              try { p.onScreenDisplay.setActionBar(barText); } catch (e) {}
            }
          }
          updateBoxingSidebar(m, secsLeft);
          m._forceHud = false;
        }

        if (m.timerTicks <= 0) {
          cleanupRoundSigns();
          m.phase = "fighting";
          m.timerTicks = ROUND_SECONDS * 5;
          m.powerUpCooldown = POWERUP_INTERVAL_TICKS;
          m.powerUp = null;
          m._forceHud = true;
          for (const f of m.fighters) {
            if (f.ko) continue;
            const p = world.getEntity(f.id);
            if (!p || !p.isValid()) continue;
            try {
              p.removeEffect("weakness");
              p.removeEffect("resistance");
            } catch (e) {}
          }
          broadcastNearby(ring, m.round === 3 ? "§4§l[ ROUND FINAL! ]§r" : `§a§l[ PELEEN! ]§r`, `Round ${m.round} de 3`, "block.bell.hit", 1.2);
        }
        return;
      }

      // FIGHTING PHASE
      const secsLeft = Math.max(0, Math.ceil(m.timerTicks / 5));
      const dim = world.getDimension(ring.dim || "minecraft:overworld");

      // Enforce clean fists & check Round 3 Adrenaline
      for (const f of m.fighters) {
        if (f.ko) continue;
        const p = world.getEntity(f.id);
        if (!p || !p.isValid()) continue;
        try {
          const eq = p.getComponent("minecraft:equippable");
          if (eq) {
            const inv = p.getComponent("minecraft:inventory")?.container;
            const armorSlots = ["Chest", "Legs", "Feet"];
            let strippedArmor = false;
            let stuckArmor = false;
            for (const slot of armorSlots) {
              const piece = eq.getEquipment(slot);
              if (!piece) continue;
              if (inv) {
                const leftover = inv.addItem(piece.clone());
                if (!leftover) {
                  eq.setEquipment(slot, undefined);
                  strippedArmor = true;
                } else {
                  stuckArmor = true;
                }
              } else {
                stuckArmor = true;
              }
            }
            if (strippedArmor) {
              p.sendMessage("§c[BOXEO] ¡Prohibido ponerse armadura durante la pelea!");
            }

            let stuckHead = false;
            let swappedHead = false;
            const head = eq.getEquipment("Head");
            if (!isBoxingHelmet(head)) {
              if (!head) {
                eq.setEquipment("Head", makeTeamHelmet(f.team));
              } else if (inv) {
                const leftover = inv.addItem(head.clone());
                if (!leftover) {
                  eq.setEquipment("Head", makeTeamHelmet(f.team));
                  swappedHead = true;
                  p.sendMessage("§c[BOXEO] ¡No te quites tu casco de boxeo durante la pelea!");
                } else {
                  stuckHead = true;
                }
              } else {
                stuckHead = true;
              }
            }

            const main = eq.getEquipment("Mainhand");
            const off = eq.getEquipment("Offhand");
            const badMain = isIllegalMainhand(main);
            const armorFoul = strippedArmor || stuckArmor || swappedHead || stuckHead;
            const itemFoul = badMain || Boolean(off);

            if (stuckArmor || stuckHead) {
              p.addEffect("weakness", 20, { amplifier: 255, showParticles: false });
              if (m.timerTicks % 15 === 0) {
                p.sendMessage("§c[BOXEO] ¡Prohibido ponerse armadura durante la pelea! (Inventario lleno, quitatela)");
              }
            } else if (itemFoul) {
              p.addEffect("weakness", 20, { amplifier: 255, showParticles: false });
              if (m.timerTicks % 15 === 0) {
                p.sendMessage("§c[BOXEO] ¡Solo valen punos limpios o Manzana Dorada!");
              }
            }

            if ((armorFoul || itemFoul) && system.currentTick - (f.lastFoulTick || 0) >= 50) {
              f.lastFoulTick = system.currentTick;
              const oppTeam = f.team === "red" ? "blue" : "red";
              healTeamPercent(m, oppTeam, 0.25);
              if (oppTeam === "red") m.redHits++;
              else m.blueHits++;
              m._forceHud = true;
              p.playSound("mob.villager.no", { volume: 0.9, pitch: 1.0 });
              world.sendMessage(
                `§c[PENALIZACION] §f${f.name} ${armorFoul ? "intento usar armadura ilegal!" : "uso un objeto prohibido en mano!"} El rival recibe §a+25% vida §fy §e+1 punto§f.`
              );
            }
          }
          // Round 3 ONLY: Adrenaline "Ultimo Aliento" at <= 4 hearts (8 HP)
          if (m.round === 3 && !f.adrenalineUsed) {
            const hp = p.getComponent("minecraft:health");
            if (hp && hp.currentValue <= 8) {
              f.adrenalineUsed = true;
              p.addEffect("speed", 120, { amplifier: 0, showParticles: true });
              p.addEffect("strength", 120, { amplifier: 0, showParticles: true });
              p.runCommandAsync("camera @s fade time 0.15 0.15 0.6 color 180 40 0").catch(() => {});
              p.playSound("entity.ender_dragon.growl", { volume: 0.6, pitch: 1.4 });
              world.sendMessage(`§6[ULTIMO ALIENTO] §e${f.name} §factivo Adrenalina en el Round Final! (+Vel I / +Fuerza I 6s)`);
            }
          }
        } catch (e) {}
      }

      // Random In-Ring Power-Ups
      if (!m.powerUp) {
        m.powerUpCooldown--;
        if (m.powerUpCooldown <= 0) {
          m.powerUpCooldown = POWERUP_INTERVAL_TICKS;
          spawnRandomPowerUp(m);
        }
      } else {
        const pu = m.powerUp;
        try {
          for (let h = 0; h < 3; h++) {
            dim.spawnParticle("minecraft:totem_particle", { x: pu.x, y: pu.y + 0.5 + h * 0.7, z: pu.z });
          }
          dim.spawnParticle("minecraft:lava_particle", { x: pu.x, y: pu.y + 0.4, z: pu.z });
        } catch (e) {}
        for (const f of m.fighters) {
          if (f.ko) continue;
          const p = world.getEntity(f.id);
          if (!p || !p.isValid()) continue;
          const dx = p.location.x - pu.x;
          const dz = p.location.z - pu.z;
          if (dx * dx + dz * dz <= 2.6) {
            try {
              p.addEffect(pu.effect, pu.ticks, { amplifier: pu.amp, showParticles: true });
              p.playSound("random.levelup", { volume: 0.9, pitch: 1.5 });
            } catch (e) {}
            world.sendMessage(`§e[BOXEO] §a${f.name} §ftomo el Power-Up: §e${pu.label}§f!`);
            m.powerUp = null;
            break;
          }
        }
      }

      // Live Actionbar & Sidebar throttled to 1 Hz (or immediately on _forceHud)
      if (m.timerTicks % 5 === 0 || m._forceHud) {
        const redTxt = m.fighters.filter((f) => f.team === "red").map((f) => `${f.name.slice(0, 8)}:${getFighterHpText(f)}`).join(" ");
        const blueTxt = m.fighters.filter((f) => f.team === "blue").map((f) => `${f.name.slice(0, 8)}:${getFighterHpText(f)}`).join(" ");
        const tCol = secsLeft <= 10 ? "§c§l" : "§e§l";
        const hud = `${tCol}[R${m.round}/3 - ${secsLeft}s] §c[R] ${redTxt} §7vs §9[A] ${blueTxt}`;
        const playTick = secsLeft <= 10 && secsLeft >= 1 && m.timerTicks % 5 === 0;
        for (const p of world.getAllPlayers()) {
          if (!p || !p.isValid()) continue;
          const dx = p.location.x - ring.center.x;
          const dz = p.location.z - ring.center.z;
          if (getFighterById(p.id) || dx * dx + dz * dz <= 625) {
            try { p.onScreenDisplay.setActionBar(hud); } catch (e) {}
            if (playTick) {
              try { p.playSound("random.click", { volume: 0.7, pitch: 1.3 }); } catch (e) {}
            }
          }
        }
        updateBoxingSidebar(m, secsLeft);
        m._forceHud = false;
      }

      // End of round timer
      if (m.timerTicks <= 0) {
        if (m.round < 3) {
          m.round++;
          m.phase = "rest";
          m.timerTicks = REST_SECONDS * 5;
          m.powerUp = null;
          m._forceHud = true;
          teleportTeamsToCorners(m, true);
          for (const f of m.fighters) {
            if (f.ko) continue;
            const p = world.getEntity(f.id);
            if (p && p.isValid()) {
              try {
                const inv = p.getComponent("minecraft:inventory")?.container;
                if (inv) inv.addItem(new ItemStack("minecraft:golden_apple", 1));
              } catch (e) {}
            }
          }
          spawnRoundSign(ring, m.round);
          broadcastNearby(ring, "§e§l[ DESCANSO ]§r", `Recuperacion 100% - Siguiente: Round ${m.round}`, "block.bell.hit", 0.9);
        } else {
          // Judges' decision after Round 3
          let winTeam = "red";
          if (m.blueHits > m.redHits) winTeam = "blue";
          else if (m.blueHits === m.redHits) {
            winTeam = getTeamRemainingHp("blue") > getTeamRemainingHp("red") ? "blue" : "red";
          }
          endMatch(winTeam, `Decision de los Jueces (${m.redHits} vs ${m.blueHits} golpes)`);
        }
      }
    } catch (e) {}
  }, 4);
}

// ============================================================
// ADMIN BOXING MENU (Launched from Panel de Administracion)
// ============================================================

export function openAdminBoxingMenu(admin, callbacks, goBack) {
  try {
    if (!admin || !admin.isValid()) return;
    const ring = getBoxingRing();
    const ringReady = Boolean(ring && ring.center && ring.redCorner && ring.blueCorner);

    const form = new ActionFormData();
    form.title("§6[ARENA DE BOXEO OFICIAL]§r");
    form.body(
      `§fEstado del Ring: ${ringReady ? `§aLISTO (Radio ${ring.radius || 5})` : "§cSin configurar"}\n` +
      `§fCombate activo: ${activeMatch ? `§e${activeMatch.format} - Round ${activeMatch.round}/3` : "§7Ninguno"}\n` +
      `§7Rounds: 3 x 60s | Descanso: 15s (100% cura) | TKO <= 1H\n` +
      `§7Premio: Elytra + Irromp III + Reparacion + Yunque + 200L XP + 2st Diam + 5st Esm + 5st Cohetes`
    );

    form.button("§c[Iniciar Combate 1 vs 1]", "textures/items/leather_helmet");
    form.button("§9[Iniciar Combate 2 vs 2 (Equipos)]", "textures/items/diamond_sword");
    form.button("§e[Configurar Ring]", "textures/items/map_filled");
    if (activeMatch) {
      form.button("§4[Detener Combate Actual]", "textures/blocks/barrier");
    }
    form.button("§7[Volver]", "textures/items/arrow");

    showFormSafely(admin, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const backHere = () => openAdminBoxingMenu(admin, callbacks, goBack);
      if (res.selection === 0) openStartMatchModal(admin, false, backHere);
      else if (res.selection === 1) openStartMatchModal(admin, true, backHere);
      else if (res.selection === 2) openConfigRingMenu(admin, backHere);
      else if (activeMatch && res.selection === 3) {
        const match = activeMatch;
        activeMatch = null;
        settleMatchBets(match, null);
        cleanupRoundSigns();
        clearBoxingSidebar();
        for (const f of match.fighters) {
          restoreFighterEquipment(f);
          try {
            const p = world.getEntity(f.id);
            if (p && p.isValid()) p.onScreenDisplay.setActionBar("");
          } catch (e) {}
        }
        world.sendMessage("§e[BOXEO] Combate cancelado por administracion.");
        backHere();
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}

function openStartMatchModal(admin, isTeam2v2, goBack) {
  const players = world.getAllPlayers().filter((p) => p && p.isValid());
  const minPlayers = isTeam2v2 ? 4 : 2;
  if (players.length < minPlayers) {
    admin.sendMessage(`§c[BOXEO] Necesitas al menos ${minPlayers} jugadores conectados para ${isTeam2v2 ? "2 vs 2" : "1 vs 1"}.`);
    goBack();
    return;
  }
  const names = players.map((p) => p.name);
  const form = new ModalFormData();
  form.title(isTeam2v2 ? "§6[INICIAR BOXEO 2 vs 2]§r" : "§6[INICIAR BOXEO 1 vs 1]§r");
  form.dropdown("Esquina Roja - Peleador 1", names, 0);
  if (isTeam2v2) form.dropdown("Esquina Roja - Peleador 2", names, 1);
  form.dropdown("Esquina Azul - Peleador 1", names, isTeam2v2 ? 2 : 1);
  if (isTeam2v2) form.dropdown("Esquina Azul - Peleador 2", names, 3);
  form.dropdown("Modo", ["Boxeo Clasico (16 corazones)", "Peso Pesado (20 corazones + Fuerza I)"], 0);
  form.toggle("Entregar Premio Oficial al Ganador", true);

  showFormSafely(admin, form).then((res) => {
    if (!res || res.canceled || !res.formValues) {
      goBack();
      return;
    }
    let idx = 0;
    const r1 = players[Number(res.formValues[idx++])];
    const r2 = isTeam2v2 ? players[Number(res.formValues[idx++])] : null;
    const b1 = players[Number(res.formValues[idx++])];
    const b2 = isTeam2v2 ? players[Number(res.formValues[idx++])] : null;
    const modeIdx = Number(res.formValues[idx++]) || 0;
    const withPrize = Boolean(res.formValues[idx++]);

    const picked = [r1, r2, b1, b2].filter(Boolean);
    const uniqueIds = new Set(picked.map((p) => p.id));
    if (uniqueIds.size !== picked.length) {
      admin.sendMessage("§c[BOXEO] No puedes repetir al mismo jugador en dos puestos.");
      goBack();
      return;
    }

    const mode = modeIdx === 1 ? "heavy" : "classic";
    startMatch(admin, [r1, r2].filter(Boolean), [b1, b2].filter(Boolean), mode, withPrize);
  });
}

function openConfigRingMenu(admin, goBack) {
  const cur = getRingPartial();
  const fmt = (c) => c ? `X:${Math.floor(c.x)} Y:${Math.floor(c.y)} Z:${Math.floor(c.z)}` : "Sin marcar";
  const form = new ActionFormData();
  form.title("§6[CONFIGURAR RING]§r");
  form.body(
    `§fCentro: §e${fmt(cur.center)}\n` +
    `§fEsquina Roja: §c${fmt(cur.redCorner)}\n` +
    `§fEsquina Azul: §9${fmt(cur.blueCorner)}\n` +
    `§fRadio actual: §a${cur.radius || 5} bloques`
  );
  form.button("§e[Marcar Centro Aqui]", "textures/items/compass_item");
  form.button("§c[Marcar Esquina Roja Aqui]", "textures/items/redstone_dust");
  form.button("§9[Marcar Esquina Azul Aqui]", "textures/items/dye_powder_blue");
  form.button("§b[Radio: 4 (9x9) / 5 (11x11) / 6 (13x13)]", "textures/items/map_empty");
  form.button("§7[Volver]", "textures/items/arrow");

  showFormSafely(admin, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    const loc = {
      x: Math.floor(admin.location.x) + 0.5,
      y: Math.floor(admin.location.y),
      z: Math.floor(admin.location.z) + 0.5
    };
    if (res.selection === 0) {
      cur.center = loc;
      cur.dim = admin.dimension.id;
      saveBoxingRing(cur);
      admin.sendMessage("§a[BOXEO] Centro del ring guardado.");
    } else if (res.selection === 1) {
      cur.redCorner = loc;
      cur.dim = admin.dimension.id;
      saveBoxingRing(cur);
      admin.sendMessage("§a[BOXEO] Esquina Roja guardada.");
    } else if (res.selection === 2) {
      cur.blueCorner = loc;
      cur.dim = admin.dimension.id;
      saveBoxingRing(cur);
      admin.sendMessage("§a[BOXEO] Esquina Azul guardada.");
    } else if (res.selection === 3) {
      cur.radius = cur.radius === 4 ? 5 : cur.radius === 5 ? 6 : 4;
      saveBoxingRing(cur);
      admin.sendMessage(`§a[BOXEO] Radio ajustado a ${cur.radius} bloques.`);
    } else {
      goBack();
      return;
    }
    openConfigRingMenu(admin, goBack);
  });
}
