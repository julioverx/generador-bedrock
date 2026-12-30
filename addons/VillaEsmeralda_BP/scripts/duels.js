import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - DUELOS PACTADOS PvP & DETECTOR ANTI-RDM
// Players formally challenge and accept duels from the Clock.
// - Instant Accept/Reject popup (60s to accept).
// - Accepted duel lasts 15 min with live MM:SS ActionBar timer.
// - Friendly mode ends by Technical KO at <= 2 hearts (4 HP),
//   so players NEVER lose loot or XP (no global keepInventory).
// - XP restore fallback protects against massive one-shot hits.
// - Expiry warns both players: hits may now be penalized.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const INVITE_TTL_MS = 60 * 1000;      // 60s to accept a challenge
const DUEL_TTL_MS = 15 * 60 * 1000;   // 15 min duel validity
const FRIENDLY_KO_HP = 4;             // 2 hearts (4 HP)
const DUEL_SIDEBAR_OBJ_ID = "villa_duel_hud";

let duelsCtx = null;
const pendingInvites = new Map();     // targetId -> { challengerId, challengerName, targetName, mode, expiresAt }
let activeDuels = [];                 // [{ p1Id, p1Name, p1StartLevel, p2Id, p2Name, p2StartLevel, mode, startedAt, expiresAt, warned1Min }]
const lastDuelHit = new Map();        // victimId -> { byId, at }
const pendingXpRestore = new Map();   // playerId -> savedLevel
let lastDuelSidebarMode = "";

function clearDuelSidebar() {
  lastDuelSidebarMode = "";
  try {
    const existing = world.scoreboard.getObjective(DUEL_SIDEBAR_OBJ_ID);
    if (existing) world.scoreboard.removeObjective(DUEL_SIDEBAR_OBJ_ID);
  } catch (e) {}
}

