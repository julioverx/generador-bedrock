import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - TRIBUNAL Y JUICIOS (CONSTITUCION v44)
// - Citizen complaints logged straight to #staff-log.
// - Admin sentences: Constitution Article + Prison Level + Bail.
// - Bail/Fine payment (by accused OR any friend/guarantor) goes
//   directly to the 3D Vault and auto-releases the prisoner!
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const CASES_KEY = "villa_tribunal_cases";
const BAIL_RELEASE_KEY = "villa_bail_releases";
const MAX_CASES = 30;

const ARTICLES = [
  "Art. 1.5 / 17.3 - RDM / Homicidio sin Pacto",
  "Art. 17.1 - Robo, Hurto o Broma Ilegal",
  "Art. 17.4 - Destruccion / Griefing de Parcela",
  "Art. 18.1 / 18.2 - Hacks / X-Ray / Dupes",
  "Art. 5.3 - Abuso de Autoridad Admin (OP)",
  "Art. 16 - Falta Menor / Obstruccion / AFK",
  "Art. 17.5 - Perjurio / Pruebas Falsas",
  "Otro Incumplimiento Constitucional"
];

let tribunalCtx = null;

function loadJson(key, fallback) {
  try {
    const raw = world.getDynamicProperty(key);
    if (!raw || typeof raw !== "string") return fallback;
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function saveJson(key, val) {
  try {
    world.setDynamicProperty(key, JSON.stringify(val));
  } catch (e) {}
}

function isPlainEmeraldBlock(item) {
  if (!item || item.typeId !== "minecraft:emerald_block") return false;
  if (item.nameTag) return false;
  try {
    const lore = item.getLore?.();
    if (Array.isArray(lore) && lore.length > 0) return false;
  } catch (e) {}
  return true;
}

function countEmeraldBlocks(player) {
  let total = 0;
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv) return 0;
    for (let i = 0; i < inv.size; i++) {
      const it = inv.getItem(i);
      if (isPlainEmeraldBlock(it)) total += it.amount;
    }
  } catch (e) {}
  return total;
}

function removeEmeraldBlocks(player, amount) {
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (!inv || countEmeraldBlocks(player) < amount) return false;
    let rem = amount;
    for (let i = 0; i < inv.size && rem > 0; i++) {
      const it = inv.getItem(i);
      if (!isPlainEmeraldBlock(it)) continue;
      if (it.amount <= rem) {
        rem -= it.amount;
        inv.setItem(i, undefined);
      } else {
        it.amount -= rem;
        inv.setItem(i, it);
        rem = 0;
      }
    }
    return rem === 0;
  } catch (e) {
    return false;
  }
}

function queueOfflineBailRelease(playerName) {
  const list = loadJson(BAIL_RELEASE_KEY, []);
  if (!list.includes(playerName)) {
    list.push(playerName);
    saveJson(BAIL_RELEASE_KEY, list);
  }
}

export function initTribunal(ctx) {
  tribunalCtx = ctx;

  world.afterEvents.playerSpawn.subscribe((event) => {
    system.runTimeout(() => {
      try {
        const p = event.player;
        if (!p || !p.isValid()) return;
        const list = loadJson(BAIL_RELEASE_KEY, []);
        if (!list.includes(p.name)) return;
        saveJson(BAIL_RELEASE_KEY, list.filter((n) => n !== p.name));
        if (tribunalCtx && typeof tribunalCtx.releasePlayer === "function") {
          tribunalCtx.releasePlayer(null, p);
          p.sendMessage("§a[TRIBUNAL] Tu fianza fue pagada mientras estabas desconectado. Quedas libre!");
        }
      } catch (e) {}
    }, 60);
  });
}

