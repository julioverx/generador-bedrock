import { world, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - ROCKOLA / MUSICA DEL RELOJ
// 6 custom OGG tracks streamed from VillaEsmeralda_RP (v1.0.3).
// Supports single, loop, ordered playlist, shuffle, party (25m)
// and admin server-wide playback. Keeps playing after switching items.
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

// playerId -> { trackIdx, mode: "single"|"loop"|"order"|"shuffle", volume, endsAt }
const playerMusicState = new Map();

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

function playTrackForPlayer(player, trackIdx, mode, volumeOverride = null, silent = false) {
  try {
    if (!player || !player.isValid()) return;
    const safeIdx = ((trackIdx % VILLA_TRACKS.length) + VILLA_TRACKS.length) % VILLA_TRACKS.length;
    const track = VILLA_TRACKS[safeIdx];
    const volume = volumeOverride !== null ? volumeOverride : getVolume(player);

    try {
      player.playMusic(track.id, { volume, fade: 0.5, loop: mode === "loop" });
    } catch (e) {
      try { player.playSound(track.id, { volume }); } catch (_) {}
    }

    playerMusicState.set(player.id, {
      trackIdx: safeIdx,
      mode,
      volume,
      endsAt: Date.now() + (track.durationSec + 2) * 1000
    });

    if (!silent) {
      player.sendMessage(`§d[ROCKOLA] §fSonando ahora: §e${track.title} §7(${getModeLabel(mode)})`);
    }
  } catch (e) {}
}

export function stopPlayerMusic(player, silent = false) {
  try {
    if (!player || !player.isValid()) return;
    playerMusicState.delete(player.id);
    try { player.stopMusic(); } catch (e) {}
    if (!silent) {
      player.sendMessage("§7[ROCKOLA] Musica detenida.");
    }
  } catch (e) {}
}

export function initMusic() {
  world.afterEvents.playerLeave.subscribe((event) => {
    playerMusicState.delete(event.playerId);
  });

  // Lightweight 1-second check to advance playlists cleanly
  system.runInterval(() => {
    if (playerMusicState.size === 0) return;
    const now = Date.now();
    for (const [playerId, state] of playerMusicState.entries()) {
      if (state.mode === "loop") continue;
      if (now < state.endsAt) continue;

      const player = world.getEntity(playerId);
      if (!player || !player.isValid()) {
        playerMusicState.delete(playerId);
        continue;
      }

      if (state.mode === "order" || state.mode === "shuffle") {
        const nextIdx = pickNextIdx(state.trackIdx, state.mode);
        playTrackForPlayer(player, nextIdx, state.mode, state.volume, false);
      } else {
        playerMusicState.delete(playerId);
      }
    }
  }, 20);
}

export function openMusicMenu(player, isAdmin, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const state = playerMusicState.get(player.id);
    const volInfo = VOL_LEVELS[getVolIdx(player)];

    let body = state
      ? `§aSonando: §e${VILLA_TRACKS[state.trackIdx].title}\n§7Modo: §f${getModeLabel(state.mode)} §7| Volumen: §f${volInfo.label}\n`
      : `§7Estado: §fSilencio\n§7Volumen guardado: §f${volInfo.label}\n`;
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
    if (state) {
      form.button("§6[Siguiente Cancion]", "textures/items/arrow");
      actions.push("next");
      form.button("§c[Detener Musica]", "textures/blocks/barrier");
      actions.push("stop");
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
        playTrackForPlayer(player, 0, "order");
        back();
      } else if (act === "shuffle") {
        const startIdx = Math.floor(Math.random() * VILLA_TRACKS.length);
        playTrackForPlayer(player, startIdx, "shuffle");
        back();
      } else if (act === "list") {
        openTrackListMenu(player, isAdmin, back);
      } else if (act === "next") {
        if (state) {
          const mode = state.mode === "single" || state.mode === "loop" ? "order" : state.mode;
          const nextIdx = pickNextIdx(state.trackIdx, mode);
          playTrackForPlayer(player, nextIdx, mode, state.volume);
        }
        back();
      } else if (act === "stop") {
        stopPlayerMusic(player);
        back();
      } else if (act === "volume") {
        const nextVolIdx = (getVolIdx(player) + 1) % VOL_LEVELS.length;
        try { player.setDynamicProperty(VOL_PROP, nextVolIdx); } catch (e) {}
        const newVol = VOL_LEVELS[nextVolIdx];
        if (state) {
          playTrackForPlayer(player, state.trackIdx, state.mode, newVol.value, true);
        }
        player.sendMessage(`§d[ROCKOLA] §fVolumen ajustado a: §e${newVol.label}`);
        back();
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}

function openTrackListMenu(player, isAdmin, goBack) {
  const form = new ActionFormData();
  form.title("§e[LISTA DE CANCIONES]§r");
  form.body("§fElige la cancion que deseas reproducir:");
  for (const t of VILLA_TRACKS) {
    form.button(`§f${t.title} §7(${formatDuration(t.durationSec)})`, "textures/items/record_cat");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openTrackListMenu(player, isAdmin, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection < VILLA_TRACKS.length) {
      openTrackPlayModeMenu(player, res.selection, isAdmin, back);
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}

function openTrackPlayModeMenu(player, trackIdx, isAdmin, goBack) {
  const track = VILLA_TRACKS[trackIdx];
  const form = new ActionFormData();
  form.title("§d[MODO DE REPRODUCCION]§r");
  form.body(`§e${track.title}\n§7Duracion: ${formatDuration(track.durationSec)}\n\n§fElige como reproducirla:`);

  const actions = [];
  form.button("§a[Solo para mi]", "textures/items/record_cat");
  actions.push("single");
  form.button("§b[Repetir en Bucle]", "textures/items/record_mellohi");
  actions.push("loop");
  form.button("§e[Modo Fiesta (25 bloques)]", "textures/items/fireworks");
  actions.push("party");
  if (isAdmin) {
    form.button("§6[Sonar en Todo el Servidor]", "textures/items/nether_star");
    actions.push("server");
  }
  form.button("§7[Volver]", "textures/items/arrow");
  actions.push("back");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    const act = actions[res.selection];

    if (act === "single") {
      playTrackForPlayer(player, trackIdx, "single");
      goBack();
    } else if (act === "loop") {
      playTrackForPlayer(player, trackIdx, "loop");
      goBack();
    } else if (act === "party") {
      const origin = player.location;
      const dimId = player.dimension.id;
      let count = 0;
      for (const p of world.getAllPlayers()) {
        if (!p || !p.isValid() || p.dimension.id !== dimId) continue;
        const dx = p.location.x - origin.x;
        const dz = p.location.z - origin.z;
        if (dx * dx + dz * dz <= 625) { // 25 * 25
          playTrackForPlayer(p, trackIdx, "single", null, true);
          p.sendMessage(`§d[MODO FIESTA] §e${player.name} §fpuso: §a${track.title}`);
          count++;
        }
      }
      player.sendMessage(`§a[ROCKOLA] Modo Fiesta activado para ${count} jugador(es) cercanos!`);
      goBack();
    } else if (act === "server" && isAdmin) {
      for (const p of world.getAllPlayers()) {
        if (!p || !p.isValid()) continue;
        playTrackForPlayer(p, trackIdx, "single", null, true);
      }
      world.sendMessage(`§6[ROCKOLA GLOBAL] §e${player.name} §fpuso para todo el servidor: §a${track.title}`);
      goBack();
    } else {
      goBack();
    }
  });
}