function updateDuelSidebar(duel, msLeft) {
  if (!duel) return;
  try {
    const modeKey = duel.mode === "friendly" ? "friendly" : "loot";
    let obj = world.scoreboard.getObjective(DUEL_SIDEBAR_OBJ_ID);
    if (!obj || lastDuelSidebarMode !== modeKey) {
      if (obj) {
        try { world.scoreboard.removeObjective(DUEL_SIDEBAR_OBJ_ID); } catch (e) {}
      }
      const title = modeKey === "friendly" ? "§b§l[DUELO AMISTOSO]" : "§c§l[DUELO PvP]";
      obj = world.scoreboard.addObjective(DUEL_SIDEBAR_OBJ_ID, title);
      world.getDimension("minecraft:overworld")
        .runCommandAsync(`scoreboard objectives setdisplay sidebar ${DUEL_SIDEBAR_OBJ_ID}`)
        .catch(() => {});
      lastDuelSidebarMode = modeKey;
    }
    const totalSec = Math.max(0, Math.ceil(msLeft / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    obj.setScore("§eMinutos", mins);
    obj.setScore("§eSegundos", secs);
    for (const f of [{ id: duel.p1Id, name: duel.p1Name }, { id: duel.p2Id, name: duel.p2Name }]) {
      let hearts = 0;
      try {
        const p = world.getEntity(f.id);
        const hp = p?.getComponent("minecraft:health");
        if (hp) hearts = Math.max(0, Math.ceil(hp.currentValue / 2));
      } catch (e) {}
      obj.setScore(`§f${f.name.slice(0, 11)} (H)`, hearts);
    }
  } catch (e) {}
}

function formatMmSs(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

function formatTimeLeft(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}m ${s < 10 ? "0" : ""}${s}s`;
}

function pruneExpired() {
  const now = Date.now();
  for (const [targetId, inv] of [...pendingInvites.entries()]) {
    if (!inv || now >= inv.expiresAt) {
      pendingInvites.delete(targetId);
      if (inv) {
        const mLabel = inv.mode === "friendly" ? "Amistoso" : "Con Loot";
        try {
          const ch = world.getEntity(inv.challengerId);
          if (ch && ch.isValid()) {
            ch.sendMessage(`§7[DUELO] Tu reto a §e${inv.targetName || "el rival"} §7expiro sin respuesta (60s).`);
          }
        } catch (e) {}
        try {
          const tg = world.getEntity(targetId);
          if (tg && tg.isValid()) {
            tg.sendMessage(`§7[DUELO] El reto de §e${inv.challengerName} §7expiro sin respuesta (60s).`);
          }
        } catch (e) {}
        if (duelsCtx && typeof duelsCtx.sendDiscordEvent === "function") {
          duelsCtx.sendDiscordEvent(
            "staff",
            "Reto de Duelo Expirado (Sin Respuesta)",
            `**Retador:** ${inv.challengerName}\n**Rival:** ${inv.targetName || "Jugador"}\n**Modo:** ${mLabel}\n**Resultado:** No respondio en 60s.`,
            9807270
          );
        }
      }
    }
  }

  const keep = [];
  for (const d of activeDuels) {
    if (now >= d.expiresAt) {
      const participants = [
        { id: d.p1Id, opp: d.p2Name },
        { id: d.p2Id, opp: d.p1Name }
      ];
      for (const entry of participants) {
        try {
          const p = world.getEntity(entry.id);
          if (p && p.isValid()) {
            p.sendMessage(
              `§c[DUELO FINALIZADO] §fTerminaron los 15 minutos con §e${entry.opp}§f. §cLos golpes de ahora en adelante pueden ser penados (Anti-RDM activo).`
            );
            try { p.playSound("block.bell.hit", { volume: 1.0, pitch: 0.75 }); } catch (e) {}
            try {
              p.onScreenDisplay.setTitle("§c§l[DUELO FINALIZADO]§r", {
                subtitle: "§eLos golpes ahora pueden ser penados",
                fadeInDuration: 6,
                stayDuration: 70,
                fadeOutDuration: 15
              });
            } catch (e) {}
          }
        } catch (e) {}
      }
      if (duelsCtx && typeof duelsCtx.sendDiscordEvent === "function") {
        duelsCtx.sendDiscordEvent(
          "staff",
          "Duelo Pactado Expirado (15 min)",
          `**Participantes:** ${d.p1Name} vs ${d.p2Name}\n**Aviso:** Los golpes a partir de ahora pueden ser penados (Anti-RDM activo).`,
          9807270
        );
      }
    } else {
      keep.push(d);
    }
  }
  activeDuels = keep;
}

export function isPlayerInActiveDuel(playerId) {
  return activeDuels.some((d) => d.p1Id === playerId || d.p2Id === playerId);
}

function finishFriendlyDuelByKo(duel, winnerId, loserPlayer) {
  activeDuels = activeDuels.filter((d) => d !== duel);
  lastDuelHit.delete(loserPlayer.id);
  lastDuelHit.delete(winnerId);

  const winnerName = duel.p1Id === winnerId ? duel.p1Name : duel.p2Name;
  const winnerPlayer = (() => {
    try { return world.getEntity(winnerId); } catch (e) { return null; }
  })();

  // Heal and protect loser immediately so no trailing hit kills them
  try {
    const hc = loserPlayer.getComponent("minecraft:health");
    if (hc) hc.resetToMaxValue();
  } catch (e) {}
  try { loserPlayer.extinguishFire(true); } catch (e) {}
  try { loserPlayer.removeEffect("poison"); } catch (e) {}
  try { loserPlayer.removeEffect("wither"); } catch (e) {}
  try { loserPlayer.addEffect("resistance", 60, { amplifier: 4, showParticles: false }); } catch (e) {}
  try { loserPlayer.addEffect("regeneration", 60, { amplifier: 2, showParticles: false }); } catch (e) {}

  try {
    loserPlayer.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 0.9 });
    loserPlayer.dimension.spawnParticle("minecraft:totem_particle", loserPlayer.location);
    loserPlayer.onScreenDisplay.setTitle("§c§l[DERROTADO - KO!]§r", {
      subtitle: `§fGanador: §e${winnerName} §7(Loot y XP intactos)`,
      fadeInDuration: 5,
      stayDuration: 70,
      fadeOutDuration: 15
    });
  } catch (e) {}

  if (winnerPlayer && winnerPlayer.isValid()) {
    try {
      winnerPlayer.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.15 });
      winnerPlayer.onScreenDisplay.setTitle("§a§l[VICTORIA AMISTOSA!]§r", {
        subtitle: `§fKO tecnico sobre §e${loserPlayer.name}`,
        fadeInDuration: 5,
        stayDuration: 70,
        fadeOutDuration: 15
      });
    } catch (e) {}
  }

  world.sendMessage(
    `§a[DUELO AMISTOSO] §e${winnerName} §fvencio por §bKO Tecnico §fa §e${loserPlayer.name} §7(Sin perdida de loot ni XP)! ` +
    `§cLos golpes de ahora en adelante pueden ser penados.`
  );

  if (duelsCtx && typeof duelsCtx.sendDiscordEvent === "function") {
    duelsCtx.sendDiscordEvent(
      "staff",
      "Duelo Amistoso Finalizado (KO Tecnico)",
      `**Ganador:** ${winnerName}\n**Derrotado:** ${loserPlayer.name}\n**Resultado:** KO a <= 2 corazones (sin perdida de loot ni XP).`,
      3066993
    );
  }
}

export function initDuels(ctx) {
  duelsCtx = ctx;
  system.runTimeout(() => {
    if (activeDuels.length === 0) clearDuelSidebar();
  }, 50);

  world.afterEvents.playerLeave.subscribe((event) => {
    lastDuelHit.delete(event.playerId);
    pendingXpRestore.delete(event.playerId);
  });

  world.afterEvents.entityHurt.subscribe((event) => {
    try {
      if (activeDuels.length === 0) return;
      const { hurtEntity, damageSource } = event;
      if (!hurtEntity || hurtEntity.typeId !== "minecraft:player") return;

      let attacker = damageSource?.damagingEntity;
      if ((!attacker || attacker.typeId !== "minecraft:player") && damageSource?.damagingProjectile) {
        try {
          const owner = damageSource.damagingProjectile.getComponent("minecraft:projectile")?.owner;
          if (owner && owner.typeId === "minecraft:player") attacker = owner;
        } catch (e) {}
      }
      if (!attacker || attacker.typeId !== "minecraft:player" || attacker.id === hurtEntity.id) return;

      if (getActiveDuelBetween(hurtEntity.id, attacker.id)) {
        lastDuelHit.set(hurtEntity.id, { byId: attacker.id, at: Date.now() });
      }
    } catch (e) {}
  });

  if (world.afterEvents.entityHealthChanged) {
    world.afterEvents.entityHealthChanged.subscribe((event) => {
      try {
        if (activeDuels.length === 0) return;
        const { entity, newValue } = event;
        if (!entity || entity.typeId !== "minecraft:player") return;
        if (newValue <= 0 || newValue > FRIENDLY_KO_HP) return;

        const hit = lastDuelHit.get(entity.id);
        if (!hit || Date.now() - hit.at > 6000) return;

        const duel = getActiveDuelBetween(entity.id, hit.byId);
        if (!duel || duel.mode !== "friendly") return;

        finishFriendlyDuelByKo(duel, hit.byId, entity);
      } catch (e) {}
    });
  }

  world.afterEvents.playerSpawn.subscribe((event) => {
    try {
      if (event.initialSpawn) return;
      const player = event.player;
      if (!player || !player.isValid()) return;
      if (!pendingXpRestore.has(player.id)) return;

      const savedLevel = pendingXpRestore.get(player.id);
      pendingXpRestore.delete(player.id);
      system.runTimeout(() => {
        try {
          if (!player || !player.isValid()) return;
          const delta = Math.max(0, Math.floor(savedLevel - (player.level || 0)));
          if (delta > 0) {
            if (typeof player.addLevels === "function") {
              player.addLevels(delta);
            } else {
              player.runCommandAsync(`xp ${delta}L @s`).catch(() => {});
            }
          }
          player.sendMessage(
            `§a[DUELO AMISTOSO] §fTus niveles de XP (§e${savedLevel}L§f) fueron restaurados automaticamente.`
          );
        } catch (e) {}
      }, 10);
    } catch (e) {}
  });

  // 1-second loop: live 15-min countdown on ActionBar + Scoreboard Sidebar + 1-min warning + expiry
  system.runInterval(() => {
    try {
      if (pendingInvites.size === 0 && activeDuels.length === 0) return;
      pruneExpired();
      const now = Date.now();
      const boxingOn = Boolean(duelsCtx && typeof duelsCtx.isBoxingActive === "function" && duelsCtx.isBoxingActive());
      const bossOn = Boolean(duelsCtx && typeof duelsCtx.isBossActive === "function" && duelsCtx.isBossActive());

      if (activeDuels.length === 0) {
        clearDuelSidebar();
        return;
      }

      if (!boxingOn) {
        const first = activeDuels[0];
        updateDuelSidebar(first, first.expiresAt - now);
      }

      for (const d of activeDuels) {
        const msLeft = d.expiresAt - now;
        const mmss = formatMmSs(msLeft);

        const p1 = (() => { try { return world.getEntity(d.p1Id); } catch (e) { return null; } })();
        const p2 = (() => { try { return world.getEntity(d.p2Id); } catch (e) { return null; } })();

        if (msLeft <= 60000 && !d.warned1Min) {
          d.warned1Min = true;
          for (const p of [p1, p2]) {
            if (p && p.isValid()) {
              p.sendMessage("§e[DUELO] Queda 1 minuto de duelo pactado!");
              try { p.playSound("block.bell.hit", { volume: 0.9, pitch: 1.2 }); } catch (e) {}
            }
          }
        }

        if (!boxingOn && !bossOn) {
          const isFriendly = d.mode === "friendly";
          if (p1 && p1.isValid()) {
            const txt = isFriendly
              ? `§b[DUELO AMISTOSO vs ${d.p2Name}] §e${mmss} §7(KO a 2 corazones)`
              : `§c[DUELO CON LOOT vs ${d.p2Name}] §e${mmss}`;
            try { p1.onScreenDisplay.setActionBar(txt); } catch (e) {}
          }
          if (p2 && p2.isValid()) {
            const txt = isFriendly
              ? `§b[DUELO AMISTOSO vs ${d.p1Name}] §e${mmss} §7(KO a 2 corazones)`
              : `§c[DUELO CON LOOT vs ${d.p1Name}] §e${mmss}`;
            try { p2.onScreenDisplay.setActionBar(txt); } catch (e) {}
          }
        }
      }
    } catch (e) {}
  }, 20);
}

export function hasPendingInvite(playerId) {
  pruneExpired();
  const inv = pendingInvites.get(playerId);
  return inv && Date.now() < inv.expiresAt ? inv : null;
}

export function getActiveDuelBetween(idA, idB) {
  return (
    activeDuels.find(
      (d) =>
        (d.p1Id === idA && d.p2Id === idB) ||
        (d.p1Id === idB && d.p2Id === idA)
    ) || null
  );
}

function getMyActiveDuels(playerId) {
  pruneExpired();
  return activeDuels.filter((d) => d.p1Id === playerId || d.p2Id === playerId);
}

function acceptPendingDuel(player, ctx) {
  const inv = hasPendingInvite(player.id);
  if (!inv) {
    player.sendMessage("§e[DUELO] El reto ya expiro.");
    return false;
  }
  pendingInvites.delete(player.id);

  const ch = (() => { try { return world.getEntity(inv.challengerId); } catch (e) { return null; } })();
  const nowTs = Date.now();
  activeDuels.push({
    p1Id: inv.challengerId,
    p1Name: inv.challengerName,
    p1StartLevel: ch && ch.isValid() ? (ch.level || 0) : 0,
    p2Id: player.id,
    p2Name: player.name,
    p2StartLevel: player.level || 0,
    mode: inv.mode,
    startedAt: nowTs,
    expiresAt: nowTs + DUEL_TTL_MS,
    warned1Min: false
  });

  const mLabel = inv.mode === "friendly" ? "Amistoso (KO a 2 corazones, sin perder loot ni XP)" : "Con Loot";
  world.sendMessage(`§6[DUELO PACTADO] §e${inv.challengerName} §fvs §e${player.name} §7(${mLabel} - valido 15 min)!`);
  try { player.playSound("block.bell.hit", { volume: 1.0, pitch: 1.1 }); } catch (e) {}
  if (ch && ch.isValid()) {
    try { ch.playSound("block.bell.hit", { volume: 1.0, pitch: 1.1 }); } catch (e) {}
    ch.sendMessage(`§a[DUELO] §e${player.name} §fACEPTO tu reto! El duelo pactado esta activo por §e15 minutos§f.`);
  }
  const useCtx = ctx || duelsCtx;
  if (useCtx && typeof useCtx.sendDiscordEvent === "function") {
    useCtx.sendDiscordEvent(
      "staff",
      "Duelo Pactado Iniciado (Aceptado)",
      `**Retador:** ${inv.challengerName}\n**Rival:** ${player.name}\n**Modo:** ${mLabel}\n**Vigencia:** 15 minutos`,
      15844367
    );
  }
  return true;
}

function rejectPendingDuel(player, ctx) {
  const inv = hasPendingInvite(player.id);
  pendingInvites.delete(player.id);
  player.sendMessage("§e[DUELO] Rechazaste el reto.");
  if (!inv) return false;

  const mLabel = inv.mode === "friendly" ? "Amistoso" : "Con Loot";
  try {
    const ch = world.getEntity(inv.challengerId);
    if (ch && ch.isValid()) {
      ch.sendMessage(`§e[DUELO] ${player.name} rechazo tu reto de duelo.`);
    }
  } catch (e) {}
  const useCtx = ctx || duelsCtx;
  if (useCtx && typeof useCtx.sendDiscordEvent === "function") {
    useCtx.sendDiscordEvent(
      "staff",
      "Reto de Duelo Rechazado",
      `**Retador:** ${inv.challengerName}\n**Rival:** ${player.name}\n**Modo:** ${mLabel}\n**Estado:** Rechazado.`,
      15105570
    );
  }
  return true;
}

function openIncomingDuelPopup(target, inv, ctx) {
  try {
    if (!target || !target.isValid() || !inv) return;
    const mLabel = inv.mode === "friendly"
      ? "Amistoso (KO a 2 corazones - SIN perder loot ni XP)"
      : "Con Loot (A muerte - Supervivencia)";
    const form = new ActionFormData();
    form.title("§c[RETO DE DUELO PvP!]§r");
    form.body(
      `§e${inv.challengerName} §fte esta retando a un duelo oficial!\n\n` +
      `§fModalidad: §b${mLabel}\n` +
      `§fTiempo para aceptar: §e60 segundos\n` +
      `§fDuracion del duelo al aceptar: §a15 minutos\n\n` +
      `§7Al terminar los 15 minutos, los golpes pueden ser penados.`
    );
    form.button("§a[ACEPTAR DUELO (15 min)]", "textures/items/emerald");
    form.button("§c[RECHAZAR RETO]", "textures/blocks/barrier");

    showFormSafely(target, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) {
        if (hasPendingInvite(target.id)) {
          target.sendMessage(
            `§e[RETO DE DUELO] Cerraste la ventana. Tienes hasta 60s para aceptar en tu Reloj > §c[RETO DE DUELO!]§e.`
          );
        }
        return;
      }
      if (res.selection === 0) {
        acceptPendingDuel(target, ctx);
      } else {
        rejectPendingDuel(target, ctx);
      }
    });
  } catch (e) {}
}

export function handlePvpKillCheck(attacker, victim) {
  try {
    if (!attacker || !victim || !attacker.isValid() || !victim.isValid()) return;
    if (attacker.id === victim.id) return;
    if (duelsCtx && typeof duelsCtx.isBoxingActive === "function" && duelsCtx.isBoxingActive()) {
      return;
    }

    const duel = getActiveDuelBetween(attacker.id, victim.id);
    if (duel) {
      activeDuels = activeDuels.filter((d) => d !== duel);
      if (duel.mode === "friendly") {
        const savedLevel = duel.p1Id === victim.id ? duel.p1StartLevel : duel.p2StartLevel;
        pendingXpRestore.set(victim.id, savedLevel);
      }
      const modeLabel = duel.mode === "friendly" ? "Amistoso - devolver loot (XP restaurada)" : "Con Loot";
      world.sendMessage(
        `§a[DUELO PACTADO] §e${attacker.name} §fvencio a §e${victim.name} §7(${modeLabel}). ` +
        `§cLos golpes de ahora en adelante pueden ser penados.`
      );
      if (duelsCtx && typeof duelsCtx.sendDiscordEvent === "function") {
        duelsCtx.sendDiscordEvent(
          "staff",
          "Duelo Pactado Finalizado (Legal)",
          `**Ganador:** ${attacker.name}\n**Perdedor:** ${victim.name}\n**Modo:** ${modeLabel}`,
          3066993
        );
      }
      return;
    }

    // No active duel pact -> Automatic Anti-RDM alert!
    const x = Math.floor(victim.location.x);
    const y = Math.floor(victim.location.y);
    const z = Math.floor(victim.location.z);
    const dimId = victim.dimension?.id || "minecraft:overworld";

    try {
      victim.sendMessage(
        `§c[ANTI-RDM] §fMoriste ante §e${attacker.name} §fsin Duelo Pactado en el Reloj. El incidente ya quedo registrado en #staff-log.`
      );
    } catch (e) {}

    if (duelsCtx && typeof duelsCtx.sendDiscordEvent === "function") {
      duelsCtx.sendDiscordEvent(
        "staff",
        "POSIBLE RDM - Muerte PvP sin Duelo Pactado",
        `**Asesino:** ${attacker.name}\n**Victima:** ${victim.name}\n**Lugar:** ${dimId} (X:${x}, Y:${y}, Z:${z})\n**Estado:** NO existia ningun Duelo Pactado activo en el Reloj.`,
        15158332
      );
    }
  } catch (e) {}
}