export function openTribunalPlayerMenu(player, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const cases = loadJson(CASES_KEY, []);
    const unpaid = cases.filter((c) => c.type === "sentencia" && c.status === "abierto" && c.bailBlocks > 0);
    const openComplaints = cases.filter((c) => c.type === "denuncia" && c.status === "abierto");
    const myPardonable = cases.filter((c) => isPardonableBy(c, player.name));

    const form = new ActionFormData();
    form.title("§4[TRIBUNAL Y JUICIOS]§r");
    form.body(
      `§fConstitucion Magna Villa Esmeralda\n` +
      `§7Sentencias con fianza/multa pendiente: §e${unpaid.length}\n` +
      `§7Denuncias en revision: §f${openComplaints.length}\n\n` +
      `§7Puedes denunciar, pagar fianza o (si eres la victima) perdonar y retirar cargos.`
    );

    const actions = [];
    form.button("§c[Presentar Denuncia Formal]", "textures/items/book_writable");
    actions.push("complaint");
    form.button(`§a[Pagar Fianza / Multa (${unpaid.length})]`, "textures/items/emerald");
    actions.push("bail");
    if (myPardonable.length > 0) {
      form.button(`§a[Perdonar / Retirar Cargos (${myPardonable.length})]`, "textures/items/heart_of_the_sea");
      actions.push("pardon");
    }
    form.button("§b[Ver Casos y Sentencias Activas]", "textures/items/paper");
    actions.push("docket");
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
    actions.push("back");

    const back = () => openTribunalPlayerMenu(player, goBack);
    showFormSafely(player, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];
      if (act === "complaint") openComplaintModal(player, back);
      else if (act === "bail") openTribunalBailMenu(player, back);
      else if (act === "pardon") openVictimPardonMenu(player, back);
      else if (act === "docket") openDocketListMenu(player, back);
      else if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

function isPardonableBy(c, playerName) {
  if (!c || c.status !== "abierto" || !playerName) return false;
  if (typeof c.article === "string" && c.article.includes("Art. 18.1")) return false; // State crime (hacks/dupes)
  const lower = playerName.toLowerCase();
  if (c.victim && String(c.victim).toLowerCase() === lower) return true;
  if (!c.victim && c.type === "denuncia" && c.reporter && String(c.reporter).toLowerCase() === lower) return true;
  return false;
}

function openVictimPardonMenu(victimPlayer, goBack) {
  const list = loadJson(CASES_KEY, []).filter((c) => isPardonableBy(c, victimPlayer.name));
  const form = new ActionFormData().title("§a[PERDON DE LA VICTIMA]§r");
  if (list.length === 0) {
    form.body("§7No tienes denuncias ni sentencias activas donde figures como victima.");
    form.button("§7[Volver]", "textures/items/arrow");
    showFormSafely(victimPlayer, form).then(() => goBack());
    return;
  }
  form.body("§fSolo TU como victima puedes retirar cargos, liberar de prision y anular la fianza:");
  for (const c of list) {
    const kind = c.type === "sentencia" ? "SENTENCIA" : "DENUNCIA";
    form.button(
      `§a[${kind}] #${c.id} - ${c.accused}\n§8${c.bailBlocks > 0 ? "Fianza: " + c.bailBlocks + " Bl. Em" : "Sin fianza"}`,
      "textures/items/emerald"
    );
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openVictimPardonMenu(victimPlayer, goBack);
  showFormSafely(victimPlayer, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection >= list.length) { goBack(); return; }
    confirmVictimPardon(victimPlayer, list[res.selection].id, back);
  });
}

