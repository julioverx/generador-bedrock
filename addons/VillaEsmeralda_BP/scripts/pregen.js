import { world, system } from "@minecraft/server";
import { sendDiscordEvent } from "./discordBridge.js";

// ============================================================
// CHUNK PRE-GENERATOR (SPIRAL, PERSISTENT, ADAPTIVE THROTTLE)
// Controlled via /tag @s add pregen_* or Console scriptevent:
//   scriptevent villa:pregen start [radius] [centerX] [centerZ]
//   scriptevent villa:pregen status | pause | resume | stop
// ============================================================

const PREGEN_STATE_KEY = "villa_pregen_state";
const PREGEN_AREA_NAME = "pregen_ve";
const PREGEN_STEP_BLOCKS = 96; // 6x6 chunks = 36 chunks per step (under 100-chunk tickingarea limit)
const PREGEN_MIN_RADIUS = 200;
const PREGEN_MAX_RADIUS = 5000;

let pregenRuntime = null;
let pregenInitialized = false;
let pregenLastReportedPct = -1;

function getSpiralOffset(n) {
  if (n <= 0) return { gx: 0, gz: 0 };
  const k = Math.ceil((Math.sqrt(n + 1) - 1) / 2);
  const ringStart = (2 * k - 1) * (2 * k - 1);
  const pos = n - ringStart;
  const sideLen = 2 * k;
  const side = Math.floor(pos / sideLen);
  const offset = pos % sideLen;
  if (side === 0) return { gx: k, gz: -k + 1 + offset };
  if (side === 1) return { gx: k - 1 - offset, gz: k };
  if (side === 2) return { gx: -k, gz: k - 1 - offset };
  return { gx: -k + 1 + offset, gz: -k };
}

function getPregenState() {
  try {
    const raw = world.getDynamicProperty(PREGEN_STATE_KEY);
    if (typeof raw !== "string" || raw.length === 0) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.stepIndex !== "number" || typeof parsed.totalSteps !== "number") {
      return null;
    }
    return parsed;
  } catch (e) {
    return null;
  }
}

function savePregenState(state) {
  try {
    world.setDynamicProperty(PREGEN_STATE_KEY, state ? JSON.stringify(state) : undefined);
  } catch (e) {}
}

function getPregenDimension(dimId) {
  try {
    return world.getDimension(dimId || "overworld");
  } catch (e) {
    return world.getDimension("overworld");
  }
}

function clearPregenTickingArea(dimId) {
  try {
    const dim = getPregenDimension(dimId);
    dim.runCommandAsync(`tickingarea remove ${PREGEN_AREA_NAME}`).catch(() => {});
  } catch (e) {}
}

function notifyPregen(msg) {
  try {
    console.warn(msg.replace(/§./g, ""));
  } catch (e) {}
  try {
    for (const p of world.getAllPlayers()) {
      try {
        let isAdmin = p.hasTag("admin") || p.hasTag("op") || p.hasTag("admin_logged");
        if (!isAdmin) {
          try { isAdmin = Boolean(p.isOp && p.isOp()); } catch (e) {}
        }
        if (isAdmin) p.sendMessage(msg);
      } catch (e) {}
    }
  } catch (e) {}
}

function ensurePregenLoaded() {
  if (!pregenInitialized) {
    pregenInitialized = true;
    pregenRuntime = getPregenState();
    pregenLastReportedPct = -1;
    if (!pregenRuntime || !pregenRuntime.running) {
      clearPregenTickingArea(pregenRuntime ? pregenRuntime.dimId : "overworld");
    }
  }
}

function formatPregenEtaMinutes(state) {
  const remainingSteps = Math.max(0, state.totalSteps - state.stepIndex);
  const hasPlayers = world.getAllPlayers().length > 0;
  const secsPerStep = hasPlayers ? 4 : 2;
  const mins = Math.ceil((remainingSteps * secsPerStep) / 60);
  return { mins, hasPlayers };
}