export function openDuelMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    pruneExpired();

    const incoming = hasPendingInvite(player.id);
    const myDuels = getMyActiveDuels(player.id);
    const now = Date.now();

    let body = "§fRegla oficial (Art. 1.5): todo duelo PvP debe pactarse aqui.\n";
    body += "§7Tiempo para aceptar: §e60s §7| Duracion del duelo: §a15 min§7.\n";
    body += "§7Amistoso: §bKO a 2 corazones (sin perder loot ni XP)§7.\n";
    body += "§7Sin pacto activo, toda baja PvP se reporta sola a #staff-log.\n\n";

    if (incoming) {
      const mLabel = incoming.mode === "friendly" ? "Amistoso (KO 2 corazones)" : "Con Loot";
      body += `§e[RETO PENDIENTE]\n§f${incoming.challengerName} te reta a duelo (${mLabel})\n§7Expira en: ${formatTimeLeft(incoming.expiresAt - now)}\n\n`;
    }

    if (myDuels.length > 0) {
      body += "§a[DUELO(S) ACTIVO(S)]\n";
      for (const d of myDuels) {
        const opp = d.p1Id === player.id ? d.p2Name : d.p1Name;
        const mLabel = d.mode === "friendly" ? "Amistoso" : "Con Loot";
        body += `  §fvs §e${opp} §7(${mLabel} - ${formatTimeLeft(d.expiresAt - now)})\n`;
      }
      body += "\n";
    }

    const form = new ActionFormData();
    form.title("§c[DUELOS PACTADOS PvP]§r");
    form.body(body);

    const actions = [];
    if (incoming) {
      form.button("§a[ACEPTAR DUELO (15 min)]", "textures/items/emerald");
      actions.push("accept");
      form.button("§c[Rechazar Reto]", "textures/blocks/barrier");
      actions.push("reject");
    }
    form.button("§c[Retar a un Jugador]", "textures/items/iron_sword");
    actions.push("challenge");
    if (myDuels.length > 0) {
      form.button("§7[Finalizar Duelo Actual]", "textures/items/paper");
      actions.push("end");
    }
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
    actions.push("back");

    const back = () => openDuelMenu(player, ctx, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];

      if (act === "accept") {
        acceptPendingDuel(player, ctx);
        back();
      } else if (act === "reject") {
        rejectPendingDuel(player, ctx);
        back();
      } else if (act === "challenge") {
        openChallengeModal(player, ctx, back);
      } else if (act === "end") {
        const mine = getMyActiveDuels(player.id);
        activeDuels = activeDuels.filter((d) => d.p1Id !== player.id && d.p2Id !== player.id);
        for (const d of mine) {
          world.sendMessage(
            `§7[DUELO PACTADO] §e${player.name} §7dio por terminado el duelo contra §e${d.p1Id === player.id ? d.p2Name : d.p1Name}§7. ` +
            `§cLos golpes de ahora en adelante pueden ser penados.`
          );
        }
        back();
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}

