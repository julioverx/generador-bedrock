import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";
import { suppressClockMenu } from "./music.js";

// ============================================================
// VILLA ESMERALDA - EVENTOS FESTIVOS & CALENDARIO ANUAL
// Amigo Secreto (EliteCraft), Buzon Postal, Carta Anual,
// Adviento (1-24 Dic), Busqueda de Pascua, Calendario 12 Meses.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const MAILBOX_KEY = "villa_mailboxes";
const SANTA_KEY = "villa_secret_santa";
const EGGS_KEY = "villa_easter_eggs";
const ADVENT_PROP = "villa_advent_active";
const NEWYEAR_PROP = "villa_new_year_active";
const NEWYEAR_YEAR_PROP = "villa_new_year_year";
const EASTER_PROP = "villa_easter_active";
const ACTIVE_MONTH_PROP = "villa_active_month_event";

const NEWYEAR_LETTER_TEXT =
  "Muchachos y G,\n\n" +
  "Este año fue maravilloso, aprendimos muchísimo de Minecraft y hoy tenemos un tremendo mundo y servidor de primera. Hemos aprendido a estar unidos y organizarnos de la mejor manera para lograr grandes objetivos, y me siento orgulloso de eso.\n\n" +
  "Espero que el año que viene todo sea para mejor, que tengamos dinerito para seguir pagando el servidor, y lograr divertirnos de la misma manera y hasta mejor.\n\n" +
  "Estoy feliz por su amistad y cómo la hemos logrado mantener, por cómo han crecido y por lo que sé que serán en el futuro.\n\n" +
  "Espero que esta sea una de muchísimas cartas de fin de año que llegue a su buzón y que puedan (en algún momento) lograr ver y apreciar nuestra amistad así como yo he podido verla.\n\n" +
  "Los quiero muchísimo,\n\n" +
  "Que tengan un maravilloso año nuevo cargado de bendiciones, paz y muchas horas de diversión juntos (fuera de chinazo).\n\n" +
  "Un abrazo,\n" +
  "Julio (El Admin).";

export const ANNUAL_CALENDAR = [
  { month: "Enero", title: "Gala de Ano Nuevo", desc: "Carta anual con estadisticas, recuerdo firmado, fuegos artificiales y Copa de Boxeo." },
  { month: "Febrero", title: "San Valentin / Amigo Secreto", desc: "Sorteo automatico de Amigo Secreto (14 Feb) y bono cooperativo." },
  { month: "Marzo", title: "Feria de Construccion", desc: "Concurso tematico votado en Discord con premio y titulo [Arquitecto Real]." },
  { month: "Abril", title: "Semana Santa / Huevos de Pascua", desc: "Busqueda de huevos escondidos con premios progresivos y [Cazador de Pascua]." },
  { month: "Mayo", title: "Olimpiadas de Villa Esmeralda", desc: "Mini-juegos sin perder items: Boxeo, carrera de botes, arco y Spleef." },
  { month: "Junio", title: "Reto Cooperativo Global", desc: "Meta comunitaria entre todo el servidor que desbloquea finde Doble XP." },
  { month: "Julio", title: "Festival de Verano y Pesca", desc: "Torneo cronometrado de pesca en el muelle y regata de barcas." },
  { month: "Agosto", title: "Obra Publica y Capsula del Tiempo", desc: "Proyecto comunitario y capsula que se abre en Enero." },
  { month: "Septiembre", title: "Gran Torneo del Coliseo", desc: "Eliminatorias oficiales de Boxeo (1v1, 2v2 y Peso Pesado)." },
  { month: "Octubre", title: "Mes del Terror / Halloween", desc: "Edicion especial de La Niebla y Truco o Trato en buzones." },
  { month: "Noviembre", title: "Gran Cosecha y Subasta Real", desc: "Bono a granjas y subasta en vivo en el Spawn con Esmeraldas." },
  { month: "Diciembre", title: "Navidad EliteCraft y Nochevieja", desc: "Adviento diario (1-24 Dic), Amigo Secreto (24 Dic) y Brindis (31 Dic)." }
];