export function startPregen(radiusBlocks, centerX, centerZ, dimId = "overworld") {
  ensurePregenLoaded();
  const parsedRadius = Number.isFinite(Number(radiusBlocks)) ? Number(radiusBlocks) : 2500;
  const radius = Math.max(PREGEN_MIN_RADIUS, Math.min(PREGEN_MAX_RADIUS, Math.floor(parsedRadius)));
  const cxRaw = Number.isFinite(Number(centerX)) ? Number(centerX) : 0;
  const czRaw = Number.isFinite(Number(centerZ)) ? Number(centerZ) : 0;
  const alignedX = Math.floor(cxRaw / 16) * 16;
  const alignedZ = Math.floor(czRaw / 16) * 16;
  const maxRing = Math.max(1, Math.ceil(radius / PREGEN_STEP_BLOCKS));
  const totalSteps = (2 * maxRing + 1) * (2 * maxRing + 1);
  const totalChunks = totalSteps * 36;
  const targetDim = dimId || "overworld";

  clearPregenTickingArea(pregenRuntime ? pregenRuntime.dimId : targetDim);

  pregenRuntime = {
    running: true,
    dimId: targetDim,
    centerX: alignedX,
    centerZ: alignedZ,
    radius,
    maxRing,
    stepIndex: 0,
    totalSteps,
    phase: 0,
    waitTicks: 0,
    startedAt: Date.now()
  };
  pregenLastReportedPct = 0;
  savePregenState(pregenRuntime);

  const etaEmptyMin = Math.ceil((totalSteps * 2) / 60);
  const etaPlayersMin = Math.ceil((totalSteps * 4) / 60);
  notifyPregen(
    `§a[PREGEN] Iniciado en espiral | Radio: §e${radius}m §a| Centro: §e(${alignedX}, ${alignedZ}) §a| Bloques: §e${totalSteps} §7(${totalChunks} chunks) §a| Est.: ~${etaEmptyMin} min vacío / ~${etaPlayersMin} min con jugadores.`
  );
}

export function pausePregen() {
  ensurePregenLoaded();
  if (!pregenRuntime) {
    notifyPregen("§e[PREGEN] No hay ninguna pre-generacion activa para pausar.");
    return;
  }
  if (!pregenRuntime.running) {
    notifyPregen("§e[PREGEN] La pre-generacion ya esta pausada.");
    return;
  }
  pregenRuntime.running = false;
  pregenRuntime.phase = 0;
  pregenRuntime.waitTicks = 0;
  savePregenState(pregenRuntime);
  clearPregenTickingArea(pregenRuntime.dimId);
  const pct = ((pregenRuntime.stepIndex / pregenRuntime.totalSteps) * 100).toFixed(1);
  notifyPregen(`§e[PREGEN] Pausado en ${pct}% (${pregenRuntime.stepIndex}/${pregenRuntime.totalSteps}). Usa pregen_reanudar o scriptevent villa:pregen resume.`);
}

export function resumePregen() {
  ensurePregenLoaded();
  if (!pregenRuntime || pregenRuntime.stepIndex >= pregenRuntime.totalSteps) {
    notifyPregen("§e[PREGEN] No hay ninguna pre-generacion pausada para reanudar.");
    return;
  }
  if (pregenRuntime.running) {
    notifyPregen("§e[PREGEN] La pre-generacion ya esta en curso.");
    return;
  }
  pregenRuntime.running = true;
  pregenRuntime.phase = 0;
  pregenRuntime.waitTicks = 0;
  savePregenState(pregenRuntime);
  const pct = ((pregenRuntime.stepIndex / pregenRuntime.totalSteps) * 100).toFixed(1);
  notifyPregen(`§a[PREGEN] Reanudado desde ${pct}% (${pregenRuntime.stepIndex}/${pregenRuntime.totalSteps}).`);
}

export function stopPregen() {
  ensurePregenLoaded();
  clearPregenTickingArea(pregenRuntime ? pregenRuntime.dimId : "overworld");
  pregenRuntime = null;
  pregenLastReportedPct = -1;
  savePregenState(null);
  notifyPregen("§c[PREGEN] Pre-generacion cancelada y area temporal eliminada.");
}

