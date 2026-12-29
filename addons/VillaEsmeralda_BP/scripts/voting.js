import { world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { showFormSafely } from "./escribanoUi.js";

// ============================================================
// VILLA ESMERALDA - VOTACIONES IN-GAME (CONECTADAS A DISCORD)
// Admin creates 2-4 option polls; 1 changeable vote per player while open.
// Auto-posts opening and final results to Discord channel #votaciones.
// Zero emojis, plain Mojang text, vanilla Bedrock icons.
// ============================================================

const POLL_KEY = "villa_poll_state";

function getPollState() {
  try {
    const raw = world.getDynamicProperty(POLL_KEY);
    if (!raw || typeof raw !== "string") return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.question || !Array.isArray(parsed.options) || parsed.options.length < 2) {
      return null;
    }
    if (!parsed.votes || typeof parsed.votes !== "object") parsed.votes = {};
    return parsed;
  } catch (e) {
    return null;
  }
}

function savePollState(state) {
  try {
    world.setDynamicProperty(POLL_KEY, state ? JSON.stringify(state) : "");
  } catch (e) {}
}

export function isPollOpen() {
  const s = getPollState();
  return Boolean(s && s.status === "open");
}

function makeBar(count, total, width = 10) {
  const ratio = total > 0 ? Math.max(0, Math.min(1, count / total)) : 0;
  const filled = Math.round(ratio * width);
  return `§b[${"|".repeat(filled)}§8${"-".repeat(width - filled)}§b]§r`;
}

function tallyPoll(poll) {
  const counts = poll.options.map(() => 0);
  let total = 0;
  for (const val of Object.values(poll.votes || {})) {
    const idx = Number(val);
    if (Number.isInteger(idx) && idx >= 0 && idx < counts.length) {
      counts[idx]++;
      total++;
    }
  }
  const maxCount = Math.max(0, ...counts);
  const winners = [];
  if (total > 0) {
    counts.forEach((c, i) => {
      if (c === maxCount) winners.push(poll.options[i]);
    });
  }
  return { counts, total, maxCount, winners };
}

export function openVotingPlayerMenu(player, goBack) {
  try {
    if (!player || !player.isValid()) return;
    const poll = getPollState();
    const form = new ActionFormData();
    form.title("§d[VOTACIONES DE LA VILLA]§r");

    if (!poll) {
      form.body("§7No hay ninguna votacion activa en este momento.\n\n§fCuando administracion abra una encuesta, te avisaremos aqui y en §b#votaciones§f.");
      form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
      showFormSafely(player, form).then(() => {
        if (typeof goBack === "function") goBack();
      });
      return;
    }

    const { counts, total, winners } = tallyPoll(poll);
    const myVote = poll.votes[player.name];

    if (poll.status === "open") {
      let body = `§e[VOTACION ABIERTA]\n§f${poll.question}\n§7Votos totales: §a${total}\n\n`;
      poll.options.forEach((opt, i) => {
        const pct = total > 0 ? Math.round((counts[i] / total) * 100) : 0;
        const mine = myVote === i ? " §a[TU VOTO]" : "";
        body += `§f${i + 1}. ${opt}${mine}\n  ${makeBar(counts[i], total)} §e${pct}% §7(${counts[i]})\n`;
      });
      body += `\n§7Puedes cambiar tu voto mientras la encuesta siga abierta.`;
      form.body(body);

      poll.options.forEach((opt, i) => {
        const mark = myVote === i ? "§a[TU VOTO] " : "§f";
        form.button(`${mark}${opt}`, myVote === i ? "textures/items/emerald" : "textures/items/paper");
      });
      form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");

      showFormSafely(player, form).then((res) => {
        if (!res || res.canceled || res.selection === undefined) return;
        if (res.selection < poll.options.length) {
          const cur = getPollState();
          if (cur && cur.status === "open") {
            cur.votes[player.name] = res.selection;
            savePollState(cur);
            try { player.playSound("random.orb", { volume: 0.9, pitch: 1.3 }); } catch (e) {}
            player.sendMessage(`§d[VOTACION] §fRegistraste tu voto por: §a${cur.options[res.selection]}`);
          }
          openVotingPlayerMenu(player, goBack);
        } else if (typeof goBack === "function") {
          goBack();
        }
      });
      return;
    }

    // Closed poll summary
    let body = `§7[ULTIMA VOTACION CERRADA]\n§f${poll.question}\n§7Total de votos: §e${total}\n\n`;
    poll.options.forEach((opt, i) => {
      const pct = total > 0 ? Math.round((counts[i] / total) * 100) : 0;
      body += `§f${i + 1}. ${opt}\n  ${makeBar(counts[i], total)} §e${pct}% §7(${counts[i]})\n`;
    });
    if (winners.length === 1) {
      body += `\n§aGanador: §e${winners[0]}`;
    } else if (winners.length > 1) {
      body += `\n§eEmpate: §f${winners.join(" / ")}`;
    } else {
      body += `\n§7Sin votos registrados.`;
    }
    form.body(body);
    form.button(goBack ? "§7[Volver]" : "§c[Cerrar]", goBack ? "textures/items/arrow" : "textures/blocks/barrier");
    showFormSafely(player, form).then(() => {
      if (typeof goBack === "function") goBack();
    });
  } catch (e) {}
}