function openChallengeModal(challenger, ctx, goBack) {
  const targets = world.getAllPlayers().filter((p) => p && p.isValid() && p.id !== challenger.id);
  if (targets.length === 0) {
    challenger.sendMessage("§e[DUELO] No hay otros jugadores conectados para retar.");
    goBack();
    return;
  }

  const modal = new ModalFormData()
    .title("§c[RETAR A DUELO PvP]§r")
    .dropdown("Selecciona al rival:", targets.map((p) => p.name), 0)
    .dropdown("Modalidad del duelo:", ["Con Loot (A muerte - Supervivencia)", "Amistoso (KO a 2 corazones, sin perder nada)"], 0);

  showFormSafely(challenger, modal).then((res) => {
    if (!res || res.canceled || !res.formValues) {
      goBack();
      return;
    }
    const target = targets[Number(res.formValues[0]) || 0];
    const mode = Number(res.formValues[1]) === 1 ? "friendly" : "loot";
    if (!target || !target.isValid()) {
      challenger.sendMessage("§c[DUELO] El jugador ya no esta conectado.");
      goBack();
      return;
    }

    const inv = {
      challengerId: challenger.id,
      challengerName: challenger.name,
      targetName: target.name,
      mode,
      expiresAt: Date.now() + INVITE_TTL_MS
    };
    pendingInvites.set(target.id, inv);

    const mLabel = mode === "friendly" ? "Amistoso (KO a 2 corazones)" : "Con Loot";
    challenger.sendMessage(`§a[DUELO] Reto enviado a §e${target.name} §7(${mLabel}, tiene 60s para aceptar).`);
    target.sendMessage(
      `§e[RETO DE DUELO!] §f${challenger.name} te reta a duelo §7(${mLabel}). §aAcepta en la ventana que se abrio o en Reloj > [RETO DE DUELO!] (60s).`
    );
    try { target.playSound("block.bell.hit", { volume: 1.0, pitch: 1.25 }); } catch (e) {}
    try {
      target.onScreenDisplay.setTitle("§c§l[RETO DE DUELO PvP!]§r", {
        subtitle: `§e${challenger.name} §fte reta (${mLabel})`,
        fadeInDuration: 5,
        stayDuration: 70,
        fadeOutDuration: 15
      });
    } catch (e) {}

    const useCtx = ctx || duelsCtx;
    if (useCtx && typeof useCtx.sendDiscordEvent === "function") {
      useCtx.sendDiscordEvent(
        "staff",
        "Reto de Duelo Enviado",
        `**Retador:** ${challenger.name}\n**Rival:** ${target.name}\n**Modo:** ${mLabel}\n**Estado:** Esperando respuesta (60s).`,
        3447003
      );
    }

    // Pop up Accept/Reject form immediately on the target's screen!
    system.runTimeout(() => {
      openIncomingDuelPopup(target, inv, useCtx);
    }, 5);

    goBack();
  });
}
