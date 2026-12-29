import { world, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - RETO COOPERATIVO GLOBAL
// Server-wide rotating goal with RAM-cached persistence.
// Completing it unlocks 48h of Double XP & Emeralds + helper bonus.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const COOP_KEY = "villa_coop_goal";
const DOUBLE_DURATION_MS = 48 * 60 * 60 * 1000; // 48 real hours

export const COOP_GOALS = [
  { id: "mine", category: "mine", title: "Gran Excavacion de la Villa", unit: "bloques picados", target: 25000 },
  { id: "hunt", category: "hunt", title: "Cruzada Nocturna", unit: "monstruos derrotados", target: 2000 },
  { id: "farm", category: "farm", title: "Cosecha Imperial", unit: "cultivos y troncos", target: 12000 },
  { id: "boss", category: "boss", title: "Caza de Titanes", unit: "jefes derrotados", target: 8 }
];

let coopCtx = null;
let stateCache = null;
let dirty = false;

function defaultState(goalIdx = 0) {
  return {
    goalIdx: goalIdx % COOP_GOALS.length,
    progress: 0,
    milestone: 0, // 0, 25, 50, 75, 100
    completed: false,
    doubleUntilTs: 0,
    contributions: {},
    claimed: {}
  };
}

function getCoopState() {
  if (stateCache) return stateCache;
  try {
    const raw = world.getDynamicProperty(COOP_KEY);
    if (raw && typeof raw === "string") {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.goalIdx === "number") {
        stateCache = {
          ...defaultState(parsed.goalIdx),
          ...parsed,
          contributions: parsed.contributions && typeof parsed.contributions === "object" ? parsed.contributions : {},
          claimed: parsed.claimed && typeof parsed.claimed === "object" ? parsed.claimed : {}
        };
        return stateCache;
      }
    }
  } catch (e) {}
  stateCache = defaultState(0);
  return stateCache;
}

function saveCoopState(force = true) {
  if (!stateCache) return;
  if (!force && !dirty) return;
  dirty = false;
  try {
    world.setDynamicProperty(COOP_KEY, JSON.stringify(stateCache));
  } catch (e) {}
}

function makeBar(current, target, width = 12) {
  const safeTarget = target > 0 ? target : 1;
  const ratio = Math.max(0, Math.min(1, current / safeTarget));
  const filled = Math.round(ratio * width);
  return `§a[${"|".repeat(filled)}§8${"-".repeat(width - filled)}§a]§r`;
}

function formatTimeLeft(ms) {
  const totalMin = Math.max(0, Math.ceil(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h ${m}m`;
}

function getSortedContributors(state, limit = 5) {
  return Object.entries(state.contributions || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit);
}

function rotateToNextGoal(disableDouble) {
  const s = getCoopState();
  if (disableDouble && coopCtx && typeof coopCtx.setDoubleEvent === "function") {
    try { coopCtx.setDoubleEvent(false); } catch (e) {}
  }
  const nextIdx = (s.goalIdx + 1) % COOP_GOALS.length;
  stateCache = defaultState(nextIdx);
  saveCoopState(true);
  const g = COOP_GOALS[nextIdx];
  world.sendMessage(`\n§a§l[NUEVO RETO COOPERATIVO]§r §f${g.title} §7- Meta: §e${g.target.toLocaleString()} ${g.unit}\n`);
}

export function initCoopGoal(ctx) {
  coopCtx = ctx;
  getCoopState();

  // Flush dirty RAM cache every 200 ticks (10s)
  system.runInterval(() => {
    if (dirty) saveCoopState(true);
  }, 200);

  // Check 48h Double XP expiration & rotate to next goal (every 1 min)
  system.runInterval(() => {
    try {
      const s = getCoopState();
      if (s.completed && s.doubleUntilTs > 0 && Date.now() >= s.doubleUntilTs) {
        rotateToNextGoal(true);
      }
    } catch (e) {}
  }, 1200);
}

export function recordCoopProgress(player, category, amount = 1) {
  try {
    if (!player || !player.isValid() || !amount || amount <= 0) return;
    const s = getCoopState();
    if (s.completed) return;
    const goal = COOP_GOALS[s.goalIdx % COOP_GOALS.length];
    if (!goal || goal.category !== category) return;

    s.progress = Math.min(goal.target, (s.progress || 0) + amount);
    s.contributions[player.name] = (s.contributions[player.name] || 0) + amount;
    dirty = true;

    const pct = Math.floor((s.progress / goal.target) * 100);
    if (pct >= 100) {
      s.completed = true;
      s.milestone = 100;
      s.doubleUntilTs = Date.now() + DOUBLE_DURATION_MS;
      saveCoopState(true);

      if (coopCtx && typeof coopCtx.setDoubleEvent === "function") {
        try { coopCtx.setDoubleEvent(true); } catch (e) {}
      }

      const top3 = getSortedContributors(s, 3);
      const topText = top3.map(([n, v], i) => `  #${i + 1} §e${n}§f: ${v}`).join("\n");
      world.sendMessage(
        `\n§6§l===========================================§r\n` +
        `§a§l[RETO COOPERATIVO COMPLETADO!]§r\n` +
        `§f${goal.title} (${goal.target.toLocaleString()} ${goal.unit})\n` +
        `§eRecompensa global: §a48 HORAS DE DOBLE XP Y ESMERALDAS!\n` +
        `§fTop Colaboradores:\n${topText}\n` +
        `§7Reclama tu bono (+16 Em / +15L XP) en el Ministro o el Reloj.\n` +
        `§6===========================================§r\n`
      );

      for (const p of world.getAllPlayers()) {
        try {
          if (!p || !p.isValid()) continue;
          p.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.0 });
          p.onScreenDisplay.setTitle("§6§l[RETO COOPERATIVO]§r", {
            subtitle: "§a¡48h de Doble XP Activadas!",
            fadeInDuration: 5,
            stayDuration: 50,
            fadeOutDuration: 15
          });
        } catch (e) {}
      }

      if (coopCtx && typeof coopCtx.sendDiscordEvent === "function") {
        const dcTop = top3.map(([n, v], i) => `${i + 1}. **${n}** (${v})`).join("\n");
        coopCtx.sendDiscordEvent(
          "anuncios",
          `Reto Cooperativo Completado: ${goal.title}`,
          `Villa Esmeralda alcanzo **${goal.target.toLocaleString()} ${goal.unit}**!\nSe activan **48 horas de Doble XP y Esmeraldas**.\n\n**Top Colaboradores:**\n${dcTop}`,
          3066993
        );
      }
      return;
    }

    for (const ms of [75, 50, 25]) {
      if (pct >= ms && (s.milestone || 0) < ms) {
        s.milestone = ms;
        saveCoopState(true);
        world.sendMessage(`§a[RETO COOPERATIVO] §f${goal.title} va al §e${ms}%§f! (${s.progress.toLocaleString()}/${goal.target.toLocaleString()} ${goal.unit})`);
        break;
      }
    }
  } catch (e) {}
}

