import { world, system } from "@minecraft/server";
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
// VILLA ESMERALDA - DISCOTECA (GERENTE DJ & LUCES SUTILES)
// - Admin assigns a Club Manager/Owner (non-admin player can
//   run music, announce parties & toggle ambient lighting).
// - Subtle atmospheric particles (notes, soft endrod glow, mist)
//   — NO gaudy RGB flashing floor blocks.
// - NPC DJ hook via: scriptevent villa:disco
// - Optional 1-Emerald DJ song requests & Barra de Tragos.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const DISCO_MANAGER_KEY = "villa_disco_manager";
const DISCO_LOC_KEY = "villa_disco_loc";
const DISCO_LIGHTS_KEY = "villa_disco_lights";
const DISCO_REQUESTS_KEY = "villa_disco_requests";
const DISCO_LAST_ANNOUNCE_KEY = "villa_disco_last_announce";
const ANNOUNCE_COOLDOWN_MS = 15 * 60 * 1000;

let discoCtx = null;

function getDiscoManagerName() {
  try { return String(world.getDynamicProperty(DISCO_MANAGER_KEY) || "").trim(); } catch (e) { return ""; }
}

export function isDiscoManager(player) {
  if (!player) return false;
  const mgr = getDiscoManagerName();
  return Boolean(mgr && player.name.toLowerCase() === mgr.toLowerCase());
}

function getDiscoLoc() {
  try {
    const raw = world.getDynamicProperty(DISCO_LOC_KEY);
    if (!raw || typeof raw !== "string") return null;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj.x !== "number" || typeof obj.y !== "number" || typeof obj.z !== "number") return null;
    return obj;
  } catch (e) {
    return null;
  }
}

function areLightsOn() {
  const raw = world.getDynamicProperty(DISCO_LIGHTS_KEY);
  return raw === undefined ? true : Boolean(raw);
}

function areRequestsOn() {
  const raw = world.getDynamicProperty(DISCO_REQUESTS_KEY);
  return raw === undefined ? true : Boolean(raw);
}

function consumeOneEmerald(player) {
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return false;
    for (let i = 0; i < inv.size; i++) {
      const it = inv.getItem(i);
      if (!it || it.typeId !== "minecraft:emerald" || it.nameTag) continue;
      if (it.amount <= 1) inv.setItem(i, undefined);
      else { it.amount -= 1; inv.setItem(i, it); }
      return true;
    }
  } catch (e) {}
  return false;
}

export function initDiscoteca(ctx) {
  discoCtx = ctx;

  // Classy, subtle atmospheric club lighting particles (1 Hz while Jukebox plays)
  system.runInterval(() => {
    try {
      if (!areLightsOn()) return;
      const loc = getDiscoLoc();
      if (!loc) return;
      const st = getJukeboxStateAt(loc.dimId, loc.x, loc.y, loc.z);
      if (!st) return;

      const dim = world.getDimension(loc.dimId);
      const cx = loc.x + 0.5;
      const cy = loc.y + 1.2;
      const cz = loc.z + 0.5;

      // Soft ambient light motes (end_rod) + occasional subtle booth smoke
      for (let i = 0; i < 3; i++) {
        const ang = Math.random() * Math.PI * 2;
        const rad = 1.5 + Math.random() * 4.0;
        try {
          dim.spawnParticle("minecraft:endrod", {
            x: cx + Math.cos(ang) * rad,
            y: cy + 0.5 + Math.random() * 2.5,
            z: cz + Math.sin(ang) * rad
          });
        } catch (e) {}
      }
      if (Math.random() < 0.5) {
        try {
          dim.spawnParticle("minecraft:basic_smoke_particle", {
            x: cx + (Math.random() - 0.5) * 2.0,
            y: cy,
            z: cz + (Math.random() - 0.5) * 2.0
          });
        } catch (e) {}
      }
    } catch (e) {}
  }, 20);
}

