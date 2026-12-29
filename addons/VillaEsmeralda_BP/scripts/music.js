import { world, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - ROCKOLA / MUSICA DEL RELOJ
// 6 custom OGG tracks streamed from VillaEsmeralda_RP (v1.0.3).
// Host-managed sessions with strict per-player /playsound @s &
// /stopsound @s isolation, scope picker for ALL modes (self,
// party 25m with auto-cutoff, global admin), and synchronized stop.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

export const VILLA_TRACKS = [
  { id: "villa.track_1", title: "ANGEL DIOR - Piropi", durationSec: 191 },
  { id: "villa.track_2", title: "Barbas & Omar Camacho - Donde estas", durationSec: 160 },
  { id: "villa.track_3", title: "Anuel AA - Sexo Nama", durationSec: 291 },
  { id: "villa.track_4", title: "Jay Wheeler - Pacto", durationSec: 285 },
  { id: "villa.track_5", title: "Bad Bunny - EoO", durationSec: 205 },
  { id: "villa.track_6", title: "Fuerza Regida - INMORTAL", durationSec: 138 }
];

const VOL_LEVELS = [
  { value: 0.35, label: "Suave (35%)" },
  { value: 0.7, label: "Normal (70%)" },
  { value: 1.0, label: "Fuerte (100%)" }
];
const VOL_PROP = "villa_music_vol_idx";

const PARTY_RADIUS = 25;
const PARTY_RADIUS_SQ = PARTY_RADIUS * PARTY_RADIUS; // 625
const PARTY_EXIT_RADIUS_SQ = 729; // 27^2 (2 blocks hysteresis)

// hostId -> { hostId, hostName, trackIdx, mode, scope, volume, endsAt, listeners: Set<string>, mutedBySelf: Set<string> }
const hostSessions = new Map();
// listenerId -> hostId
const listenerToHost = new Map();
// playerId -> generation counter (prevents stale 2-tick playsound after stop/skip)
const audioGen = new Map();

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? "0" : ""}${rem}`;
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
  if (scope === "party") return "Modo Fiesta (25 bloques)";
  if (scope === "global") return "Todo el Servidor";
  return "Solo para mi";
}

function pickNextIdx(currentIdx, mode) {
  if (mode === "shuffle") {
    if (VILLA_TRACKS.length <= 1) return 0;
    let next = Math.floor(Math.random() * VILLA_TRACKS.length);
    if (next === currentIdx) {
      next = (next + 1 + Math.floor(Math.random() * (VILLA_TRACKS.length - 1))) % VILLA_TRACKS.length;
    }
    return next;
  }
  return (currentIdx + 1) % VILLA_TRACKS.length;
}

function escapeSelectorName(name) {
  return String(name || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function stopRawAudio(player) {
  try {
    if (!player || !player.isValid()) return;
    audioGen.set(player.id, (audioGen.get(player.id) || 0) + 1);
    const safeName = escapeSelectorName(player.name);
    const dim = player.dimension;
    for (const t of VILLA_TRACKS) {
      dim.runCommandAsync(`stopsound @a[name="${safeName}"] ${t.id}`).catch(() => {});
    }
  } catch (e) {}
}

function startRawAudio(player, track, volume) {
  try {
    if (!player || !player.isValid() || !track) return;
    stopRawAudio(player);
    const myGen = audioGen.get(player.id) || 0;
    system.runTimeout(() => {
      try {
        if (!player || !player.isValid()) return;
        if ((audioGen.get(player.id) || 0) !== myGen) return;
        const safeName = escapeSelectorName(player.name);
        const loc = player.location;
        const x = Math.floor(loc.x);
        const y = Math.floor(loc.y);
        const z = Math.floor(loc.z);
        player.dimension
          .runCommandAsync(`playsound ${track.id} @a[name="${safeName}"] ${x} ${y} ${z} ${volume} 1.0 ${volume}`)
          .catch((err) => {
            console.warn(`[ROCKOLA] playsound fallback para ${player.name}: ${err}`);
            try { player.playSound(track.id, { volume }); } catch (_) {}
          });
      } catch (e) {}
    }, 2);
  } catch (e) {}
}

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
      if (p && p.isValid()) stopRawAudio(p);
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
        stopRawAudio(p);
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

    if (scope === "party") {
      if (p.dimension.id !== hostDimId) continue;
      const dx = p.location.x - hostLoc.x;
      const dy = p.location.y - hostLoc.y;
      const dz = p.location.z - hostLoc.z;
      if (dx * dx + dy * dy + dz * dz <= PARTY_RADIUS_SQ) {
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
      startRawAudio(p, track, volume);
    }

    if (scope === "self") {
      host.sendMessage(`§d[ROCKOLA] §fSonando solo para ti: §e${track.title} §7(${getModeLabel(mode)})`);
    } else if (scope === "party") {
      const otherNames = targets.filter((p) => p.id !== host.id).map((p) => p.name);
      for (const p of targets) {
        if (p.id !== host.id) {
          p.sendMessage(`§d[MODO FIESTA] §e${host.name} §fpuso: §a${track.title} §7(radio 25 bloques)`);
        }
      }
      if (otherNames.length > 0) {
        host.sendMessage(
          `§d[MODO FIESTA] §fSonando: §e${track.title} §7(${getModeLabel(mode)} | Contigo y: ${otherNames.join(", ")})`
        );
      } else {
        host.sendMessage(
          `§d[MODO FIESTA] §fSonando: §e${track.title} §7(${getModeLabel(mode)} | Esperando jugadores a 25 bloques)`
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
      stopRawAudio(player);
      if (!silent) {
        player.sendMessage("§7[ROCKOLA] Musica detenida en tu dispositivo.");
      }
    }
  } catch (e) {}
}

export function initMusic() {
  world.afterEvents.playerLeave.subscribe((event) => {
    audioGen.delete(event.playerId);
    if (hostSessions.has(event.playerId)) {
      stopHostSession(event.playerId, "§7[ROCKOLA] El anfitrion salio. Musica detenida.");
    } else if (listenerToHost.has(event.playerId)) {
      detachListener(event.playerId, false, false);
    }
  });

  // 1-second loop: enforce 25m Party cutoff & advance playlists / loops
  system.runInterval(() => {
    if (hostSessions.size === 0) return;
    const now = Date.now();

    for (const [hostId, session] of [...hostSessions.entries()]) {
      const host = world.getEntity(hostId);
      if (!host || !host.isValid()) {
        stopHostSession(hostId, "§7[ROCKOLA] El anfitrion salio. Musica detenida.");
        continue;
      }

      if (session.scope === "party") {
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
          const dx = p.location.x - hostLoc.x;
          const dy = p.location.y - hostLoc.y;
          const dz = p.location.z - hostLoc.z;
          if (p.dimension.id !== hostDimId || dx * dx + dy * dy + dz * dz > PARTY_EXIT_RADIUS_SQ) {
            detachListener(pid, true, false);
            p.sendMessage("§7[MODO FIESTA] Te alejaste mas de 25 bloques. Musica detenida.");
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
            const dx = p.location.x - hostLoc.x;
            const dy = p.location.y - hostLoc.y;
            const dz = p.location.z - hostLoc.z;
            if (dx * dx + dy * dy + dz * dz <= PARTY_RADIUS_SQ) {
              session.listeners.add(p.id);
              listenerToHost.set(p.id, hostId);
              startRawAudio(p, VILLA_TRACKS[session.trackIdx], session.volume);
              p.sendMessage(
                `§d[MODO FIESTA] §fEntraste al radio de §e${session.hostName}§f: §a${VILLA_TRACKS[session.trackIdx].title}`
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
  }, 20);
}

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
    body += `\n§7Puedes cambiar el Reloj de la mano y la musica seguira sonando.`;

    const form = new ActionFormData();
    form.title("§d[ROCKOLA / MUSICA]§r");
    form.body(body);

    const actions = [];
    form.button("§a[Playlist en Orden (1 -> 6)]", "textures/items/record_cat");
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
    `\n§fElige quien escuchara la musica.\n` +
    `§7Cuando la detengas, se apagara para todos los que la estaban escuchando.`
  );

  const actions = [];
  form.button("§a[Solo para mi]", "textures/items/record_cat");
  actions.push("self");
  form.button("§e[Modo Fiesta (25 bloques)]", "textures/items/fireworks");
  actions.push("party");
  if (isAdmin) {
    form.button("§6[Todo el Servidor (Admin)]", "textures/items/nether_star");
    actions.push("global");
  }
  form.button("§7[Volver]", "textures/items/arrow");
  actions.push("back");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    const act = actions[res.selection];

    if (act === "self" || act === "party" || (act === "global" && isAdmin)) {
      startOrUpdateSession(player, trackIdx, mode, act);
      openMusicMenu(player, isAdmin, rootGoBack);
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}