export function reportPregenStatus(targetPlayer) {
  ensurePregenLoaded();
  let msg = "";
  if (!pregenRuntime) {
    msg = "§7[PREGEN] Estado: §fINACTIVO§7. Inicia con /tag @s add pregen_2500 o scriptevent villa:pregen start 2500 0 0.";
  } else {
    const statusLabel = pregenRuntime.running ? "§aEN CURSO" : "§ePAUSADO";
    const pct = ((pregenRuntime.stepIndex / pregenRuntime.totalSteps) * 100).toFixed(1);
    const { gx, gz } = getSpiralOffset(Math.min(pregenRuntime.stepIndex, Math.max(0, pregenRuntime.totalSteps - 1)));
    const x1 = pregenRuntime.centerX + gx * PREGEN_STEP_BLOCKS;
    const z1 = pregenRuntime.centerZ + gz * PREGEN_STEP_BLOCKS;
    const { mins, hasPlayers } = formatPregenEtaMinutes(pregenRuntime);
    const throttleText = hasPlayers ? "Lento (jugadores online)" : "Rapido (servidor vacio)";
    msg = `§b[PREGEN] Estado: ${statusLabel} §7| Progreso: §e${pct}% §7(${pregenRuntime.stepIndex}/${pregenRuntime.totalSteps}) | Coords: §f(${x1}, ${z1}) §7| Modo: §f${throttleText} §7| ETA: §e~${mins} min`;
  }

  if (targetPlayer && typeof targetPlayer.sendMessage === "function") {
    try { targetPlayer.sendMessage(msg); } catch (e) {}
  } else {
    notifyPregen(msg);
  }
}


export function getPregenSummary() {
  ensurePregenLoaded();
  if (!pregenRuntime) {
    return "§fEstado: §7INACTIVO\n§7Inicia un radio centrado en tu posicion actual.";
  }
  const statusLabel = pregenRuntime.running ? "§aEN CURSO" : "§ePAUSADO";
  const pct = ((pregenRuntime.stepIndex / pregenRuntime.totalSteps) * 100).toFixed(1);
  const { mins, hasPlayers } = formatPregenEtaMinutes(pregenRuntime);
  return (
    `§fEstado: ${statusLabel}\n` +
    `§fProgreso: §e${pct}% §7(${pregenRuntime.stepIndex}/${pregenRuntime.totalSteps})\n` +
    `§fCentro: §7(${pregenRuntime.centerX}, ${pregenRuntime.centerZ}) | Radio: ${pregenRuntime.radius}m\n` +
    `§fModo: §7${hasPlayers ? "Lento (jugadores online)" : "Rapido (vacio)"} | ETA: ~${mins} min`
  );
}