const ADVENT_REWARDS = [
  { item: "minecraft:emerald", qty: 16, xp: 10, label: "16 Esmeraldas + 10L XP" },
  { item: "minecraft:firework_rocket", qty: 32, xp: 15, label: "32 Cohetes + 15L XP" },
  { item: "minecraft:golden_apple", qty: 3, xp: 10, label: "3 Manzanas Doradas + 10L XP" },
  { item: "minecraft:diamond", qty: 4, xp: 20, label: "4 Diamantes + 20L XP" },
  { item: "minecraft:emerald_block", qty: 4, xp: 15, label: "4 Bloques Esmeralda + 15L XP" },
  { item: "minecraft:experience_bottle", qty: 16, xp: 25, label: "16 Frascos XP + 25L XP" },
  { item: "minecraft:gold_block", qty: 2, xp: 15, label: "2 Bloques de Oro + 15L XP" }
];

let festivosCtx = null;

function getJsonProp(key, fallback) {
  try {
    const raw = world.getDynamicProperty(key);
    if (!raw || typeof raw !== "string") return fallback;
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function setJsonProp(key, value) {
  try {
    world.setDynamicProperty(key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}

function getTodayKeyUtcMinus4() {
  const now = new Date(Date.now() - 4 * 60 * 60 * 1000);
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getMailboxes() {
  return getJsonProp(MAILBOX_KEY, {});
}

function getSantaState() {
  return getJsonProp(SANTA_KEY, {
    status: "closed", // closed | open | drawn | revealed
    eventName: "Amigo Secreto",
    participants: [], // { name, wish, ready }
    pairs: {} // giverName -> receiverName
  });
}

function getEasterEggs() {
  return getJsonProp(EGGS_KEY, []);
}

function getCollectedEggs(player) {
  try {
    const raw = player.getDynamicProperty("villa_eggs_found");
    if (!raw || typeof raw !== "string") return [];
    return JSON.parse(raw);
  } catch (e) {
    return [];
  }
}

function spawnCelebration(player) {
  try {
    player.playSound("ui.toast.challenge_complete", { volume: 1.0, pitch: 1.1 });
    for (let i = 0; i < 12; i++) {
      player.dimension.spawnParticle("minecraft:totem_particle", {
        x: player.location.x + (Math.random() - 0.5) * 3,
        y: player.location.y + 1.5 + Math.random() * 2,
        z: player.location.z + (Math.random() - 0.5) * 3
      });
    }
  } catch (e) {}
}

const festivosInteractCooldown = new Map();

export function initFestivos(ctx) {
  festivosCtx = ctx;

  world.afterEvents.playerLeave.subscribe((event) => {
    festivosInteractCooldown.delete(event.playerId);
  });

  world.beforeEvents.playerInteractWithBlock.subscribe((event) => {
    try {
      const { player, block } = event;
      if (!player || !block) return;
      const bx = Math.floor(block.location.x);
      const by = Math.floor(block.location.y);
      const bz = Math.floor(block.location.z);
      const dimId = block.dimension.id;

      // Easter Egg Hunt check
      if (world.getDynamicProperty(EASTER_PROP) === true) {
        const eggs = getEasterEggs();
        const eggIdx = eggs.findIndex((e) => e.x === bx && e.y === by && e.z === bz && e.dim === dimId);
        if (eggIdx !== -1) {
          event.cancel = true;
          suppressClockMenu(player.id, 15);
          const nowTick = system.currentTick;
          if (event.isFirstEvent === false || nowTick - (festivosInteractCooldown.get(player.id) || 0) < 15) {
            return;
          }
          festivosInteractCooldown.set(player.id, nowTick);
          system.run(() => collectEasterEgg(player, eggIdx, eggs.length));
          return;
        }
      }

      // Personal Mailbox -> New Year Letter quick open
      if (world.getDynamicProperty(NEWYEAR_PROP) === true) {
        const boxes = getMailboxes();
        const myBox = boxes[player.name];
        if (myBox && myBox.x === bx && myBox.y === by && myBox.z === bz && myBox.dim === dimId) {
          event.cancel = true;
          suppressClockMenu(player.id, 15);
          const nowTick = system.currentTick;
          if (event.isFirstEvent === false || nowTick - (festivosInteractCooldown.get(player.id) || 0) < 15) {
            return;
          }
          festivosInteractCooldown.set(player.id, nowTick);
          system.run(() => openNewYearLetter(player, ctx, null));
        }
      }
    } catch (e) {}
  });
}

function collectEasterEgg(player, eggIdx, totalEggs) {
  try {
    if (!player || !player.isValid()) return;
    const found = getCollectedEggs(player);
    if (found.includes(eggIdx)) {
      player.sendMessage("§e[PASCUA] Ya encontraste este huevo de Pascua.");
      return;
    }
    found.push(eggIdx);
    player.setDynamicProperty("villa_eggs_found", JSON.stringify(found));
    player.runCommandAsync("give @s emerald 8").catch(() => {});
    player.runCommandAsync("xp 10L @s").catch(() => {});
    spawnCelebration(player);
    player.sendMessage(`§a[PASCUA] §f¡Huevo encontrado! (${found.length}/${totalEggs}) §a+8 Esmeraldas + 10L XP`);

    if (found.length >= totalEggs && totalEggs > 0) {
      player.addTag("tag_cazador_pascua");
      player.runCommandAsync("give @s emerald_block 32").catch(() => {});
      player.runCommandAsync("xp 50L @s").catch(() => {});
      world.sendMessage(`§6[PASCUA] §e${player.name} §fencontro TODOS los huevos (${totalEggs}/${totalEggs}) y gano el titulo §a[Cazador de Pascua]§f!`);
      if (festivosCtx && typeof festivosCtx.sendDiscordEvent === "function") {
        festivosCtx.sendDiscordEvent(
          "avisos",
          "Gran Cazador de Pascua!",
          `**${player.name}** encontro los **${totalEggs} Huevos de Pascua** y desbloqueo **[Cazador de Pascua]**!`,
          15844367
        );
      }
    }
  } catch (e) {}
}

function registerMailboxFromLook(player) {
  try {
    const hit = player.getBlockFromViewDirection({ maxDistance: 6 });
    const block = hit?.block;
    if (!block) return { ok: false, reason: "Mira a un Atril, Barril o Cofre (max 6 bloques)." };
    const okType = block.typeId === "minecraft:lectern" || Boolean(block.getComponent("minecraft:inventory")?.container);
    if (!okType) return { ok: false, reason: `Usa un Atril, Barril o Cofre (no ${block.typeId}).` };

    const boxes = getMailboxes();
    boxes[player.name] = {
      x: Math.floor(block.location.x),
      y: Math.floor(block.location.y),
      z: Math.floor(block.location.z),
      dim: block.dimension.id
    };
    setJsonProp(MAILBOX_KEY, boxes);
    return { ok: true, loc: boxes[player.name] };
  } catch (e) {
    return { ok: false, reason: "No se pudo registrar el buzon." };
  }
}

export function openFestivosPlayerMenu(player, ctx, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const santa = getSantaState();
    const adventOn = world.getDynamicProperty(ADVENT_PROP) === true;
    const newYearOn = world.getDynamicProperty(NEWYEAR_PROP) === true;
    const easterOn = world.getDynamicProperty(EASTER_PROP) === true;
    const activeMonth = world.getDynamicProperty(ACTIVE_MONTH_PROP) || "Ninguno destacado";
    const myBox = getMailboxes()[player.name];

    const form = new ActionFormData();
    form.title("§6[EVENTOS FESTIVOS]§r");
    form.body(
      `§fEvento del Mes: §e${activeMonth}\n` +
      `§fAmigo Secreto: ${santa.status === "open" ? "§aInscripciones Abiertas" : santa.status === "drawn" ? "§eEn Preparacion" : santa.status === "revealed" ? "§bRevelado" : "§7Cerrado"}\n` +
      `§fBuzon Postal: ${myBox ? `§aRegistrado (${myBox.x}, ${myBox.y}, ${myBox.z})` : "§7Sin registrar"}\n` +
      `§fAdviento: ${adventOn ? "§aACTIVO" : "§7Inactivo"} §7| Carta Anual: ${newYearOn ? "§aACTIVA" : "§7Inactiva"} §7| Pascua: ${easterOn ? "§aACTIVA" : "§7Inactiva"}`
    );

    form.button("§c[Amigo Secreto]", "textures/items/name_tag");
    form.button("§e[Registrar Mi Buzon Postal]", "textures/items/book_writable");
    form.button(newYearOn ? "§6[Carta de Fin de Ano - ABRIR]" : "§8[Carta de Fin de Ano]", "textures/items/paper");
    form.button(adventOn ? "§a[Calendario de Adviento - RECLAMAR]" : "§8[Calendario de Adviento]", "textures/items/apple_golden");
    form.button("§b[Calendario Anual (12 Meses)]", "textures/items/clock_item");
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");

    const back = () => openFestivosPlayerMenu(player, ctx, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) openSecretSantaPlayerMenu(player, ctx, back);
      else if (res.selection === 1) {
        const r = registerMailboxFromLook(player);
        player.sendMessage(r.ok ? `§a[BUZON] Buzon registrado en X:${r.loc.x}, Y:${r.loc.y}, Z:${r.loc.z}.` : `§c[BUZON] ${r.reason}`);
        try { player.playSound(r.ok ? "random.orb" : "random.fizz", { volume: 1.0, pitch: 1.1 }); } catch (e) {}
        back();
      } else if (res.selection === 2) {
        if (newYearOn) openNewYearLetter(player, ctx, back);
        else {
          player.sendMessage("§7[FESTIVOS] La Carta de Fin de Ano aun no esta abierta.");
          back();
        }
      } else if (res.selection === 3) {
        if (adventOn) claimAdventGift(player);
        else player.sendMessage("§7[FESTIVOS] El Calendario de Adviento no esta activo hoy.");
        back();
      } else if (res.selection === 4) {
        openAnnualCalendarMenu(player, back);
      } else if (goBack) {
        goBack();
      }
    });
  } catch (e) {}
}

function openSecretSantaPlayerMenu(player, ctx, goBack) {
  const santa = getSantaState();
  const me = santa.participants.find((p) => p.name === player.name);
  const readyCount = santa.participants.filter((p) => p.ready).length;
  const totalCount = santa.participants.length;
  const myTargetName = santa.pairs && santa.pairs[player.name];
  const myTargetObj = myTargetName ? santa.participants.find((p) => p.name === myTargetName) : null;

  let body = `§fEdicion: §e${santa.eventName}\n`;
  body += `§fParticipantes: §a${totalCount} §7| Regalos listos: §e${readyCount}/${totalCount}\n\n`;
  if (santa.status === "open") {
    body += me ? "§aEstas inscrito! Puedes escribir una pista de deseos.\n" : "§7Inscripciones abiertas. Pulsa para apuntarte.\n";
  } else if (santa.status === "drawn" && me && myTargetName) {
    body += `§6[SECRETO - SOLO TU LO VES]\n§fTe toco regalar a: §e${myTargetName}\n`;
    body += `§fSu pista de deseos: §7${myTargetObj && myTargetObj.wish ? myTargetObj.wish : "(No dejo pista)"}\n`;
  } else if (santa.status === "revealed") {
    body += "§bEl sorteo ya fue revelado! Revisa Discord o el chat.\n";
  } else {
    body += "§7No hay un Amigo Secreto abierto en este momento.\n";
  }

  const form = new ActionFormData();
  form.title("§c[AMIGO SECRETO]§r");
  form.body(body);

  const actions = [];
  if (santa.status === "open") {
    if (!me) {
      form.button("§a[Inscribirme Ahora]", "textures/items/emerald");
      actions.push("join");
    } else {
      form.button("§e[Escribir Mi Pista de Deseos]", "textures/items/book_writable");
      actions.push("wish");
      form.button("§c[Salir de la Lista]", "textures/blocks/barrier");
      actions.push("leave");
    }
  } else if (santa.status === "drawn" && me) {
    form.button(me.ready ? "§7[Marcar Regalo Pendiente]" : "§a[Mi Regalo Esta Listo]", "textures/items/apple_golden");
    actions.push("ready");
    form.button("§e[Editar Mi Pista]", "textures/items/book_writable");
    actions.push("wish");
  }
  form.button("§7[Volver]", "textures/items/arrow");
  actions.push("back");

  const back = () => openSecretSantaPlayerMenu(player, ctx, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    const act = actions[res.selection];
    if (act === "join") {
      const s = getSantaState();
      if (!s.participants.some((p) => p.name === player.name)) {
        s.participants.push({ name: player.name, wish: "", ready: false });
        setJsonProp(SANTA_KEY, s);
      }
      player.sendMessage("§a[AMIGO SECRETO] Te has inscrito correctamente!");
      back();
    } else if (act === "leave") {
      const s = getSantaState();
      s.participants = s.participants.filter((p) => p.name !== player.name);
      setJsonProp(SANTA_KEY, s);
      player.sendMessage("§e[AMIGO SECRETO] Saliste de la inscripcion.");
      back();
    } else if (act === "ready") {
      const s = getSantaState();
      const target = s.participants.find((p) => p.name === player.name);
      if (target) target.ready = !target.ready;
      setJsonProp(SANTA_KEY, s);
      const rCnt = s.participants.filter((p) => p.ready).length;
      world.sendMessage(`§d[AMIGO SECRETO] §fUn regalo ha cambiado de estado. Progreso: §e${rCnt}/${s.participants.length} listos.`);
      back();
    } else if (act === "wish") {
      const modal = new ModalFormData()
        .title("§6[PISTA DE DESEOS]§r")
        .textField("Que te gusta o necesitas? (sin spoilers)", "Ej: bloques de cobre, libros, peces", me?.wish || "");
      showFormSafely(player, modal).then((mRes) => {
        if (mRes && !mRes.canceled && mRes.formValues) {
          const s = getSantaState();
          const t = s.participants.find((p) => p.name === player.name);
          if (t) {
            t.wish = String(mRes.formValues[0] || "").slice(0, 80);
            setJsonProp(SANTA_KEY, s);
            player.sendMessage("§a[AMIGO SECRETO] Pista de deseos guardada.");
          }
        }
        back();
      });
    } else if (goBack) {
      goBack();
    }
  });
}

function claimAdventGift(player) {
  const today = getTodayKeyUtcMinus4();
  const last = player.getDynamicProperty("villa_advent_last_day");
  if (last === today) {
    player.sendMessage("§e[ADVIENTO] Ya reclamaste tu regalo de hoy! Vuelve manana.");
    return;
  }
  const dayNum = Number(today.slice(-2)) || 1;
  const reward = ADVENT_REWARDS[(dayNum - 1) % ADVENT_REWARDS.length];
  player.setDynamicProperty("villa_advent_last_day", today);
  player.runCommandAsync(`give @s ${reward.item.replace("minecraft:", "")} ${reward.qty}`).catch(() => {});
  player.runCommandAsync(`xp ${reward.xp}L @s`).catch(() => {});
  spawnCelebration(player);
  player.sendMessage(`§a[ADVIENTO] §f¡Feliz Dia ${dayNum}! Recibiste: §e${reward.label}`);
}

export function openNewYearLetter(player, ctx, goBack) {
  try {
    const year = String(world.getDynamicProperty(NEWYEAR_YEAR_PROP) || "2026");
    const claimedKey = `villa_newyear_claimed_${year}`;
    const already = player.getDynamicProperty(claimedKey) === true;

    const bloques = ctx.getScore(player, "BloquesPicados");
    const mobs = ctx.getScore(player, "MobsKilled");
    const granja = ctx.getScore(player, "GranjaTotal");
    const bosses = ctx.getScore(player, "BossesKilled");
    const pvp = ctx.getScore(player, "PvPKills");
    const quests = player.getDynamicProperty("total_quests_completed") ?? 0;
    const wins = player.getDynamicProperty("boxing_wins") ?? 0;

    const form = new ActionFormData();
    form.title(`§6[CARTA DE FIN DE AÑO ${year}]§r`);
    form.body(
      `§f${NEWYEAR_LETTER_TEXT}\n\n` +
      `§e[TU RESUMEN DEL AÑO - ${player.name}]§r\n` +
      `  Bloques picados: §a${bloques}\n` +
      `  Mobs derrotados: §c${mobs}\n` +
      `  Granja y tala: §a${granja}\n` +
      `  Jefes vencidos: §5${bosses}\n` +
      `  Duelos PvP: §4${pvp} §7| Victorias Boxeo: §e${wins}\n` +
      `  Misiones completadas: §b${quests}`
    );

    if (!already) {
      form.button("§a[Reclamar Recuerdo Anual + Cohetes]", "textures/items/fireworks");
    }
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");

    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (!already && res.selection === 0) {
        player.setDynamicProperty(claimedKey, true);
        try {
          const inv = player.getComponent("minecraft:inventory")?.container;
          const mem = new ItemStack("minecraft:paper", 1);
          mem.nameTag = `§6Recuerdo Villa Esmeralda ${year}§r`;
          mem.setLore([`§7Ciudadano: ${player.name}`, `§eBloques: ${bloques} | Mobs: ${mobs}`, `§aFeliz Ano Nuevo!`]);
          if (inv) inv.addItem(mem);
        } catch (e) {}
        player.runCommandAsync("give @s firework_rocket 16").catch(() => {});
        spawnCelebration(player);
        player.sendMessage(`§6[ANO NUEVO ${year}] §aRecibiste tu Recuerdo Oficial firmado y 16 Cohetes!`);
      } else if (goBack) {
        goBack();
      }
    });
  } catch (e) {}
}