function confirmVictimPardon(victimPlayer, caseId, goBack) {
  const cases = loadJson(CASES_KEY, []);
  const c = cases.find((x) => x.id === caseId && isPardonableBy(x, victimPlayer.name));
  if (!c) {
    victimPlayer.sendMessage("§e[TRIBUNAL] Ese caso ya fue cerrado o no te corresponde.");
    goBack();
    return;
  }

  const isSentence = c.type === "sentencia";
  const hasPrison = isSentence && c.prisonLevel > 0;
  const hasBail = isSentence && c.bailBlocks > 0;

  const modal = new ModalFormData()
    .title(`§a[ACUERDO / PERDON #${c.id}]§r`);

  const fieldKeys = [];
  if (isSentence) {
    if (hasPrison) {
      modal.toggle(`Liberar de prision (Nivel ${c.prisonLevel}) antes de tiempo`, false);
      fieldKeys.push("releasePrison");
    }
    if (hasBail) {
      modal.toggle(`Anular fianza / multa (${c.bailBlocks} Bl. Esmeralda)`, false);
      fieldKeys.push("waiveBail");
    }
    modal.toggle("Perdonar devolucion de loot (no exigir reembolso)", false);
    fieldKeys.push("waiveLoot");
    modal.textField("Condicion / nota del acuerdo (opcional)", "Ej: Que no me devuelva el loot, pero si cumple carcel", "");
    fieldKeys.push("note");
  } else {
    modal.toggle(`Retirar denuncia contra ${c.accused} por completo`, true);
    fieldKeys.push("dropComplaint");
    modal.toggle("Perdonar devolucion de loot (no exigir reembolso)", false);
    fieldKeys.push("waiveLoot");
    modal.textField("Condicion / nota del acuerdo (opcional)", "Ej: Lo arreglamos por voz", "");
    fieldKeys.push("note");
  }

  showFormSafely(victimPlayer, modal).then((res) => {
    if (!res || res.canceled || !res.formValues) { goBack(); return; }
    const vals = {};
    fieldKeys.forEach((k, idx) => { vals[k] = res.formValues[idx]; });

    const releasePrison = Boolean(vals.releasePrison);
    const waiveBail = Boolean(vals.waiveBail);
    const waiveLoot = Boolean(vals.waiveLoot);
    const dropComplaint = Boolean(vals.dropComplaint);
    const note = String(vals.note || "").trim().slice(0, 120);

    if (!releasePrison && !waiveBail && !waiveLoot && !dropComplaint) {
      victimPlayer.sendMessage("§e[TRIBUNAL] No marcaste ninguna opcion; el caso sigue sin cambios.");
      goBack();
      return;
    }

    const fresh = loadJson(CASES_KEY, []);
    const targetCase = fresh.find((x) => x.id === caseId && isPardonableBy(x, victimPlayer.name));
    if (!targetCase) {
      victimPlayer.sendMessage("§e[TRIBUNAL] Ese caso ya fue cerrado.");
      goBack();
      return;
    }

    const summaryParts = [];
    let releasedNow = false;
    let waivedBailAmt = 0;

    if (targetCase.type === "denuncia") {
      if (waiveLoot) {
        targetCase.lootWaived = true;
        summaryParts.push("Loot perdonado");
      }
      if (dropComplaint) {
        targetCase.status = "perdonado";
        targetCase.pardonedBy = victimPlayer.name;
        summaryParts.push("Denuncia retirada por completo");
      } else {
        summaryParts.push("Denuncia sigue abierta (solo perdon parcial)");
      }
    } else {
      if (waiveLoot) {
        targetCase.lootWaived = true;
        summaryParts.push("Loot perdonado (sin devolucion)");
      } else {
        summaryParts.push("Loot NO perdonado");
      }
      if (releasePrison && targetCase.prisonLevel > 0) {
        releasedNow = true;
        targetCase.prisonReleasedByVictim = true;
        targetCase.prisonLevel = 0;
        summaryParts.push("Liberado de prision");
      } else if (targetCase.prisonLevel > 0) {
        summaryParts.push(`Mantiene prision Nivel ${targetCase.prisonLevel}`);
      }
      if (waiveBail && targetCase.bailBlocks > 0) {
        waivedBailAmt = targetCase.bailBlocks;
        targetCase.bailBlocks = 0;
        summaryParts.push(`Fianza anulada (${waivedBailAmt} Bl. Em)`);
      } else if (targetCase.bailBlocks > 0) {
        summaryParts.push(`Mantiene fianza (${targetCase.bailBlocks} Bl. Em)`);
      }

      if (targetCase.prisonLevel <= 0 && targetCase.bailBlocks <= 0) {
        targetCase.status = "perdonado";
        targetCase.pardonedBy = victimPlayer.name;
      }
    }

    if (note) targetCase.pardonNote = note;
    saveJson(CASES_KEY, fresh);

    if (releasedNow) {
      const accusedOnline = world.getAllPlayers().find((p) => p && p.isValid() && p.name === targetCase.accused);
      if (accusedOnline && tribunalCtx && typeof tribunalCtx.releasePlayer === "function") {
        tribunalCtx.releasePlayer(null, accusedOnline);
        accusedOnline.sendMessage(`§a§l[PERDON!]§r §e${victimPlayer.name} §fte libero de prision en el caso #${targetCase.id}.`);
        try { accusedOnline.playSound("random.levelup", { volume: 1.0, pitch: 1.25 }); } catch (e) {}
      } else {
        queueOfflineBailRelease(targetCase.accused);
      }
    }

    const joined = summaryParts.join(" | ");
    try { victimPlayer.playSound("random.orb", { volume: 1.0, pitch: 1.2 }); } catch (e) {}
    world.sendMessage(
      `§a§l[ACUERDO / PERDON #${targetCase.id}]§r §e${victimPlayer.name} §fsobre §e${targetCase.accused}§f:\n` +
      `§7${joined}${note ? `\n§fNota: §7${note}` : ""}`
    );
    if (tribunalCtx && typeof tribunalCtx.sendDiscordEvent === "function") {
      tribunalCtx.sendDiscordEvent(
        "anuncios",
        `Acuerdo / Perdon de la Victima (#${targetCase.id})`,
        `**Victima:** ${victimPlayer.name}\n**Acusado:** ${targetCase.accused}\n**Falta:** ${targetCase.article}\n**Terminos:** ${joined}${note ? `\n**Nota:** ${note}` : ""}\n**Estado final:** ${targetCase.status === "perdonado" ? "Cerrado (Perdonado)" : "Parcial (sigue abierto)"}`,
        3066993
      );
    }
    goBack();
  });
}