let pregenLoopsStarted = false;
export function initPregen() {
  if (pregenLoopsStarted) return;
  pregenLoopsStarted = true;
  ensurePregenLoaded();

system.runInterval(() => {
  try {
    ensurePregenLoaded();
    const state = pregenRuntime;
    if (!state || !state.running) return;

    if (state.stepIndex >= state.totalSteps) {
      clearPregenTickingArea(state.dimId);
      const finishedTotal = state.totalSteps;
      const finishedRadius = state.radius;
      pregenRuntime = null;
      pregenLastReportedPct = -1;
      savePregenState(null);
      sendDiscordEvent("staff", "Pre-Generador Completado", `Se pre-generaron ${finishedTotal} bloques (${finishedTotal * 36} chunks) en un radio de ${finishedRadius}m.`);
        notifyPregen(`§a§l[PREGEN COMPLETADO]§r §fSe pre-generaron §e${finishedTotal} bloques §7(${finishedTotal * 36} chunks) en un radio de §e${finishedRadius}m§f!`);
      return;
    }

    const dim = getPregenDimension(state.dimId);
    const { gx, gz } = getSpiralOffset(state.stepIndex);
    const x1 = state.centerX + gx * PREGEN_STEP_BLOCKS;
    const z1 = state.centerZ + gz * PREGEN_STEP_BLOCKS;
    const x2 = x1 + PREGEN_STEP_BLOCKS - 1;
    const z2 = z1 + PREGEN_STEP_BLOCKS - 1;
    const requiredWaitTicks = world.getAllPlayers().length > 0 ? 3 : 1;

    if (state.phase === 0) {
      try {
        dim.runCommandAsync(`tickingarea remove ${PREGEN_AREA_NAME}`).catch(() => {});
        dim.runCommandAsync(`tickingarea add ${x1} 0 ${z1} ${x2} 0 ${z2} ${PREGEN_AREA_NAME} true`).catch(() => {});
      } catch (e) {}
      state.phase = 1;
      state.waitTicks = 0;
      return;
    }

    state.waitTicks = (state.waitTicks || 0) + 1;
    let loaded = false;
    try {
      const blk = dim.getBlock({ x: x1 + 48, y: 64, z: z1 + 48 });
      loaded = Boolean(blk);
    } catch (e) {
      loaded = false;
    }

    if (state.waitTicks >= requiredWaitTicks && (loaded || state.waitTicks >= requiredWaitTicks + 3)) {
      try {
        dim.runCommandAsync(`tickingarea remove ${PREGEN_AREA_NAME}`).catch(() => {});
      } catch (e) {}

      state.stepIndex++;
      state.phase = 0;
      state.waitTicks = 0;

      const isDone = state.stepIndex >= state.totalSteps;
      if (state.stepIndex % 10 === 0 || isDone) {
        savePregenState(state);
      }

      const pctFloat = (state.stepIndex / state.totalSteps) * 100;
      const pctBucket = Math.floor(pctFloat / 5) * 5;
      if (isDone) {
        clearPregenTickingArea(state.dimId);
        const finishedTotal = state.totalSteps;
        const finishedRadius = state.radius;
        pregenRuntime = null;
        pregenLastReportedPct = -1;
        savePregenState(null);
        sendDiscordEvent("staff", "Pre-Generador Completado", `Se pre-generaron ${finishedTotal} bloques (${finishedTotal * 36} chunks) en un radio de ${finishedRadius}m.`);
        notifyPregen(`§a§l[PREGEN COMPLETADO]§r §fSe pre-generaron §e${finishedTotal} bloques §7(${finishedTotal * 36} chunks) en un radio de §e${finishedRadius}m§f!`);
      } else if (pctBucket > pregenLastReportedPct || state.stepIndex % 50 === 0) {
        if (pctBucket > pregenLastReportedPct) pregenLastReportedPct = pctBucket;
        const { mins } = formatPregenEtaMinutes(state);
        notifyPregen(`§b[PREGEN] §e${pctFloat.toFixed(1)}% §7(${state.stepIndex}/${state.totalSteps}) | Coords: (${x1}, ${z1}) | ETA: ~${mins} min`);
      }
    }
  } catch (e) {}
}, 20);

system.afterEvents.scriptEventReceive.subscribe((event) => {
  try {
    if (event.id !== "villa:pregen") return;
    const rawMsg = (event.message || "").trim();
    if (!rawMsg) {
      reportPregenStatus(null);
      return;
    }

    const parts = rawMsg.split(/\s+/);
    const action = (parts[0] || "").toLowerCase();

    if (action === "start" || action === "iniciar") {
      const radius = parts.length >= 2 ? Number(parts[1]) : 2500;
      const src = event.sourceEntity;
      const defaultX = src && src.location ? src.location.x : 0;
      const defaultZ = src && src.location ? src.location.z : 0;
      const defaultDim = src && src.dimension ? src.dimension.id : "overworld";
      const cx = parts.length >= 3 ? Number(parts[2]) : defaultX;
      const cz = parts.length >= 4 ? Number(parts[3]) : defaultZ;
      startPregen(radius, cx, cz, defaultDim);
    } else if (action === "pause" || action === "pausar") {
      pausePregen();
    } else if (action === "resume" || action === "reanudar") {
      resumePregen();
    } else if (action === "status" || action === "estado") {
      reportPregenStatus(null);
    } else if (action === "stop" || action === "cancelar") {
      stopPregen();
    } else {
      notifyPregen("§e[PREGEN] Uso: scriptevent villa:pregen <start [radio] [x] [z] | status | pause | resume | stop>");
    }
  } catch (e) {}
});
}
