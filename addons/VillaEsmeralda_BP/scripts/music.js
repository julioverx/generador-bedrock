import { world, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - ROCKOLA HIBRIDA & TOCADISCOS 3D
// 14 custom OGG tracks from VillaEsmeralda_RP (v1.0.6):
// - Clock modes (Stereo is3D: false):
//   * Solo para mi (self)
//   * Modo Dispositivo (device - portable 25m following host)
//   * Todo el Servidor (global - admin only)
// - Jukebox mode (Mono 40k is3D: true, max_distance: 25.0):
//   * Tocadiscos 3D (planted in house, smooth proximity + synced)
// All commands run via dimension.runCommandAsync so non-OP
// players hear and stop audio reliably. Zero emojis.
// ============================================================

export const VILLA_TRACKS = [
  { id: "villa.track_1", partyId: "villa.party_1", title: "ANGEL DIOR - Piropi", durationSec: 191 },
  { id: "villa.track_2", partyId: "villa.party_2", title: "Barbas & Omar Camacho - Donde estas", durationSec: 160 },
  { id: "villa.track_3", partyId: "villa.party_3", title: "Anuel AA - Sexo Nama", durationSec: 291 },
  { id: "villa.track_4", partyId: "villa.party_4", title: "Jay Wheeler - Pacto", durationSec: 285 },
  { id: "villa.track_5", partyId: "villa.party_5", title: "Bad Bunny - EoO", durationSec: 205 },
  { id: "villa.track_6", partyId: "villa.party_6", title: "Fuerza Regida - INMORTAL", durationSec: 138 },
  { id: "villa.track_7", partyId: "villa.party_7", title: "Mala Fe - La Vaca", durationSec: 256 },
  { id: "villa.track_8", partyId: "villa.party_8", title: "LA W357, North Og, Blackstter - PA' MALANDRO", durationSec: 158 },
  { id: "villa.track_9", partyId: "villa.party_9", title: "SouCream & Mazzarri - Motopirueta", durationSec: 210 },
  { id: "villa.track_10", partyId: "villa.party_10", title: "Daddy Yankee & Randy - Salgo Pa' la Calle", durationSec: 268 },
  { id: "villa.track_11", partyId: "villa.party_11", title: "Anuel AA - Odio Cuando Te Vas", durationSec: 150 },
  { id: "villa.track_12", partyId: "villa.party_12", title: "Anuel AA - Rick Flair", durationSec: 237 },
  { id: "villa.track_13", partyId: "villa.party_13", title: "Anuel AA - Vuelve", durationSec: 290 },
  { id: "villa.track_14", partyId: "villa.party_14", title: "Rawayana, Jowell & Randy - Domingo Familiar", durationSec: 158 }
];

// 3D-only Mono mixes exclusively for NOMADIX / Discoteca (NOT shown in personal Clock Rockola)
export const VILLA_DISCO_MIXES = [
  { partyId: "villa.mix_1", title: "Anuel Mix (14:40)", durationSec: 880 },
  { partyId: "villa.mix_2", title: "Raptor Mix (14:40)", durationSec: 880 },
  { partyId: "villa.mix_3", title: "Reggaeton Old Mix (7:47)", durationSec: 467 },
  { partyId: "villa.mix_4", title: "Variado Mix (14:40)", durationSec: 880 }
];

function getJukeboxPoolList(pool) {
  return pool === "mixes" ? VILLA_DISCO_MIXES : VILLA_TRACKS;
}

const VOL_LEVELS = [
  { value: 0.35, label: "Suave (35%)" },
  { value: 0.7, label: "Normal (70%)" },
  { value: 1.0, label: "Fuerte (100%)" }
];
const VOL_PROP = "villa_music_vol_idx";

const DEVICE_RADIUS = 25;
const DEVICE_RADIUS_SQ = DEVICE_RADIUS * DEVICE_RADIUS; // 625
const DEVICE_EXIT_RADIUS_SQ = 729; // 27^2 (2 blocks hysteresis)
const JUKEBOX_MIN_SPACING_SQ = 35 * 35; // 1225 (avoid overlapping 3D jukeboxes)
const JUKEBOX_NOTIFY_RADIUS_SQ = 28 * 28; // 784

// hostId -> { hostId, hostName, trackIdx, mode, scope: "self"|"device"|"global", volume, endsAt, listeners: Set<string>, mutedBySelf: Set<string> }
const hostSessions = new Map();
// listenerId -> hostId (for Clock sessions)
const listenerToHost = new Map();
// jukeboxKey ("dimId:x:y:z") -> { key, dimId, x, y, z, ownerId, ownerName, trackIdx, mode, volume, endsAt, listeners: Set<string>, mutedBySelf: Set<string> }
const jukeboxSessions = new Map();

// Per-player audio generation counters prevent stale 2-tick playsound after stop/skip
const clockAudioGen = new Map();
const partyAudioGen = new Map();
// playerId -> tick until which clock itemUse menu should be suppressed (after touching a jukebox/mailbox/altar)
const suppressClockUntilTick = new Map();
// playerId -> tick of last jukebox interaction (prevents duplicate ActionFormData popups)
const jukeboxInteractCooldown = new Map();

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? "0" : ""}${rem}`;
}

function escapeSelectorName(name) {
  return String(name || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function makeJukeboxKey(dimId, x, y, z) {
  return `${dimId}:${x}:${y}:${z}`;
}

function getVolIdx(player) {
  try {
    const raw = Number(player.getDynamicProperty(VOL_PROP));
    if (Number.isInteger(raw) && raw >= 0 && raw < VOL_LEVELS.length) return raw;
  } catch (e) {}
  return 1; // Normal (70%)
}

function getVolume(player) {
  return VOL_LEVELS[getVolIdx(player)].value;
}

function getModeLabel(mode) {
  if (mode === "order") return "Playlist en Orden";
  if (mode === "shuffle") return "Playlist Aleatoria";
  if (mode === "loop") return "Repetir en Bucle";
  return "1 Cancion";
}

function getScopeLabel(scope) {
  if (scope === "device") return "Modo Dispositivo (25m)";
  if (scope === "global") return "Todo el Servidor";
  return "Solo para mi";
}

function pickNextIdx(currentIdx, mode, listLen = VILLA_TRACKS.length) {
  const len = Math.max(1, listLen);
  if (mode === "shuffle") {
    if (len <= 1) return 0;
    let next = Math.floor(Math.random() * len);
    if (next === currentIdx) {
      next = (next + 1 + Math.floor(Math.random() * (len - 1))) % len;
    }
    return next;
  }
  return (currentIdx + 1) % len;
}

function distSq3D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

export function suppressClockMenu(playerId, ticks = 15) {
  suppressClockUntilTick.set(
    playerId,
    Math.max(suppressClockUntilTick.get(playerId) || 0, system.currentTick + ticks)
  );
}

export function isClockSuppressed(playerId) {
  return (suppressClockUntilTick.get(playerId) || 0) >= system.currentTick;
}

// ============================================================
// RAW AUDIO HELPERS (CLOCK STEREO vs JUKEBOX 3D MONO)
// ============================================================

function stopRawClockAudio(player) {
  try {
    if (!player || !player.isValid()) return;
    clockAudioGen.set(player.id, (clockAudioGen.get(player.id) || 0) + 1);
    const safeName = escapeSelectorName(player.name);
    const dim = player.dimension;
    for (const t of VILLA_TRACKS) {
      dim.runCommandAsync(`stopsound @a[name="${safeName}"] ${t.id}`).catch(() => {});
    }
  } catch (e) {}
}

function startRawClockAudio(player, track, volume) {
  try {
    if (!player || !player.isValid() || !track) return;
    stopRawPartyAudio(player);
    stopRawClockAudio(player);
    const myGen = clockAudioGen.get(player.id) || 0;
    system.runTimeout(() => {
      try {
        if (!player || !player.isValid()) return;
        if ((clockAudioGen.get(player.id) || 0) !== myGen) return;
        const safeName = escapeSelectorName(player.name);
        const loc = player.location;
        const x = Math.floor(loc.x);
        const y = Math.floor(loc.y);
        const z = Math.floor(loc.z);
        player.dimension
          .runCommandAsync(`playsound ${track.id} @a[name="${safeName}"] ${x} ${y} ${z} ${volume} 1.0 ${volume}`)
          .catch((err) => {
            console.warn(`[ROCKOLA] playsound clock fallback para ${player.name}: ${err}`);
            try { player.playSound(track.id, { volume }); } catch (_) {}
          });
      } catch (e) {}
    }, 2);
  } catch (e) {}
}

function stopRawPartyAudio(player) {
  try {
    if (!player || !player.isValid()) return;
    partyAudioGen.set(player.id, (partyAudioGen.get(player.id) || 0) + 1);
    const safeName = escapeSelectorName(player.name);
    const dim = player.dimension;
    for (const t of VILLA_TRACKS) {
      dim.runCommandAsync(`stopsound @a[name="${safeName}"] ${t.partyId}`).catch(() => {});
    }
    for (const m of VILLA_DISCO_MIXES) {
      dim.runCommandAsync(`stopsound @a[name="${safeName}"] ${m.partyId}`).catch(() => {});
    }
  } catch (e) {}
}

function startRawPartyAudio(player, track, jx, jy, jz, volume) {
  try {
    if (!player || !player.isValid() || !track) return;
    stopRawPartyAudio(player);
    const myGen = partyAudioGen.get(player.id) || 0;
    system.runTimeout(() => {
      try {
        if (!player || !player.isValid()) return;
        if ((partyAudioGen.get(player.id) || 0) !== myGen) return;
        const safeName = escapeSelectorName(player.name);
        // minimumVolume = 0.001 forces packet delivery at t=0:00 across the dimension
        // so anyone walking inside 25 blocks fades in smoothly at the EXACT live second.
        player.dimension
          .runCommandAsync(`playsound ${track.partyId} @a[name="${safeName}"] ${jx} ${jy} ${jz} ${volume} 1.0 0.001`)
          .catch((err) => {
            console.warn(`[TOCADISCOS] playsound 3D fallback para ${player.name}: ${err}`);
            try { player.playSound(track.partyId, { location: { x: jx, y: jy, z: jz }, volume }); } catch (_) {}
          });
      } catch (e) {}
    }, 2);
  } catch (e) {}
}

// ============================================================
// CLOCK SESSION HELPERS (STEREO: SELF / DEVICE / GLOBAL)
// ============================================================

function detachListener(playerId, stopAudio = true, markMuted = false) {
  const hostId = listenerToHost.get(playerId);
  listenerToHost.delete(playerId);
  if (hostId && hostSessions.has(hostId)) {
    const session = hostSessions.get(hostId);
    session.listeners.delete(playerId);
    if (markMuted && playerId !== hostId) {
      session.mutedBySelf.add(playerId);
    }
  }
  if (stopAudio) {
    try {
      const p = world.getEntity(playerId);
      if (p && p.isValid()) stopRawClockAudio(p);
    } catch (e) {}
  }
}

function stopHostSession(hostId, notifyReason = null) {
  const session = hostSessions.get(hostId);
  if (!session) return false;
  hostSessions.delete(hostId);

  const targetIds = new Set(session.listeners);
  targetIds.add(hostId);

  if (session.scope === "global") {
    for (const p of world.getAllPlayers()) {
      if (!p || !p.isValid()) continue;
      if (listenerToHost.get(p.id) === hostId || !hostSessions.has(p.id)) {
        targetIds.add(p.id);
      }
    }
  }

  for (const pid of targetIds) {
    if (listenerToHost.get(pid) === hostId) {
      listenerToHost.delete(pid);
    }
    try {
      const p = world.getEntity(pid);
      if (p && p.isValid()) {
        stopRawClockAudio(p);
        if (notifyReason && pid !== hostId) {
          p.sendMessage(notifyReason);
        }
      }
    } catch (e) {}
  }
  return true;
}

function getTargetsForScope(host, scope, mutedSet) {
  if (scope === "self") return [host];
  const hostDimId = host.dimension.id;
  const hostLoc = host.location;
  const targets = [];

  for (const p of world.getAllPlayers()) {
    if (!p || !p.isValid()) continue;
    if (p.id === host.id) {
      targets.push(p);
      continue;
    }
    if (mutedSet.has(p.id) || hostSessions.has(p.id)) continue;

    if (scope === "device") {
      if (p.dimension.id !== hostDimId) continue;
      if (distSq3D(p.location, hostLoc) <= DEVICE_RADIUS_SQ) {
        targets.push(p);
      }
    } else if (scope === "global") {
      targets.push(p);
    }
  }
  return targets;
}

function startOrUpdateSession(host, trackIdx, mode, scope, volumeOverride = null, isTrackAdvance = false) {
  try {
    if (!host || !host.isValid()) return;
    const oldSession = hostSessions.get(host.id);

    if (!isTrackAdvance) {
      if (oldSession) {
        stopHostSession(host.id, null);
      }
      if (listenerToHost.has(host.id)) {
        detachListener(host.id, true, false);
      }
    }

    const safeIdx = ((trackIdx % VILLA_TRACKS.length) + VILLA_TRACKS.length) % VILLA_TRACKS.length;
    const track = VILLA_TRACKS[safeIdx];
    const volume = volumeOverride !== null ? volumeOverride : getVolume(host);
    const mutedBySelf = isTrackAdvance && oldSession ? oldSession.mutedBySelf : new Set();
    const oldListeners = isTrackAdvance && oldSession ? new Set(oldSession.listeners) : new Set();

    const session = {
      hostId: host.id,
      hostName: host.name,
      trackIdx: safeIdx,
      mode,
      scope,
      volume,
      endsAt: Date.now() + (track.durationSec + 2) * 1000,
      listeners: new Set(),
      mutedBySelf
    };
    hostSessions.set(host.id, session);

    const targets = getTargetsForScope(host, scope, mutedBySelf);
    const targetIdSet = new Set(targets.map((p) => p.id));

    if (isTrackAdvance) {
      for (const oldPid of oldListeners) {
        if (!targetIdSet.has(oldPid)) {
          detachListener(oldPid, true, false);
        }
      }
    }

    for (const p of targets) {
      if (p.id !== host.id && listenerToHost.has(p.id) && listenerToHost.get(p.id) !== host.id) {
        detachListener(p.id, false, false);
      }
      session.listeners.add(p.id);
      listenerToHost.set(p.id, host.id);
      startRawClockAudio(p, track, volume);
    }

    if (scope === "self") {
      host.sendMessage(`§d[ROCKOLA] §fSonando solo para ti: §e${track.title} §7(${getModeLabel(mode)})`);
    } else if (scope === "device") {
      const otherNames = targets.filter((p) => p.id !== host.id).map((p) => p.name);
      for (const p of targets) {
        if (p.id !== host.id) {
          p.sendMessage(`§d[DISPOSITIVO] §e${host.name} §fpuso: §a${track.title} §7(portatil 25m)`);
        }
      }
      if (otherNames.length > 0) {
        host.sendMessage(
          `§d[DISPOSITIVO] §fSonando: §e${track.title} §7(${getModeLabel(mode)} | Contigo y: ${otherNames.join(", ")})`
        );
      } else {
        host.sendMessage(
          `§d[DISPOSITIVO] §fSonando: §e${track.title} §7(${getModeLabel(mode)} | Esperando jugadores a 25 bloques)`
        );
      }
    } else if (scope === "global") {
      world.sendMessage(
        `§6[ROCKOLA GLOBAL] §e${host.name} §fpuso para todo el servidor: §a${track.title} §7(${getModeLabel(mode)})`
      );
    }
  } catch (e) {}
}

export function stopPlayerMusic(player, silent = false) {
  try {
    if (!player || !player.isValid()) return;
    if (hostSessions.has(player.id)) {
      stopHostSession(player.id, silent ? null : `§7[ROCKOLA] ${player.name} detuvo la musica.`);
      if (!silent) {
        player.sendMessage("§7[ROCKOLA] Musica detenida para ti y todos los oyentes.");
      }
    } else {
      detachListener(player.id, true, true);
      stopRawClockAudio(player);
      stopRawPartyAudio(player);
      if (!silent) {
        player.sendMessage("§7[ROCKOLA] Musica detenida en tu dispositivo.");
      }
    }
  } catch (e) {}
}

// ============================================================
// JUKEBOX 3D PARTY HELPERS (MONO PROXIMITY + LIVE SYNC)
// ============================================================

function findJukeboxOwnedBy(playerId, exceptKey = null) {
  for (const [key, jb] of jukeboxSessions.entries()) {
    if (key !== exceptKey && jb.ownerId === playerId) return key;
  }
  return null;
}

function findOtherJukeboxNearby(dimId, x, y, z, exceptKey = null) {
  const pos = { x, y, z };
  for (const [key, jb] of jukeboxSessions.entries()) {
    if (key === exceptKey || jb.dimId !== dimId) continue;
    if (distSq3D(pos, { x: jb.x, y: jb.y, z: jb.z }) < JUKEBOX_MIN_SPACING_SQ) {
      return jb;
    }
  }
  return null;
}

function isPlayerListeningToAnyOtherJukebox(playerId, dimId) {
  for (const jb of jukeboxSessions.values()) {
    if (jb.dimId === dimId && jb.listeners.has(playerId)) return true;
  }
  return false;
}

function stopJukeboxSession(key, notifyReason = null) {
  const jb = jukeboxSessions.get(key);
  if (!jb) return false;
  jukeboxSessions.delete(key);

  const center = { x: jb.x + 0.5, y: jb.y + 0.5, z: jb.z + 0.5 };
  const targetPlayers = new Map();

  for (const pid of jb.listeners) {
    try {
      const p = world.getEntity(pid);
      if (p && p.isValid()) targetPlayers.set(pid, p);
    } catch (e) {}
  }

  for (const p of world.getAllPlayers()) {
    if (!p || !p.isValid() || p.dimension.id !== jb.dimId) continue;
    if (!isPlayerListeningToAnyOtherJukebox(p.id, jb.dimId)) {
      targetPlayers.set(p.id, p);
    }
  }

  for (const [pid, p] of targetPlayers.entries()) {
    stopRawPartyAudio(p);
    if (notifyReason && (pid === jb.ownerId || (p.dimension.id === jb.dimId && distSq3D(p.location, center) <= 900))) {
      p.sendMessage(notifyReason);
    }
  }
  return true;
}

function startOrUpdateJukebox(player, dimId, x, y, z, trackIdx, mode, volumeOverride = null, isTrackAdvance = false, pool = "tracks") {
  try {
    if (!player || !player.isValid()) return;
    const key = makeJukeboxKey(dimId, x, y, z);
    const oldJb = jukeboxSessions.get(key);

    if (!isTrackAdvance) {
      const nearby = findOtherJukeboxNearby(dimId, x, y, z, key);
      if (nearby) {
        player.sendMessage(
          `§c[TOCADISCOS] Ya hay un Tocadiscos activo cerca (${nearby.x}, ${nearby.y}, ${nearby.z}). Detenlo primero o alejate 35 bloques.`
        );
        return;
      }

      const prevOwnedKey = findJukeboxOwnedBy(player.id, key);
      if (prevOwnedKey) {
        stopJukeboxSession(prevOwnedKey, "§7[TOCADISCOS] El anfitrion cambio de tocadiscos. Musica detenida.");
      }

      if (hostSessions.has(player.id)) {
        stopHostSession(player.id, null);
      } else if (listenerToHost.has(player.id)) {
        detachListener(player.id, true, true);
      }
    }

    const activePool = isTrackAdvance && oldJb ? (oldJb.pool || "tracks") : (pool === "mixes" ? "mixes" : "tracks");
    const list = getJukeboxPoolList(activePool);
    const safeIdx = ((trackIdx % list.length) + list.length) % list.length;
    const track = list[safeIdx];
    const volume = volumeOverride !== null ? volumeOverride : (oldJb ? oldJb.volume : getVolume(player));
    const mutedBySelf = isTrackAdvance && oldJb ? oldJb.mutedBySelf : new Set();

    const jb = {
      key,
      dimId,
      x,
      y,
      z,
      ownerId: isTrackAdvance && oldJb ? oldJb.ownerId : player.id,
      ownerName: isTrackAdvance && oldJb ? oldJb.ownerName : player.name,
      trackIdx: safeIdx,
      pool: activePool,
      mode,
      volume,
      endsAt: Date.now() + (track.durationSec + 2) * 1000,
      listeners: new Set(),
      mutedBySelf
    };
    jukeboxSessions.set(key, jb);

    const cx = x + 0.5;
    const cy = y + 0.5;
    const cz = z + 0.5;
    const center = { x: cx, y: cy, z: cz };

    for (const p of world.getAllPlayers()) {
      if (!p || !p.isValid() || p.dimension.id !== dimId) continue;
      if (mutedBySelf.has(p.id) || listenerToHost.has(p.id)) continue;

      jb.listeners.add(p.id);
      startRawPartyAudio(p, track, cx, cy, cz, volume);

      if (!isTrackAdvance) {
        if (p.id === jb.ownerId) {
          p.sendMessage(
            `§d[TOCADISCOS 3D] §fSonando: §e${track.title} §7(${getModeLabel(mode)} | Radio 25m sincronizado)`
          );
        } else if (distSq3D(p.location, center) <= JUKEBOX_NOTIFY_RADIUS_SQ) {
          p.sendMessage(
            `§d[TOCADISCOS 3D] §e${jb.ownerName} §fpuso: §a${track.title} §7(acercate o alejate)`
          );
        }
      }
    }
  } catch (e) {}
}

export function handleJukeboxClockInteract(event, isAdmin, canOperate = true, hooks = null) {
  try {
    const { block, player, itemStack } = event;
    if (!block || !player || !itemStack) return false;
    if (block.typeId !== "minecraft:jukebox" || itemStack.typeId !== "minecraft:clock") return false;
    if (player.isSneaking) return false;

    suppressClockMenu(player.id, 15);
    event.cancel = true;

    const nowTick = system.currentTick;
    if (event.isFirstEvent === false || nowTick - (jukeboxInteractCooldown.get(player.id) || 0) < 15) {
      return true;
    }
    jukeboxInteractCooldown.set(player.id, nowTick);

    const dimId = player.dimension.id;
    const x = Math.floor(block.location.x);
    const y = Math.floor(block.location.y);
    const z = Math.floor(block.location.z);

    system.run(() => {
      openJukeboxMenu(player, dimId, x, y, z, isAdmin, canOperate, hooks);
    });
    return true;
  } catch (e) {
    return false;
  }
}

// ============================================================
// LIFECYCLE LOOP & EVENTS
// ============================================================

export function initMusic() {
  world.afterEvents.playerLeave.subscribe((event) => {
    const pid = event.playerId;
    suppressClockUntilTick.delete(pid);
    jukeboxInteractCooldown.delete(pid);
    clockAudioGen.delete(pid);
    partyAudioGen.delete(pid);

    if (hostSessions.has(pid)) {
      stopHostSession(pid, "§7[ROCKOLA] El anfitrion salio. Musica detenida.");
    } else if (listenerToHost.has(pid)) {
      detachListener(pid, false, false);
    }

    const ownedKey = findJukeboxOwnedBy(pid);
    if (ownedKey) {
      stopJukeboxSession(ownedKey, "§7[TOCADISCOS] El anfitrion salio. Musica detenida.");
    }
    for (const jb of jukeboxSessions.values()) {
      jb.listeners.delete(pid);
    }
  });

  if (world.afterEvents.playerBreakBlock) {
    world.afterEvents.playerBreakBlock.subscribe((event) => {
      try {
        if (event.brokenBlockPermutation?.type?.id !== "minecraft:jukebox") return;
        const dimId = event.dimension.id;
        const bx = Math.floor(event.block.location.x);
        const by = Math.floor(event.block.location.y);
        const bz = Math.floor(event.block.location.z);
        const key = makeJukeboxKey(dimId, bx, by, bz);
        if (jukeboxSessions.has(key)) {
          stopJukeboxSession(key, "§7[TOCADISCOS] El tocadiscos fue roto. Musica detenida.");
        }
      } catch (e) {}
    });
  }

  // 1-second loop: enforce Device 25m radius, Jukebox particles/integrity & advance playlists
  system.runInterval(() => {
    if (hostSessions.size === 0 && jukeboxSessions.size === 0) return;
    const now = Date.now();

    for (const [hostId, session] of [...hostSessions.entries()]) {
      const host = world.getEntity(hostId);
      if (!host || !host.isValid()) {
        stopHostSession(hostId, "§7[ROCKOLA] El anfitrion salio. Musica detenida.");
        continue;
      }

      if (session.scope === "device") {
        const hostDimId = host.dimension.id;
        const hostLoc = host.location;
        for (const pid of [...session.listeners]) {
          if (pid === hostId) continue;
          const p = world.getEntity(pid);
          if (!p || !p.isValid()) {
            session.listeners.delete(pid);
            if (listenerToHost.get(pid) === hostId) listenerToHost.delete(pid);
            continue;
          }
          if (p.dimension.id !== hostDimId || distSq3D(p.location, hostLoc) > DEVICE_EXIT_RADIUS_SQ) {
            detachListener(pid, true, false);
            p.sendMessage("§7[DISPOSITIVO] Te alejaste mas de 25 bloques. Musica detenida.");
          }
        }
        if (session.endsAt - now > 5000) {
          for (const p of world.getAllPlayers()) {
            if (!p || !p.isValid() || p.id === hostId || p.dimension.id !== hostDimId) continue;
            if (
              session.listeners.has(p.id) ||
              session.mutedBySelf.has(p.id) ||
              hostSessions.has(p.id) ||
              listenerToHost.has(p.id)
            ) {
              continue;
            }
            if (distSq3D(p.location, hostLoc) <= DEVICE_RADIUS_SQ) {
              session.listeners.add(p.id);
              listenerToHost.set(p.id, hostId);
              startRawClockAudio(p, VILLA_TRACKS[session.trackIdx], session.volume);
              p.sendMessage(
                `§d[DISPOSITIVO] §fEntraste al radio de §e${session.hostName}§f: §a${VILLA_TRACKS[session.trackIdx].title}`
              );
            }
          }
        }
      }

      if (now >= session.endsAt) {
        if (session.mode === "order" || session.mode === "shuffle") {
          const nextIdx = pickNextIdx(session.trackIdx, session.mode);
          startOrUpdateSession(host, nextIdx, session.mode, session.scope, session.volume, true);
        } else if (session.mode === "loop") {
          startOrUpdateSession(host, session.trackIdx, "loop", session.scope, session.volume, true);
        } else {
          stopHostSession(hostId, null);
        }
      }
    }

    for (const [key, jb] of [...jukeboxSessions.entries()]) {
      let dim;
      try {
        dim = world.getDimension(jb.dimId);
      } catch (e) {
        continue;
      }

      try {
        const blk = dim.getBlock({ x: jb.x, y: jb.y, z: jb.z });
        if (blk && blk.typeId !== "minecraft:jukebox") {
          stopJukeboxSession(key, "§7[TOCADISCOS] El tocadiscos fue removido. Musica detenida.");
          continue;
        }
      } catch (e) {
        // Chunk unloaded; keep session alive safely
      }

      try {
        dim.spawnParticle("minecraft:note_particle", { x: jb.x + 0.5, y: jb.y + 1.2, z: jb.z + 0.5 });
      } catch (e) {}

      if (now >= jb.endsAt) {
        const owner = world.getEntity(jb.ownerId);
        if (!owner || !owner.isValid()) {
          stopJukeboxSession(key, "§7[TOCADISCOS] El anfitrion salio. Musica detenida.");
          continue;
        }
        if (jb.mode === "order" || jb.mode === "shuffle") {
          const poolList = getJukeboxPoolList(jb.pool);
          const nextIdx = pickNextIdx(jb.trackIdx, jb.mode, poolList.length);
          startOrUpdateJukebox(owner, jb.dimId, jb.x, jb.y, jb.z, nextIdx, jb.mode, jb.volume, true, jb.pool);
        } else if (jb.mode === "loop") {
          startOrUpdateJukebox(owner, jb.dimId, jb.x, jb.y, jb.z, jb.trackIdx, "loop", jb.volume, true, jb.pool);
        } else {
          stopJukeboxSession(key, null);
        }
      }
    }
  }, 20);
}

// ============================================================
// CLOCK MENU (STEREO: SELF / DEVICE / GLOBAL)
// ============================================================

export function openMusicMenu(player, isAdmin, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const mySession = hostSessions.get(player.id);
    const listeningHostId = !mySession ? listenerToHost.get(player.id) : null;
    const listeningSession = listeningHostId ? hostSessions.get(listeningHostId) : null;
    const volInfo = VOL_LEVELS[getVolIdx(player)];

    let body = "";
    if (mySession) {
      const listenerInfo =
        mySession.scope === "self" ? "" : ` §7| Oyentes: §f${mySession.listeners.size}`;
      body =
        `§aSonando: §e${VILLA_TRACKS[mySession.trackIdx].title}\n` +
        `§7Modo: §f${getModeLabel(mySession.mode)} §7| Alcance: §f${getScopeLabel(mySession.scope)}${listenerInfo}\n` +
        `§7Volumen: §f${volInfo.label}\n`;
    } else if (listeningSession) {
      body =
        `§aEscuchando (de §e${listeningSession.hostName}§a): §f${VILLA_TRACKS[listeningSession.trackIdx].title}\n` +
        `§7Alcance: §f${getScopeLabel(listeningSession.scope)} §7| Tu volumen: §f${volInfo.label}\n`;
    } else {
      body = `§7Estado: §fSilencio\n§7Volumen guardado: §f${volInfo.label}\n`;
    }
    body +=
      `\n§7Puedes cambiar el Reloj de la mano y la musica seguira sonando.\n` +
      `§7Tip: Toca un §eTocadiscos §7con el Reloj para §dModo Fiesta 3D §7en tu casa.`;

    const form = new ActionFormData();
    form.title("§d[ROCKOLA / MUSICA]§r");
    form.body(body);

    const actions = [];
    form.button(`§a[Playlist en Orden (1 -> ${VILLA_TRACKS.length})]`, "textures/items/record_cat");
    actions.push("order");
    form.button("§b[Playlist Aleatoria (Shuffle)]", "textures/items/record_mellohi");
    actions.push("shuffle");
    form.button("§e[Elegir 1 Cancion (Lista)]", "textures/items/record_chirp");
    actions.push("list");
    if (mySession) {
      form.button("§6[Siguiente Cancion]", "textures/items/arrow");
      actions.push("next");
      form.button("§c[Detener Musica]", "textures/blocks/barrier");
      actions.push("stop");
    } else if (listeningSession) {
      form.button("§c[Silenciar Musica]", "textures/blocks/barrier");
      actions.push("mute");
    }
    form.button(`§d[Volumen: ${volInfo.label}]`, "textures/items/redstone_dust");
    actions.push("volume");
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
    actions.push("back");

    const back = () => openMusicMenu(player, isAdmin, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];

      if (act === "order") {
        openScopePickerMenu(player, isAdmin, "order", 0, goBack, back);
      } else if (act === "shuffle") {
        const startIdx = Math.floor(Math.random() * VILLA_TRACKS.length);
        openScopePickerMenu(player, isAdmin, "shuffle", startIdx, goBack, back);
      } else if (act === "list") {
        openTrackListMenu(player, isAdmin, goBack, back);
      } else if (act === "next") {
        if (mySession) {
          const nextMode =
            mySession.mode === "single" || mySession.mode === "loop" ? "order" : mySession.mode;
          const nextIdx = pickNextIdx(mySession.trackIdx, nextMode);
          startOrUpdateSession(player, nextIdx, nextMode, mySession.scope, mySession.volume, true);
        }
        back();
      } else if (act === "stop" || act === "mute") {
        stopPlayerMusic(player, false);
        back();
      } else if (act === "volume") {
        const nextVolIdx = (getVolIdx(player) + 1) % VOL_LEVELS.length;
        try { player.setDynamicProperty(VOL_PROP, nextVolIdx); } catch (e) {}
        const newVol = VOL_LEVELS[nextVolIdx];
        if (mySession) {
          startOrUpdateSession(player, mySession.trackIdx, mySession.mode, mySession.scope, newVol.value, true);
        }
        player.sendMessage(`§d[ROCKOLA] §fVolumen ajustado a: §e${newVol.label}`);
        back();
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}

function openTrackListMenu(player, isAdmin, rootGoBack, goBack) {
  const form = new ActionFormData();
  form.title("§e[LISTA DE CANCIONES]§r");
  form.body("§fElige la cancion que deseas reproducir:");
  for (const t of VILLA_TRACKS) {
    form.button(`§f${t.title} §7(${formatDuration(t.durationSec)})`, "textures/items/record_cat");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openTrackListMenu(player, isAdmin, rootGoBack, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection < VILLA_TRACKS.length) {
      openSingleOrLoopMenu(player, res.selection, isAdmin, rootGoBack, back);
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}

function openSingleOrLoopMenu(player, trackIdx, isAdmin, rootGoBack, goBack) {
  const track = VILLA_TRACKS[trackIdx];
  const form = new ActionFormData();
  form.title("§d[MODO DE CANCION]§r");
  form.body(`§e${track.title}\n§7Duracion: ${formatDuration(track.durationSec)}\n\n§fElige como reproducirla:`);
  form.button("§a[Reproducir 1 Vez]", "textures/items/record_cat");
  form.button("§b[Repetir en Bucle]", "textures/items/record_mellohi");
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openSingleOrLoopMenu(player, trackIdx, isAdmin, rootGoBack, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) {
      openScopePickerMenu(player, isAdmin, "single", trackIdx, rootGoBack, back);
    } else if (res.selection === 1) {
      openScopePickerMenu(player, isAdmin, "loop", trackIdx, rootGoBack, back);
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}

function openScopePickerMenu(player, isAdmin, mode, trackIdx, rootGoBack, goBack) {
  const form = new ActionFormData();
  form.title("§d[QUIEN ESCUCHA LA MUSICA?]§r");

  let header = `§7Modo: §e${getModeLabel(mode)}\n`;
  if (mode === "single" || mode === "loop") {
    header += `§7Cancion: §f${VILLA_TRACKS[trackIdx].title}\n`;
  }
  form.body(
    header +
    `\n§fElige quien escuchara la musica en Estereo.\n` +
    `§7Para §dFiesta 3D §7con proximidad suave, toca un §eTocadiscos §7con el Reloj.`
  );

  const actions = [];
  form.button("§a[Solo para mi]", "textures/items/record_cat");
  actions.push("self");
  form.button("§e[Modo Dispositivo (Portatil 25m)]", "textures/items/fireworks");
  actions.push("device");
  if (isAdmin) {
    form.button("§6[Todo el Servidor (Admin)]", "textures/items/nether_star");
    actions.push("global");
  }
  form.button("§7[Volver]", "textures/items/arrow");
  actions.push("back");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    const act = actions[res.selection];

    if (act === "self" || act === "device" || (act === "global" && isAdmin)) {
      startOrUpdateSession(player, trackIdx, mode, act);
      openMusicMenu(player, isAdmin, rootGoBack);
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}

// ============================================================
// JUKEBOX MENU (3D PROXIMITY PARTY IN HOUSE)
// ============================================================

function openJukeboxMenu(player, dimId, x, y, z, isAdmin, canOperate = true, hooks = null) {
  try {
    if (!player || !player.isValid()) return;
    const key = makeJukeboxKey(dimId, x, y, z);
    const jb = jukeboxSessions.get(key);
    const volInfo = VOL_LEVELS[getVolIdx(player)];
    const isOwner = Boolean(jb && jb.ownerId === player.id);
    const curPool = jb ? getJukeboxPoolList(jb.pool) : VILLA_TRACKS;
    const curTitle = jb ? (curPool[jb.trackIdx]?.title || "Musica") : "";

    const form = new ActionFormData();
    form.title("§d[TOCADISCOS 3D - FIESTA]§r");

    const actions = [];

    if (jb && !isOwner && !isAdmin) {
      form.body(
        `§7Ubicacion: §f${x}, ${y}, ${z}\n` +
        `§aSonando: §e${curTitle}\n` +
        `§7Modo: §f${getModeLabel(jb.mode)} §7| Anfitrion: §e${jb.ownerName}\n\n` +
        `§7Audio 3D con proximidad suave (25 bloques), sincronizado en vivo.`
      );
      form.button("§c[Silenciar este Tocadiscos]", "textures/blocks/barrier");
      actions.push("mute_jb");
      if (hooks && typeof hooks.onOpenClock === "function") {
        form.button("§6[Abrir Menu del Reloj]", "textures/items/arrow");
        actions.push("open_clock");
      }
      form.button("§c[Cerrar]", "textures/blocks/barrier");
      actions.push("close");
    } else if (!canOperate) {
      form.body(
        `§7Ubicacion: §f${x}, ${y}, ${z}\n\n` +
        `§cEste Tocadiscos esta dentro de una parcela protegida.`
      );
      if (jb) {
        form.button("§c[Silenciar este Tocadiscos]", "textures/blocks/barrier");
        actions.push("mute_jb");
      }
      if (hooks && typeof hooks.onOpenClock === "function") {
        form.button("§6[Abrir Menu del Reloj]", "textures/items/arrow");
        actions.push("open_clock");
      }
      form.button("§c[Cerrar]", "textures/blocks/barrier");
      actions.push("close");
    } else {
      let body = `§7Ubicacion: §f${x}, ${y}, ${z}\n`;
      if (jb) {
        body +=
          `§aSonando: §e${curTitle}\n` +
          `§7Modo: §f${getModeLabel(jb.mode)} §7| Anfitrion: §e${jb.ownerName}\n` +
          `§7Volumen: §f${Math.round(jb.volume * 100)}%\n`;
      } else {
        body += `§7Estado: §fEn silencio\n§7Volumen: §f${volInfo.label}\n`;
      }
      body += `\n§7Audio 3D con proximidad suave (25 bloques). Quien se acerque entra justo donde va la cancion.\n§8(Tip: agachate + Reloj para abrir siempre el menu principal.)`;
      form.body(body);

      form.button(`§a[Playlist en Orden (1 -> ${VILLA_TRACKS.length})]`, "textures/items/record_cat");
      actions.push("order");
      form.button("§b[Playlist Aleatoria (Shuffle)]", "textures/items/record_mellohi");
      actions.push("shuffle");
      form.button("§e[Elegir 1 Cancion (Lista)]", "textures/items/record_chirp");
      actions.push("list");
      if (jb) {
        form.button("§6[Siguiente Cancion]", "textures/items/arrow");
        actions.push("next");
        form.button("§c[Detener Tocadiscos]", "textures/blocks/barrier");
        actions.push("stop");
      }
      form.button(`§d[Volumen: ${volInfo.label}]`, "textures/items/redstone_dust");
      actions.push("volume");
      if (isAdmin && hooks && typeof hooks.onBindDisco === "function") {
        form.button("§d[Admin: Fijar como Tocadiscos Disco]", "textures/items/fireworks");
        actions.push("bind_disco");
      }
      if (hooks && typeof hooks.onOpenClock === "function") {
        form.button("§6[Abrir Menu del Reloj]", "textures/items/arrow");
        actions.push("open_clock");
      }
      form.button("§c[Cerrar]", "textures/blocks/barrier");
      actions.push("close");
    }

    const back = () => openJukeboxMenu(player, dimId, x, y, z, isAdmin, canOperate, hooks);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];

      if (act === "order") {
        startOrUpdateJukebox(player, dimId, x, y, z, 0, "order");
        back();
      } else if (act === "shuffle") {
        const startIdx = Math.floor(Math.random() * VILLA_TRACKS.length);
        startOrUpdateJukebox(player, dimId, x, y, z, startIdx, "shuffle");
        back();
      } else if (act === "list") {
        openJukeboxTrackListMenu(player, dimId, x, y, z, isAdmin, canOperate, back, hooks);
      } else if (act === "next" && jb) {
        const nextMode = jb.mode === "single" || jb.mode === "loop" ? "order" : jb.mode;
        const nextIdx = pickNextIdx(jb.trackIdx, nextMode, curPool.length);
        startOrUpdateJukebox(player, dimId, x, y, z, nextIdx, nextMode, jb.volume, true, jb.pool);
        back();
      } else if (act === "stop" && jb) {
        stopJukeboxSession(key, `§7[TOCADISCOS] ${player.name} detuvo la musica.`);
        player.sendMessage("§7[TOCADISCOS] Musica detenida.");
        back();
      } else if (act === "mute_jb" && jb) {
        jb.mutedBySelf.add(player.id);
        jb.listeners.delete(player.id);
        stopRawPartyAudio(player);
        player.sendMessage("§7[TOCADISCOS] Silenciaste este tocadiscos en tu dispositivo.");
      } else if (act === "volume") {
        const nextVolIdx = (getVolIdx(player) + 1) % VOL_LEVELS.length;
        try { player.setDynamicProperty(VOL_PROP, nextVolIdx); } catch (e) {}
        const newVol = VOL_LEVELS[nextVolIdx];
        if (jb) {
          startOrUpdateJukebox(player, dimId, x, y, z, jb.trackIdx, jb.mode, newVol.value, true, jb.pool);
        }
        player.sendMessage(`§d[TOCADISCOS] §fVolumen ajustado a: §e${newVol.label}`);
        back();
      } else if (act === "bind_disco" && isAdmin && hooks && typeof hooks.onBindDisco === "function") {
        hooks.onBindDisco(player, dimId, x, y, z);
        back();
      } else if (act === "open_clock" && hooks && typeof hooks.onOpenClock === "function") {
        hooks.onOpenClock(player);
      }
    });
  } catch (e) {}
}

function openJukeboxTrackListMenu(player, dimId, x, y, z, isAdmin, canOperate, goBack, hooks = null) {
  const form = new ActionFormData();
  form.title("§e[CANCIONES TOCADISCOS 3D]§r");
  form.body("§fElige la cancion para el Tocadiscos:");
  for (const t of VILLA_TRACKS) {
    form.button(`§f${t.title} §7(${formatDuration(t.durationSec)})`, "textures/items/record_cat");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openJukeboxTrackListMenu(player, dimId, x, y, z, isAdmin, canOperate, goBack, hooks);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection < VILLA_TRACKS.length) {
      openJukeboxSingleOrLoopMenu(player, dimId, x, y, z, res.selection, isAdmin, canOperate, back, hooks);
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}

function openJukeboxSingleOrLoopMenu(player, dimId, x, y, z, trackIdx, isAdmin, canOperate, goBack, hooks = null) {
  const track = VILLA_TRACKS[trackIdx];
  const form = new ActionFormData();
  form.title("§d[MODO TOCADISCOS 3D]§r");
  form.body(`§e${track.title}\n§7Duracion: ${formatDuration(track.durationSec)}\n\n§fElige como reproducirla:`);
  form.button("§a[Reproducir 1 Vez]", "textures/items/record_cat");
  form.button("§b[Repetir en Bucle]", "textures/items/record_mellohi");
  form.button("§7[Volver]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) {
      startOrUpdateJukebox(player, dimId, x, y, z, trackIdx, "single");
      openJukeboxMenu(player, dimId, x, y, z, isAdmin, canOperate, hooks);
    } else if (res.selection === 1) {
      startOrUpdateJukebox(player, dimId, x, y, z, trackIdx, "loop");
      openJukeboxMenu(player, dimId, x, y, z, isAdmin, canOperate, hooks);
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}

// ============================================================
// EXTERNAL HOOKS FOR DISCOTECA (NPC DJ & CLUB MANAGER)
// ============================================================

export function startJukeboxExternal(actorPlayer, dimId, x, y, z, trackIdx, mode = "order", pool = "tracks") {
  startOrUpdateJukebox(actorPlayer, dimId, x, y, z, trackIdx, mode, null, false, pool);
}

export function stopJukeboxExternal(actorPlayer, dimId, x, y, z) {
  const key = makeJukeboxKey(dimId, x, y, z);
  return stopJukeboxSession(
    key,
    `§7[DISCOTECA] ${actorPlayer?.name || "El DJ"} detuvo la musica.`
  );
}

export function getJukeboxStateAt(dimId, x, y, z) {
  const key = makeJukeboxKey(dimId, x, y, z);
  const jb = jukeboxSessions.get(key);
  if (!jb) return null;
  const list = getJukeboxPoolList(jb.pool);
  return {
    trackIdx: jb.trackIdx,
    pool: jb.pool || "tracks",
    title: list[jb.trackIdx]?.title || "Musica",
    mode: jb.mode,
    ownerName: jb.ownerName
  };
}

export function stopRawPartyAudioForPlayer(player) {
  stopRawPartyAudio(player);
}