function openComplaintModal(reporter, goBack) {
  const players = world.getAllPlayers().filter((p) => p && p.isValid());
  const names = players.map((p) => p.name);
  names.unshift("(Escribir nombre abajo)");

  const modal = new ModalFormData()
    .title("§c[DENUNCIA FORMAL]§r")
    .dropdown("Acusado (conectado)", names, 0)
    .textField("O escribe el nombre exacto del acusado", "Ej: NombreJugador", "")
    .dropdown("Articulo / Falta", ARTICLES, 0)
    .textField("Resumen breve (y si hay pruebas/video)", "Ej: Me mato sin duelo pactado", "");

  showFormSafely(reporter, modal).then((res) => {
    if (!res || res.canceled || !res.formValues) {
      goBack();
      return;
    }
    const pickIdx = Number(res.formValues[0]) || 0;
    const typedName = String(res.formValues[1] || "").trim();
    const accused = typedName || (pickIdx > 0 ? names[pickIdx] : "");
    const article = ARTICLES[Number(res.formValues[2]) || 0];
    const notes = String(res.formValues[3] || "").trim().slice(0, 140) || "Sin detalles adicionales";

    if (!accused) {
      reporter.sendMessage("§c[TRIBUNAL] Debes indicar el nombre del acusado.");
      goBack();
      return;
    }

    const cases = loadJson(CASES_KEY, []);
    const newCase = {
      id: `C${Date.now().toString().slice(-5)}`,
      type: "denuncia",
      status: "abierto",
      accused,
      reporter: reporter.name,
      victim: reporter.name,
      article,
      prisonLevel: 0,
      bailBlocks: 0,
      notes,
      createdAt: Date.now(),
      paidBy: ""
    };
    cases.unshift(newCase);
    if (cases.length > MAX_CASES) cases.length = MAX_CASES;
    saveJson(CASES_KEY, cases);

    reporter.sendMessage(`§a[TRIBUNAL] Denuncia §e#${newCase.id} §aregistrada y enviada a los Administradores.`);
    if (tribunalCtx && typeof tribunalCtx.sendDiscordEvent === "function") {
      tribunalCtx.sendDiscordEvent(
        "staff",
        `Nueva Denuncia Formal (#${newCase.id})`,
        `**Denunciante:** ${reporter.name}\n**Acusado:** ${accused}\n**Falta:** ${article}\n**Resumen:** ${notes}`,
        15105570
      );
    }
    goBack();
  });
}