function openAnnualCalendarMenu(player, goBack) {
  const form = new ActionFormData();
  form.title("§6[CALENDARIO ANUAL - 12 MESES]§r");
  form.body(ANNUAL_CALENDAR.map((e) => `§e${e.month}: §f${e.title}\n  §7${e.desc}`).join("\n\n"));
  form.button("§7[Volver]", "textures/items/arrow");
  showFormSafely(player, form).then(() => { if (goBack) goBack(); });
}

// ============================================================
// ADMIN FESTIVOS MENU (Launched from Panel de Administracion)
// ============================================================

export function openAdminFestivosMenu(admin, ctx, goBack) {
  try {
    if (!admin || !admin.isValid()) return;
    const santa = getSantaState();
    const adventOn = world.getDynamicProperty(ADVENT_PROP) === true;
    const newYearOn = world.getDynamicProperty(NEWYEAR_PROP) === true;
    const easterOn = world.getDynamicProperty(EASTER_PROP) === true;
    const eggs = getEasterEggs();

    const form = new ActionFormData();
    form.title("§6[ADMIN: EVENTOS FESTIVOS]§r");
    form.body(
      `§fAmigo Secreto: §e${santa.status} §7(${santa.participants.length} inscritos)\n` +
      `§fAdviento: ${adventOn ? "§aACTIVO" : "§7OFF"} §7| Carta Anual: ${newYearOn ? "§aACTIVA" : "§7OFF"}\n` +
      `§fPascua: ${easterOn ? "§aACTIVA" : "§7OFF"} §7(${eggs.length}/30 huevos marcados)`
    );

    form.button("§c[Gestionar Amigo Secreto]", "textures/items/name_tag");
    form.button(adventOn ? "§c[Apagar] §fAdviento" : "§a[Activar] §fAdviento", "textures/items/apple_golden");
    form.button(newYearOn ? "§c[Apagar] §fCarta Fin de Ano" : "§a[Activar] §fCarta Fin de Ano", "textures/items/paper");
    form.button("§e[Pascua: Huevos y Estado]", "textures/items/egg");
    form.button("§b[Anunciar Evento del Mes]", "textures/items/fireworks");
    form.button("§7[Volver]", "textures/items/arrow");

    const back = () => openAdminFestivosMenu(admin, ctx, goBack);
    showFormSafely(admin, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) openAdminSantaMenu(admin, ctx, back);
      else if (res.selection === 1) {
        const next = !adventOn;
        world.setDynamicProperty(ADVENT_PROP, next);
        world.sendMessage(next ? "§a[ADVIENTO] ¡El Calendario de Adviento esta ABIERTO! Reclama tu caja diaria en el Reloj." : "§e[ADVIENTO] Calendario cerrado.");
        back();
      } else if (res.selection === 2) {
        const next = !newYearOn;
        const yr = String(new Date().getUTCFullYear());
        world.setDynamicProperty(NEWYEAR_YEAR_PROP, yr);
        world.setDynamicProperty(NEWYEAR_PROP, next);
        if (next) {
          world.sendMessage(`§6[FIN DE AÑO ${yr}] §f¡La Carta Anual ya esta disponible en tu Buzon Postal o en el Reloj!`);
          if (ctx && typeof ctx.sendDiscordEvent === "function") {
            ctx.sendDiscordEvent(
              "anuncios",
              `Feliz Fin de Año ${yr} - Villa Esmeralda!`,
              `${NEWYEAR_LETTER_TEXT}\n\n*Abre tu **Buzon Postal** o **Reloj > Eventos Festivos** para ver tus estadisticas del año y reclamar tu recuerdo firmado + 16 cohetes.*`,
              15844367
            );
          }
        }
        back();
      } else if (res.selection === 3) {
        openAdminEasterMenu(admin, back);
      } else if (res.selection === 4) {
        openAdminMonthBroadcastMenu(admin, ctx, back);
      } else if (goBack) {
        goBack();
      }
    });
  } catch (e) {}
}