export function openAdminVotingMenu(admin, ctx, goBack) {
  try {
    if (!admin || !admin.isValid()) return;
    const poll = getPollState();
    const open = Boolean(poll && poll.status === "open");
    const { counts, total, winners } = poll ? tallyPoll(poll) : { counts: [], total: 0, winners: [] };

    let body = open
      ? `§aVOTACION ABIERTA\n§f${poll.question}\n§7Votos actuales: §e${total}`
      : poll
        ? `§7Ultima cerrada: §f${poll.question}\n§7Total votos: §e${total}`
        : `§7No hay ninguna votacion registrada todavia.`;

    const form = new ActionFormData();
    form.title("§d[ADMIN: VOTACIONES]§r");
    form.body(body);

    const actions = [];
    form.button("§a[Crear Nueva Votacion]", "textures/items/book_writable");
    actions.push("create");
    if (open) {
      form.button("§b[Ver Resultados en Vivo]", "textures/items/paper");
      actions.push("view");
      form.button("§c[Cerrar y Publicar Resultado]", "textures/items/emerald");
      actions.push("close");
    }
    form.button("§7[Volver]", "textures/items/arrow");
    actions.push("back");

    const back = () => openAdminVotingMenu(admin, ctx, goBack);
    showFormSafely(admin, form).then((res) => {
      if (!res || res.canceled || res.selection === undefined) return;
      const act = actions[res.selection];
      if (act === "create") {
        openCreatePollModal(admin, ctx, back);
      } else if (act === "view") {
        openVotingPlayerMenu(admin, back);
      } else if (act === "close") {
        const cur = getPollState();
        if (!cur || cur.status !== "open") {
          back();
          return;
        }
        cur.status = "closed";
        cur.closedAt = Date.now();
        savePollState(cur);

        const resTally = tallyPoll(cur);
        const resultLabel = resTally.winners.length === 1
          ? `Ganador: ${resTally.winners[0]}`
          : resTally.winners.length > 1
            ? `Empate: ${resTally.winners.join(" / ")}`
            : "Sin votos registrados";

        const chatLines = cur.options.map((opt, i) => {
          const pct = resTally.total > 0 ? Math.round((resTally.counts[i] / resTally.total) * 100) : 0;
          return `  §f${opt}: §e${resTally.counts[i]} (${pct}%)`;
        }).join("\n");

        world.sendMessage(
          `\n§d§l===========================================§r\n` +
          `§e§l[VOTACION FINALIZADA]§r\n` +
          `§f${cur.question}\n` +
          `${chatLines}\n` +
          `§a${resultLabel} §7(${resTally.total} votos)\n` +
          `§d===========================================§r\n`
        );
        for (const p of world.getAllPlayers()) {
          try { p.playSound("random.levelup", { volume: 0.9, pitch: 1.2 }); } catch (e) {}
        }

        if (ctx && typeof ctx.sendDiscordEvent === "function") {
          const dcLines = cur.options.map((opt, i) => {
            const pct = resTally.total > 0 ? Math.round((resTally.counts[i] / resTally.total) * 100) : 0;
            return `- **${opt}**: ${resTally.counts[i]} voto(s) (${pct}%)`;
          }).join("\n");
          ctx.sendDiscordEvent(
            "votaciones",
            `Resultado Oficial: ${cur.question}`,
            `${dcLines}\n\n**${resultLabel}** (Total: ${resTally.total} votos)`,
            3066993
          );
        }
        back();
      } else if (typeof goBack === "function") {
        goBack();
      }
    });
  } catch (e) {}
}

function openCreatePollModal(admin, ctx, goBack) {
  const modal = new ModalFormData()
    .title("§d[NUEVA VOTACION]§r")
    .textField("Pregunta para la Villa:", "Ej: Que hacemos este sabado?", "")
    .textField("Opcion 1 (obligatoria):", "Ej: Boxeo 2v2", "")
    .textField("Opcion 2 (obligatoria):", "Ej: La Niebla", "")
    .textField("Opcion 3 (opcional):", "", "")
    .textField("Opcion 4 (opcional):", "", "");

  showFormSafely(admin, modal).then((res) => {
    if (!res || res.canceled || !res.formValues) {
      goBack();
      return;
    }
    const question = String(res.formValues[0] || "").trim().slice(0, 120);
    const options = [1, 2, 3, 4]
      .map((i) => String(res.formValues[i] || "").trim().slice(0, 50))
      .filter((s) => s.length > 0);

    if (!question || options.length < 2) {
      admin.sendMessage("§c[VOTACION] Debes escribir una pregunta y al menos 2 opciones.");
      goBack();
      return;
    }

    const state = {
      id: `poll_${Date.now()}`,
      question,
      options,
      votes: {},
      status: "open",
      createdBy: admin.name,
      createdAt: Date.now(),
      closedAt: 0
    };
    savePollState(state);

    world.sendMessage(
      `\n§d§l===========================================§r\n` +
      `§e§l[NUEVA VOTACION ABIERTA!]§r\n` +
      `§f${question}\n` +
      options.map((o, i) => `  §7${i + 1}. §f${o}`).join("\n") +
      `\n§aVota ahora en: §eReloj > [Votacion ACTIVA!]\n` +
      `§d===========================================§r\n`
    );
    for (const p of world.getAllPlayers()) {
      try { p.playSound("block.bell.hit", { volume: 0.9, pitch: 1.1 }); } catch (e) {}
    }

    if (ctx && typeof ctx.sendDiscordEvent === "function") {
      const dcOpts = options.map((o, i) => `${i + 1}. **${o}**`).join("\n");
      ctx.sendDiscordEvent(
        "votaciones",
        `Nueva Votacion Abierta: ${question}`,
        `${dcOpts}\n\n*Entra a Minecraft y vota en **Reloj > [Votacion ACTIVA!]** (1 voto por jugador).*`,
        3447003
      );
    }

    goBack();
  });
}