export function openDiscotecaMenu(player, isAdmin, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const loc = getDiscoLoc();
    const mgrName = getDiscoManagerName();
    const canManage = isAdmin || isDiscoManager(player);
    const jbState = loc ? getJukeboxStateAt(loc.dimId, loc.x, loc.y, loc.z) : null;
    const lightsOn = areLightsOn();
    const reqOn = areRequestsOn();

    let body = `§fGerente / DJ Oficial: §e${mgrName || "Sin asignar"}\n`;
    if (loc) body += `§7Ubicacion: §fX:${loc.x}, Y:${loc.y}, Z:${loc.z}\n`;
    else body += `§cTocadiscos de la Disco aun no fijado por Admin.\n`;
    body += jbState
      ? `§aSonando: §e${jbState.title}\n`
      : `§7Musica: §fEn silencio\n`;
    if (canManage) {
      body += `§7Luces sutiles: ${lightsOn ? "§aON" : "§cOFF"} §7| Peticiones (1 Em): ${reqOn ? "§aON" : "§cOFF"}`;
    }

    const form = new ActionFormData();
    form.title("§d[DISCOTECA - VILLA ESMERALDA]§r");
    form.body(body);

    const actions = [];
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
      form.button(lightsOn ? "§a[Luces Ambientales: ON]" : "§7[Luces Ambientales: OFF]", "textures/items/glowstone_dust");
      actions.push("lights");
      form.button(reqOn ? "§a[Peticiones al DJ (1 Em): ON]" : "§7[Peticiones al DJ: OFF]", "textures/items/emerald");
      actions.push("toggle_req");
      form.button("§d[Anunciar Fiesta en la Disco!]", "textures/items/fireworks");
      actions.push("announce");
    } else if (loc && reqOn) {
      form.button("§e[Pedir Cancion al DJ (1 Esmeralda)]", "textures/items/emerald");
      actions.push("request_song");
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

      if (act === "order" && loc) {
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
      } else if (act === "request_song" && loc) {
        openSongPickerMenu(player, loc, true, back);
      } else if (act === "drinks") {
        openDrinksMenu(player, back);
      } else if (act === "mute") {
        stopRawPartyAudioForPlayer(player);
        player.sendMessage("§7[DISCOTECA] Silenciaste la musica en tu dispositivo.");
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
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
      if (!consumeOneEmerald(player)) {
        player.sendMessage("§c[DISCOTECA] Necesitas 1 Esmeralda para pedir una cancion al DJ.");
        goBack();
        return;
      }
      const mgrName = getDiscoManagerName();
      const mgr = mgrName ? world.getAllPlayers().find((p) => p && p.isValid() && p.name === mgrName) : null;
      if (mgr) {
        mgr.runCommandAsync("give @s emerald 1").catch(() => {});
      } else if (discoCtx && typeof discoCtx.depositToVaultAsync === "function") {
        discoCtx.depositToVaultAsync("minecraft:emerald", 1).catch(() => {});
      }
      world.sendMessage(`§d[DJ] §e${player.name} §fpidio: §a${VILLA_TRACKS[idx].title}§f!`);
    }
    startJukeboxExternal(player, loc.dimId, loc.x, loc.y, loc.z, idx, "order");
    goBack();
  });
}

function openDrinksMenu(player, goBack) {
  const form = new ActionFormData()
    .title("§b[BARRA DE TRAGOS]§r")
    .body("§fCada trago cuesta §a1 Esmeralda §f(va a la Boveda del Estado):")
    .button("§a[Trago Esmeralda] §7(Vel I + Salto I 45s)", "textures/items/potion_bottle_drinkable")
    .button("§6[Trago de Fuego] §7(Res Fuego 60s)", "textures/items/potion_bottle_drinkable")
    .button("§d[Shot Misterioso] §7(Mareo 4s + Regen II 15s)", "textures/items/potion_bottle_drinkable")
    .button("§7[Volver]", "textures/items/arrow");

  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined || res.selection === 3) {
      goBack();
      return;
    }
    if (!consumeOneEmerald(player)) {
      player.sendMessage("§c[BARRA] Necesitas 1 Esmeralda.");
      goBack();
      return;
    }
    if (discoCtx && typeof discoCtx.depositToVaultAsync === "function") {
      discoCtx.depositToVaultAsync("minecraft:emerald", 1).catch(() => {});
    }
    if (res.selection === 0) {
      player.addEffect("speed", 900, { amplifier: 0, showParticles: false });
      player.addEffect("jump_boost", 900, { amplifier: 0, showParticles: false });
      player.sendMessage("§a[BARRA] Salud! Tomaste un Trago Esmeralda.");
    } else if (res.selection === 1) {
      player.addEffect("fire_resistance", 1200, { amplifier: 0, showParticles: false });
      player.sendMessage("§6[BARRA] Salud! Tomaste un Trago de Fuego.");
    } else {
      player.addEffect("nausea", 100, { amplifier: 0, showParticles: false });
      player.addEffect("regeneration", 300, { amplifier: 1, showParticles: false });
      player.sendMessage("§d[BARRA] Uff! Shot Misterioso tomado.");
    }
    try { player.playSound("random.drink", { volume: 1.0, pitch: 1.0 }); } catch (e) {}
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
        `§7Para el NPC DJ: agrega un boton con comando:\n§bscriptevent villa:disco`
      )
      .button("§e[Asignar Gerente / Dueno DJ]", "textures/items/name_tag")
      .button("§a[Fijar Tocadiscos (Mirar Jukebox)]", "textures/items/record_cat")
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
          const hit = admin.getBlockFromViewDirection({ maxDistance: 8 });
          const blk = hit?.block;
          if (!blk || blk.typeId !== "minecraft:jukebox") {
            admin.sendMessage("§c[DISCOTECA] Mira directamente a un bloque de Tocadiscos (jukebox) a max 8 bloques.");
          } else {
            const newLoc = {
              dimId: blk.dimension.id,
              x: Math.floor(blk.location.x),
              y: Math.floor(blk.location.y),
              z: Math.floor(blk.location.z)
            };
            world.setDynamicProperty(DISCO_LOC_KEY, JSON.stringify(newLoc));
            admin.sendMessage(`§a[DISCOTECA] Tocadiscos oficial fijado en X:${newLoc.x}, Y:${newLoc.y}, Z:${newLoc.z}!`);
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