function openAdminSantaMenu(admin, ctx, goBack) {
  const santa = getSantaState();
  const form = new ActionFormData();
  form.title("§c[ADMIN: AMIGO SECRETO]§r");
  form.body(`§fEstado: §e${santa.status}\n§fEdicion: §f${santa.eventName}\n§fInscritos: §a${santa.participants.length} §7(${santa.participants.map((p) => p.name).join(", ") || "ninguno"})`);

  form.button("§a[Abrir Inscripciones]", "textures/items/emerald");
  form.button("§6[Sortear en Secreto (0 Spoilers)]", "textures/items/name_tag");
  form.button("§b[Revelar Gala Final]", "textures/items/fireworks");
  form.button("§4[Reiniciar Todo]", "textures/blocks/barrier");
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openAdminSantaMenu(admin, ctx, goBack);
  showFormSafely(admin, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) {
      const modal = new ModalFormData()
        .title("§6[ABRIR AMIGO SECRETO]§r")
        .textField("Nombre de la edicion", "Ej: Navidad 2026 / San Valentin", "Amigo Secreto");
      showFormSafely(admin, modal).then((mRes) => {
        if (mRes && !mRes.canceled && mRes.formValues) {
          const name = String(mRes.formValues[0] || "Amigo Secreto").slice(0, 40);
          setJsonProp(SANTA_KEY, { status: "open", eventName: name, participants: [], pairs: {} });
          world.sendMessage(`§d[AMIGO SECRETO] §fInscripciones abiertas para §e${name}§f! Apuntate en Reloj > Eventos Festivos.`);
          if (ctx && typeof ctx.sendDiscordEvent === "function") {
            ctx.sendDiscordEvent("anuncios", `Inscripciones Abiertas: ${name}`, "Apuntate dentro del juego en **Reloj > Eventos Festivos > Amigo Secreto**!", 15277667);
          }
        }
        back();
      });
    } else if (res.selection === 1) {
      const s = getSantaState();
      if (s.participants.length < 2) {
        admin.sendMessage("§c[AMIGO SECRETO] Se necesitan al menos 2 inscritos.");
        back();
        return;
      }
      // Derangement shuffle: guaranteed nobody gets themselves!
      const names = s.participants.map((p) => p.name);
      let shuffled = [];
      for (let attempt = 0; attempt < 50; attempt++) {
        shuffled = [...names].sort(() => Math.random() - 0.5);
        if (shuffled.every((n, i) => n !== names[i])) break;
      }
      if (shuffled.some((n, i) => n === names[i])) {
        // Guaranteed cyclic shift fallback
        shuffled = names.map((_, i) => names[(i + 1) % names.length]);
      }
      const pairs = {};
      names.forEach((giver, i) => { pairs[giver] = shuffled[i]; });
      s.pairs = pairs;
      s.status = "drawn";
      setJsonProp(SANTA_KEY, s);
      world.sendMessage(`§6[AMIGO SECRETO] §a¡Sorteo secreto completado! §fRevisa a quien te toco en §eReloj > Eventos Festivos > Amigo Secreto§f (0 spoilers).`);
      if (ctx && typeof ctx.sendDiscordEvent === "function") {
        ctx.sendDiscordEvent("anuncios", `Sorteo Realizado: ${s.eventName}`, "Ya se repartieron los nombres en secreto! Entra a **Reloj > Eventos Festivos > Amigo Secreto** para ver tu persona asignada.", 15844367);
      }
      back();
    } else if (res.selection === 2) {
      const s = getSantaState();
      s.status = "revealed";
      setJsonProp(SANTA_KEY, s);
      const lines = Object.entries(s.pairs).map(([g, r]) => `- **${g}** -> **${r}**`).join("\n") || "Sin parejas";
      world.sendMessage(`§6[GALA AMIGO SECRETO] §f¡Resultados de §e${s.eventName}§f revelados!\n` + Object.entries(s.pairs).map(([g, r]) => `  §e${g} §7-> §a${r}`).join("\n"));
      if (ctx && typeof ctx.sendDiscordEvent === "function") {
        ctx.sendDiscordEvent("anuncios", `Gala Final: ${s.eventName}`, lines, 3066993);
      }
      back();
    } else if (res.selection === 3) {
      setJsonProp(SANTA_KEY, { status: "closed", eventName: "Amigo Secreto", participants: [], pairs: {} });
      admin.sendMessage("§e[AMIGO SECRETO] Estado reiniciado.");
      back();
    } else {
      goBack();
    }
  });
}