export function openCoopGoalMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const s = getCoopState();
    const goal = COOP_GOALS[s.goalIdx % COOP_GOALS.length];
    const pct = Math.min(100, Math.floor((s.progress / goal.target) * 100));
    const myContrib = s.contributions[player.name] || 0;
    const canClaim = s.completed && myContrib >= 1 && !s.claimed[player.name];
    const top5 = getSortedContributors(s, 5);

    let body = `§6${goal.title}\n`;
    body += `§fProgreso: ${makeBar(s.progress, goal.target)} §e${pct}%\n`;
    body += `§7${s.progress.toLocaleString()} / ${goal.target.toLocaleString()} ${goal.unit}\n`;
    body += `§fTu aporte: §a${myContrib}\n\n`;

    if (s.completed) {
      const left = Math.max(0, s.doubleUntilTs - Date.now());
      body += `§a[COMPLETADO!] §fDoble XP restante: §e${formatTimeLeft(left)}\n\n`;
    }

    body += `§e[TOP 5 COLABORADORES]§r\n`;
    if (top5.length === 0) {
      body += `  §7Aun sin aportes. ¡Se el primero!\n`;
    } else {
      top5.forEach(([n, v], i) => {
        body += `  §7#${i + 1} §f${n}: §a${v}\n`;
      });
    }

    const form = new ActionFormData();
    form.title("§a[RETO COOPERATIVO GLOBAL]§r");
    form.body(body);

    const actions = [];
    if (canClaim) {
      form.button("§a[Reclamar Bono de Colaborador (+16 Em / +15L XP)]", "textures/items/emerald");
      actions.push("claim");
    }
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
    actions.push("back");

    const back = () => openCoopGoalMenu(player, ctx, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];
      if (act === "claim") {
        const cur = getCoopState();
        if (cur.completed && (cur.contributions[player.name] || 0) >= 1 && !cur.claimed[player.name]) {
          cur.claimed[player.name] = true;
          saveCoopState(true);
          player.runCommandAsync("give @s emerald 16").catch(() => {});
          player.runCommandAsync("xp 15L @s").catch(() => {});
          player.playSound("random.levelup", { volume: 1.0, pitch: 1.3 });
          player.sendMessage("§a[RETO COOPERATIVO] ¡Gracias por aportar! Recibiste 16 Esmeraldas y 15L XP.");
        }
        back();
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}

export function openAdminCoopMenu(admin, ctx, goBack) {
  try {
    if (!admin || !admin.isValid()) return;
    const s = getCoopState();
    const goal = COOP_GOALS[s.goalIdx % COOP_GOALS.length];
    const pct = Math.min(100, Math.floor((s.progress / goal.target) * 100));

    const form = new ActionFormData();
    form.title("§a[ADMIN: RETO COOPERATIVO]§r");
    form.body(
      `§fReto actual: §e${goal.title}\n` +
      `§fProgreso: §a${s.progress.toLocaleString()}/${goal.target.toLocaleString()} (${pct}%)\n` +
      `§fEstado: ${s.completed ? "§aCOMPLETADO (Doble XP 48h)" : "§eEn curso"}`
    );
    form.button("§b[Cambiar al Siguiente Reto]", "textures/items/clock_item");
    form.button("§c[Reiniciar Progreso Actual]", "textures/blocks/barrier");
    form.button("§7[Volver]", "textures/items/arrow");

    const back = () => openAdminCoopMenu(admin, ctx, goBack);
    showFormSafely(admin, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        rotateToNextGoal(false);
        admin.sendMessage("§a[RETO COOPERATIVO] Rotado al siguiente reto.");
        back();
      } else if (res.selection === 1) {
        stateCache = defaultState(s.goalIdx);
        saveCoopState(true);
        admin.sendMessage("§e[RETO COOPERATIVO] Progreso reiniciado a 0.");
        back();
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}
