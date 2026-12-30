import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - DUELOS PACTADOS PvP & DETECTOR ANTI-RDM
// Players formally challenge and accept duels from the Clock.
// Sending a challenge pops up an instant Accept/Reject form on
// the rival's screen (60s to accept; accepted duel lasts 15 min).
// Challenges, acceptances, rejections & expirations log to #staff-log.
// Unpact PvP kills trigger an automatic [POSIBLE RDM] alert.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const INVITE_TTL_MS = 60 * 1000;      // 60s to accept a challenge
const DUEL_TTL_MS = 15 * 60 * 1000;   // 15 min duel validity

let duelsCtx = null;
const pendingInvites = new Map(); // targetId -> { challengerId, challengerName, targetName, mode, expiresAt }
let activeDuels = [];             // [{ p1Id, p1Name, p2Id, p2Name, mode, startedAt, expiresAt }]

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
      world.sendMessage(`§7[DUELO PACTADO] El duelo entre §e${d.p1Name} §7y §e${d.p2Name} §7expiro (15 min).`);
    } else {
      keep.push(d);
    }
  }
  activeDuels = keep;
}

function formatTimeLeft(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}m ${s < 10 ? "0" : ""}${s}s`;
}

export function initDuels(ctx) {
  duelsCtx = ctx;
  system.runInterval(() => {
    try { pruneExpired(); } catch (e) {}
  }, 100);
}

export function hasPendingInvite(playerId) {
  pruneExpired();
  const inv = pendingInvites.get(playerId);
  return inv && Date.now() < inv.expiresAt ? inv : null;
}

export function getActiveDuelBetween(idA, idB) {
  pruneExpired();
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
  const nowTs = Date.now();
  activeDuels.push({
    p1Id: inv.challengerId,
    p1Name: inv.challengerName,
    p2Id: player.id,
    p2Name: player.name,
    mode: inv.mode,
    startedAt: nowTs,
    expiresAt: nowTs + DUEL_TTL_MS
  });
  const mLabel = inv.mode === "friendly" ? "Amistoso (sin robo)" : "Con Loot";
  world.sendMessage(`§6[DUELO PACTADO] §e${inv.challengerName} §fvs §e${player.name} §7(${mLabel} - valido 15 min)!`);
  try { player.playSound("block.bell.hit", { volume: 1.0, pitch: 1.1 }); } catch (e) {}
  try {
    const ch = world.getEntity(inv.challengerId);
    if (ch && ch.isValid()) {
      ch.playSound("block.bell.hit", { volume: 1.0, pitch: 1.1 });
      ch.sendMessage(`§a[DUELO] §e${player.name} §fACEPTO tu reto! El duelo pactado esta activo por §e15 minutos§f.`);
    }
  } catch (e) {}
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

  const mLabel = inv.mode === "friendly" ? "Amistoso (sin robo)" : "Con Loot";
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
    const mLabel = inv.mode === "friendly" ? "Amistoso (sin robo de loot)" : "Con Loot (Supervivencia)";
    const form = new ActionFormData();
    form.title("§c[RETO DE DUELO PvP!]§r");
    form.body(
      `§e${inv.challengerName} §fte esta retando a un duelo oficial!\n\n` +
      `§fModalidad: §b${mLabel}\n` +
      `§fTiempo para aceptar: §e60 segundos\n` +
      `§fDuracion del duelo al aceptar: §a15 minutos\n\n` +
      `§7Nota: En modo Amistoso, si uno muere se debe devolver todo el loot.`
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
      const modeLabel = duel.mode === "friendly" ? "Amistoso - devolver loot" : "Con Loot";
      world.sendMessage(`§a[DUELO PACTADO] §e${attacker.name} §fvencio a §e${victim.name} §7(${modeLabel}).`);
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
    body += "§7Tiempo para aceptar: §e60s §7| Duracion del duelo pactado: §a15 min§7.\n";
    body += "§7Sin pacto activo, toda baja PvP se reporta sola a #staff-log.\n\n";

    if (incoming) {
      const mLabel = incoming.mode === "friendly" ? "Amistoso (sin robo)" : "Con Loot";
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
          world.sendMessage(`§7[DUELO PACTADO] §e${player.name} §7dio por terminado el duelo contra §e${d.p1Id === player.id ? d.p2Name : d.p1Name}§7.`);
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
    .dropdown("Modalidad del duelo:", ["Con Loot (Supervivencia)", "Amistoso (Sin Robo de Loot)"], 0);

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

    const mLabel = mode === "friendly" ? "Amistoso (sin robo)" : "Con Loot";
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