export function openTribunalBailMenu(player, goBack) {
  const cases = loadJson(CASES_KEY, []);
  const unpaid = cases.filter((c) => c.type === "sentencia" && c.status === "abierto" && c.bailBlocks > 0);
  const form = new ActionFormData();
  form.title("§a[PAGAR FIANZA / MULTA]§r");
  if (unpaid.length === 0) {
    form.body("§7No hay fianzas ni multas pendientes por pagar.");
    form.button("§7[Volver]", "textures/items/arrow");
    showFormSafely(player, form).then(() => { if (typeof goBack === "function") goBack(); });
    return;
  }

  form.body(`§fTienes §a${countEmeraldBlocks(player)} Bloques de Esmeralda§f.\nElige el caso que deseas pagar (propio o de un amigo):`);
  for (const c of unpaid) {
    form.button(`§e#${c.id} ${c.accused} §a(${c.bailBlocks} Bl. Em)\n§8${c.article}`, "textures/items/emerald");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openTribunalBailMenu(player, goBack);
  showFormSafely(player, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection < unpaid.length) {
      confirmPayBail(player, unpaid[res.selection].id, back);
    } else if (typeof goBack === "function") {
      goBack();
    }
  });
}

function confirmPayBail(payer, caseId, goBack) {
  const cases = loadJson(CASES_KEY, []);
  const c = cases.find((x) => x.id === caseId && x.status === "abierto");
  if (!c) {
    payer.sendMessage("§e[TRIBUNAL] Ese caso ya fue pagado o cerrado.");
    goBack();
    return;
  }
  const form = new ActionFormData();
  form.title(`§a[FIANZA: #${c.id}]§r`);
  form.body(
    `§fAcusado: §e${c.accused}\n` +
    `§fFalta: §f${c.article}\n` +
    `§fPrision: §c${c.prisonLevel > 0 ? "Nivel " + c.prisonLevel : "Solo multa"}\n` +
    `§fMonto: §a${c.bailBlocks} Bloques de Esmeralda\n` +
    `§7Motivo: §f${c.notes}\n\n` +
    `§7Al pagar, los bloques van directo a la Boveda y el acusado queda §aLIBERADO§7.`
  );
  form.button(`§a[PAGAR ${c.bailBlocks} Bl. ESMERALDA]`, "textures/items/emerald");
  form.button("§7[Volver]", "textures/items/arrow");

  showFormSafely(payer, form).then((res) => {
    if (!res || res.canceled || res.selection !== 0) {
      goBack();
      return;
    }

    const freshCases = loadJson(CASES_KEY, []);
    const targetCase = freshCases.find((x) => x.id === caseId && x.status === "abierto");
    if (!targetCase) {
      payer.sendMessage("§e[TRIBUNAL] Ese caso ya fue pagado.");
      goBack();
      return;
    }

    if (!removeEmeraldBlocks(payer, targetCase.bailBlocks)) {
      payer.sendMessage(`§c[TRIBUNAL] Necesitas §a${targetCase.bailBlocks} Bloques de Esmeralda §cen tu inventario.`);
      goBack();
      return;
    }

    const finishSuccess = () => {
      targetCase.status = "pagado";
      targetCase.paidBy = payer.name;
      saveJson(CASES_KEY, freshCases);

      const accusedOnline = world.getAllPlayers().find((p) => p && p.isValid() && p.name === targetCase.accused);
      if (accusedOnline && targetCase.prisonLevel > 0 && tribunalCtx && typeof tribunalCtx.releasePlayer === "function") {
        tribunalCtx.releasePlayer(null, accusedOnline);
      } else if (targetCase.prisonLevel > 0) {
        queueOfflineBailRelease(targetCase.accused);
      }

      world.sendMessage(
        `§a[TRIBUNAL] §e${payer.name} §fpago la fianza/multa del caso §e#${targetCase.id} §f(${targetCase.accused}) por §a${targetCase.bailBlocks} Bloques de Esmeralda§f!`
      );
      if (tribunalCtx && typeof tribunalCtx.sendDiscordEvent === "function") {
        tribunalCtx.sendDiscordEvent(
          "anuncios",
          `Fianza / Multa Pagada (#${targetCase.id})`,
          `**Acusado:** ${targetCase.accused}\n**Pagado por:** ${payer.name}\n**Monto:** ${targetCase.bailBlocks} Bloques de Esmeralda -> Boveda\n**Estado:** Deuda saldada${targetCase.prisonLevel > 0 ? " y LIBERADO." : "."}`,
          3066993
        );
      }
      goBack();
    };

    if (tribunalCtx && typeof tribunalCtx.depositToVaultAsync === "function") {
      tribunalCtx.depositToVaultAsync("minecraft:emerald_block", targetCase.bailBlocks).then((vr) => {
        if (vr.deposited <= 0) {
          payer.runCommandAsync(`give @s emerald_block ${targetCase.bailBlocks}`).catch(() => {});
          payer.sendMessage("§c[TRIBUNAL] La Boveda no esta configurada o esta llena. Se devolvieron tus bloques.");
          goBack();
          return;
        }
        if (vr.overflow > 0) {
          payer.runCommandAsync(`give @s emerald_block ${vr.overflow}`).catch(() => {});
        }
        finishSuccess();
      }).catch(() => {
        payer.runCommandAsync(`give @s emerald_block ${targetCase.bailBlocks}`).catch(() => {});
        payer.sendMessage("§c[TRIBUNAL] Error al depositar en Boveda. Bloques devueltos.");
        goBack();
      });
    } else {
      finishSuccess();
    }
  });
}