function openAdminEasterMenu(admin, goBack) {
  const on = world.getDynamicProperty(EASTER_PROP) === true;
  const eggs = getEasterEggs();
  const form = new ActionFormData();
  form.title("§e[ADMIN: HUEVOS DE PASCUA]§r");
  form.body(`§fEstado: ${on ? "§aACTIVO" : "§7Inactivo"}\n§fHuevos marcados: §e${eggs.length}/30\n§7Mira un bloque/cofre y pulsa [+ Marcar Huevo].`);
  form.button(on ? "§c[Apagar Busqueda]" : "§a[Activar Busqueda]", "textures/items/egg");
  form.button("§a[+ Marcar Bloque que Miro]", "textures/items/emerald");
  form.button("§4[Borrar Todos los Huevos]", "textures/blocks/barrier");
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openAdminEasterMenu(admin, goBack);
  showFormSafely(admin, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection === 0) {
      const next = !on;
      world.setDynamicProperty(EASTER_PROP, next);
      if (next) world.sendMessage(`§a[PASCUA] ¡Inicio la Busqueda de ${eggs.length} Huevos de Pascua!`);
      back();
    } else if (res.selection === 1) {
      const hit = admin.getBlockFromViewDirection({ maxDistance: 6 });
      const b = hit?.block;
      if (!b) {
        admin.sendMessage("§c[PASCUA] Mira directamente a un bloque (max 6 bloques).");
      } else if (eggs.length >= 30) {
        admin.sendMessage("§c[PASCUA] Limite de 30 huevos alcanzado.");
      } else {
        eggs.push({ x: Math.floor(b.location.x), y: Math.floor(b.location.y), z: Math.floor(b.location.z), dim: b.dimension.id });
        setJsonProp(EGGS_KEY, eggs);
        admin.sendMessage(`§a[PASCUA] Huevo #${eggs.length} marcado.`);
      }
      back();
    } else if (res.selection === 2) {
      setJsonProp(EGGS_KEY, []);
      admin.sendMessage("§e[PASCUA] Lista de huevos borrada.");
      back();
    } else {
      goBack();
    }
  });
}

function openAdminMonthBroadcastMenu(admin, ctx, goBack) {
  const form = new ActionFormData();
  form.title("§b[ANUNCIAR EVENTO DEL MES]§r");
  form.body("§fSelecciona el evento mensual para destacarlo en el chat y Discord:");
  for (const e of ANNUAL_CALENDAR) {
    form.button(`§e${e.month}: §f${e.title}`, "textures/items/fireworks");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  showFormSafely(admin, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection < ANNUAL_CALENDAR.length) {
      const ev = ANNUAL_CALENDAR[res.selection];
      world.setDynamicProperty(ACTIVE_MONTH_PROP, `${ev.month} - ${ev.title}`);
      world.sendMessage(`\n§6§l[EVENTO DEL MES: ${ev.month.toUpperCase()}]§r\n§e${ev.title}\n§7${ev.desc}\n`);
      if (ctx && typeof ctx.sendDiscordEvent === "function") {
        ctx.sendDiscordEvent("anuncios", `Evento del Mes (${ev.month}): ${ev.title}`, ev.desc, 15844367);
      }
    }
    goBack();
  });
}