function openDocketListMenu(player, goBack) {
  const cases = loadJson(CASES_KEY, []).filter((c) => c.status === "abierto").slice(0, 10);
  const body = cases.length === 0
    ? "§7No hay denuncias ni sentencias activas en este momento."
    : cases.map((c) =>
        `${c.type === "sentencia" ? "§4[SENTENCIA]" : "§e[DENUNCIA]"} §f#${c.id} - §e${c.accused}\n` +
        `  §7${c.article}\n` +
        (c.type === "sentencia"
          ? `  §fPrision: ${c.prisonLevel > 0 ? "Nivel " + c.prisonLevel : "No"} | Fianza: §a${c.bailBlocks} Bl. Em${c.lootWaived ? " §7(Loot perdonado)" : ""}`
          : `  §7Denuncio: ${c.reporter}${c.lootWaived ? " (Loot perdonado)" : ""}`) +
        (c.pardonNote ? `\n  §8Acuerdo: ${c.pardonNote}` : "")
      ).join("\n\n");

  const form = new ActionFormData()
    .title("§b[EXPEDIENTES ACTIVOS]§r")
    .body(body)
    .button("§7[Volver]", "textures/items/arrow");
  showFormSafely(player, form).then(() => goBack());
}

export function openAdminTribunalMenu(admin, callbacks, goBack) {
  try {
    if (!admin || !admin.isValid()) return;
    const cases = loadJson(CASES_KEY, []);
    const openComplaints = cases.filter((c) => c.type === "denuncia" && c.status === "abierto");
    const openSentences = cases.filter((c) => c.type === "sentencia" && c.status === "abierto");

    const form = new ActionFormData();
    form.title("§4[ADMIN - TRIBUNAL]§r");
    form.body(
      `§fDenuncias pendientes: §e${openComplaints.length}\n` +
      `§fSentencias activas: §c${openSentences.length}`
    );
    form.button("§4[Dictar Sentencia / Multa]", "textures/items/iron_sword");
    form.button(`§e[Revisar Denuncias (${openComplaints.length})]`, "textures/items/book_writable");
    form.button(`§b[Cerrar Sentencias (${openSentences.length})]`, "textures/items/paper");
    form.button("§7[Volver]", "textures/items/arrow");

    const back = () => openAdminTribunalMenu(admin, callbacks, goBack);
    showFormSafely(admin, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      if (res.selection === 0) openSentenceModal(admin, callbacks, "", 0, "", "", back);
      else if (res.selection === 1) openAdminComplaintsList(admin, callbacks, back);
      else if (res.selection === 2) openAdminSentencesList(admin, callbacks, back);
      else if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

function openSentenceModal(admin, callbacks, presetAccused, presetArtIdx, presetNotes, presetVictim, goBack) {
  const players = world.getAllPlayers().filter((p) => p && p.isValid());
  const names = players.map((p) => p.name);
  names.unshift("(Escribir nombre abajo)");

  const modal = new ModalFormData()
    .title("§4[DICTAR SENTENCIA]§r")
    .dropdown("Acusado conectado", names, 0)
    .textField("O nombre exacto", "Ej: NombreJugador", presetAccused)
    .dropdown("Articulo Constitucional", ARTICLES, presetArtIdx)
    .dropdown("Nivel de Prision", [
      "Solo Multa (Sin Carcel)",
      "Nivel 1 (Hierro)",
      "Nivel 2 (Hierro Irromp)",
      "Nivel 3 (Diamante)",
      "Nivel 4 (Netherite)",
      "Nivel 5 (Diamante Irromp)",
      "Nivel 6 (Netherite Irromp)"
    ], 0)
    .textField("Fianza / Multa en Bloques de Esmeralda (0 = sin fianza)", "Ej: 16", "16")
    .textField("Resolucion / Notas", "Motivo de la sentencia", presetNotes)
    .textField("Victima (puede perdonar y retirar cargos; vacio = Estado)", "Ej: NombreVictima", presetVictim || "");

  showFormSafely(admin, modal).then((res) => {
    if (!res || res.canceled || !res.formValues) {
      goBack();
      return;
    }
    const pickIdx = Number(res.formValues[0]) || 0;
    const typed = String(res.formValues[1] || "").trim();
    const accused = typed || (pickIdx > 0 ? names[pickIdx] : "");
    const article = ARTICLES[Number(res.formValues[2]) || 0];
    const prisonLevel = Number(res.formValues[3]) || 0;
    const bailBlocks = Math.max(0, parseInt(String(res.formValues[4] || "0").trim(), 10) || 0);
    const notes = String(res.formValues[5] || "").trim().slice(0, 140) || "Resolucion judicial oficial";
    const victim = String(res.formValues[6] || "").trim();

    if (!accused) {
      admin.sendMessage("§c[TRIBUNAL] Debes indicar el acusado.");
      goBack();
      return;
    }

    const cases = loadJson(CASES_KEY, []);
    const s = {
      id: `S${Date.now().toString().slice(-5)}`,
      type: "sentencia",
      status: "abierto",
      accused,
      reporter: admin.name,
      victim,
      article,
      prisonLevel,
      bailBlocks,
      notes,
      createdAt: Date.now(),
      paidBy: ""
    };
    cases.unshift(s);
    if (cases.length > MAX_CASES) cases.length = MAX_CASES;
    saveJson(CASES_KEY, cases);

    if (prisonLevel > 0 && callbacks && typeof callbacks.jailPlayer === "function") {
      const target = world.getAllPlayers().find((p) => p && p.isValid() && p.name === accused);
      if (target) {
        callbacks.jailPlayer(admin, target, `preso_nivel${prisonLevel}`);
      } else {
        admin.sendMessage(`§e[TRIBUNAL] ${accused} no esta conectado; aplica la etiqueta preso_nivel${prisonLevel} cuando entre.`);
      }
    }

    world.sendMessage(
      `\n§4§l[SENTENCIA JUDICIAL #${s.id}]§r\n` +
      `§fAcusado: §e${accused}\n` +
      `§fFalta: §7${article}\n` +
      `§fCondena: §c${prisonLevel > 0 ? "Prision Nivel " + prisonLevel : "Solo multa"} §7| Fianza/Multa: §a${bailBlocks > 0 ? bailBlocks + " Bl. Esmeralda" : "Sin fianza"}\n` +
      `§7Nota: §f${notes}\n`
    );

    const sendDisc = (callbacks && callbacks.sendDiscordEvent) || (tribunalCtx && tribunalCtx.sendDiscordEvent);
    if (typeof sendDisc === "function") {
      sendDisc(
        "anuncios",
        `Sentencia Oficial del Tribunal (#${s.id})`,
        `**Juez:** ${admin.name}\n**Acusado:** ${accused}\n**Falta:** ${article}\n**Prision:** ${prisonLevel > 0 ? "Nivel " + prisonLevel : "Solo multa"}\n**Fianza / Multa:** ${bailBlocks > 0 ? bailBlocks + " Bloques de Esmeralda" : "Sin fianza"}\n**Nota:** ${notes}`,
        15158332
      );
    }
    goBack();
  });
}

function openAdminComplaintsList(admin, callbacks, goBack) {
  const cases = loadJson(CASES_KEY, []);
  const list = cases.filter((c) => c.type === "denuncia" && c.status === "abierto");
  const form = new ActionFormData().title("§e[DENUNCIAS PENDIENTES]§r");
  if (list.length === 0) {
    form.body("§7No hay denuncias pendientes.");
    form.button("§7[Volver]", "textures/items/arrow");
    showFormSafely(admin, form).then(() => goBack());
    return;
  }
  form.body("§fElige una denuncia para revisarla:");
  for (const c of list) {
    form.button(`§e#${c.id} ${c.accused}\n§8Denuncio: ${c.reporter}`, "textures/items/paper");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openAdminComplaintsList(admin, callbacks, goBack);
  showFormSafely(admin, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection >= list.length) { goBack(); return; }
    const c = list[res.selection];
    const detail = new ActionFormData()
      .title(`§e[DENUNCIA #${c.id}]§r`)
      .body(`§fAcusado: §e${c.accused}\n§fDenuncio: §f${c.reporter}\n§fFalta: §f${c.article}\n§fResumen: §7${c.notes}`)
      .button("§4[Dictar Sentencia]", "textures/items/iron_sword")
      .button("§7[Desestimar / Cerrar]", "textures/blocks/barrier")
      .button("§7[Volver]", "textures/items/arrow");

    showFormSafely(admin, detail).then((dRes) => {
      if (!dRes || dRes.canceled || dRes.selection === 2) { back(); return; }
      const fresh = loadJson(CASES_KEY, []);
      const idx = fresh.findIndex((x) => x.id === c.id);
      if (dRes.selection === 0) {
        if (idx !== -1) { fresh[idx].status = "cerrado"; saveJson(CASES_KEY, fresh); }
        const artIdx = Math.max(0, ARTICLES.indexOf(c.article));
        openSentenceModal(admin, callbacks, c.accused, artIdx, c.notes, c.victim || c.reporter || "", back);
      } else {
        if (idx !== -1) { fresh[idx].status = "cerrado"; saveJson(CASES_KEY, fresh); }
        admin.sendMessage(`§e[TRIBUNAL] Denuncia #${c.id} cerrada.`);
        back();
      }
    });
  });
}

function openAdminSentencesList(admin, callbacks, goBack) {
  const cases = loadJson(CASES_KEY, []);
  const list = cases.filter((c) => c.type === "sentencia" && c.status === "abierto");
  const form = new ActionFormData().title("§b[SENTENCIAS ACTIVAS]§r");
  if (list.length === 0) {
    form.body("§7No hay sentencias activas.");
    form.button("§7[Volver]", "textures/items/arrow");
    showFormSafely(admin, form).then(() => goBack());
    return;
  }
  form.body("§fPulsa una sentencia para marcarla como cerrada/saldada:");
  for (const c of list) {
    form.button(`§c#${c.id} ${c.accused} (${c.bailBlocks} Bl. Em)`, "textures/items/paper");
  }
  form.button("§7[Volver]", "textures/items/arrow");

  const back = () => openAdminSentencesList(admin, callbacks, goBack);
  showFormSafely(admin, form).then((res) => {
    if (!res || res.canceled || res.selection === undefined) return;
    if (res.selection >= list.length) { goBack(); return; }
    const target = list[res.selection];
    const fresh = loadJson(CASES_KEY, []);
    const idx = fresh.findIndex((x) => x.id === target.id);
    if (idx !== -1) {
      fresh[idx].status = "cerrado";
      saveJson(CASES_KEY, fresh);
      admin.sendMessage(`§a[TRIBUNAL] Sentencia #${target.id} (${target.accused}) cerrada.`);
    }
    back();
  });
}
