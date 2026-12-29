import { world, system } from "@minecraft/server";
import { http, HttpRequest, HttpHeader, HttpRequestMethod } from "@minecraft/server-net";

const KEY_ANUNCIOS = "villa_discord_webhook_anuncios";
const KEY_AVISOS = "villa_discord_webhook_avisos";
const KEY_VOTACIONES = "villa_discord_webhook_votaciones";
const KEY_STAFF = "villa_discord_webhook_staff";
const KEY_PUBLIC_LEGACY = "villa_discord_webhook_public";
const MIN_INTERVAL_MS = 800;

const lastSendAt = {
  anuncios: 0,
  avisos: 0,
  votaciones: 0,
  staff: 0
};

function isValidDiscordWebhook(url) {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith("https://discord.com/api/webhooks/") ||
    trimmed.startsWith("https://discordapp.com/api/webhooks/")
  );
}

function readWebhookKey(key) {
  try {
    const val = world.getDynamicProperty(key);
    return isValidDiscordWebhook(val) ? val.trim() : null;
  } catch (e) {
    return null;
  }
}

function normalizeChannel(channel) {
  if (channel === "staff") return "staff";
  if (channel === "votaciones") return "votaciones";
  if (channel === "anuncios") return "anuncios";
  return "avisos"; // "avisos", "public", or default
}

function getWebhookUrl(channel) {
  const ch = normalizeChannel(channel);
  if (ch === "staff") {
    return readWebhookKey(KEY_STAFF);
  }
  if (ch === "votaciones") {
    return (
      readWebhookKey(KEY_VOTACIONES) ||
      readWebhookKey(KEY_ANUNCIOS) ||
      readWebhookKey(KEY_AVISOS) ||
      readWebhookKey(KEY_PUBLIC_LEGACY)
    );
  }
  if (ch === "anuncios") {
    return (
      readWebhookKey(KEY_ANUNCIOS) ||
      readWebhookKey(KEY_AVISOS) ||
      readWebhookKey(KEY_PUBLIC_LEGACY)
    );
  }
  return (
    readWebhookKey(KEY_AVISOS) ||
    readWebhookKey(KEY_PUBLIC_LEGACY) ||
    readWebhookKey(KEY_ANUNCIOS)
  );
}

function sendEmbed(channel, title, description, color) {
  try {
    const bucket = normalizeChannel(channel);
    const url = getWebhookUrl(bucket);
    if (!url) return;

    const now = Date.now();
    if (now - lastSendAt[bucket] < MIN_INTERVAL_MS) return;
    lastSendAt[bucket] = now;

    const req = new HttpRequest(url);
    req.method = HttpRequestMethod.Post;
    req.timeout = 10;
    req.headers = [
      new HttpHeader("Content-Type", "application/json")
    ];
    req.body = JSON.stringify({
      username: "Villa Esmeralda",
      embeds: [
        {
          title: String(title || "Villa Esmeralda").slice(0, 250),
          description: String(description || "").slice(0, 1800),
          color: Number.isFinite(color) ? color : 3066993,
          timestamp: new Date().toISOString()
        }
      ]
    });

    http.request(req).then((res) => {
      if (res.status < 200 || res.status >= 300) {
        console.warn(`[DISCORD] Error HTTP ${res.status} en canal '${bucket}'.`);
      }
    }).catch((err) => {
      console.warn(`[DISCORD] Fallo al enviar webhook (${bucket}): ${err}`);
    });
  } catch (e) {
    console.warn(`[DISCORD] Error interno: ${e}`);
  }
}

system.afterEvents.scriptEventReceive.subscribe((event) => {
  try {
    if (event.id === "villa:discord_config") {
      const raw = (event.message || "").trim();
      const match = raw.match(/^(\S+)(?:\s+([\s\S]+))?$/);
      const action = match ? match[1].toLowerCase() : "status";
      const arg = match && match[2] ? match[2].trim() : "";

      if (action === "anuncios") {
        if (!isValidDiscordWebhook(arg)) {
          console.warn("[DISCORD] URL invalida. Debe empezar por https://discord.com/api/webhooks/");
          return;
        }
        world.setDynamicProperty(KEY_ANUNCIOS, arg);
        console.warn("[DISCORD] Webhook ANUNCIOS guardado correctamente. Enviando prueba...");
        sendEmbed("anuncios", "Villa Esmeralda - #anuncios Conectado", "Aqui recibiras actualizaciones del mod, eventos mensuales, Carta de Fin de Ano y grandes anuncios.", 15844367);
      } else if (action === "avisos" || action === "public") {
        if (!isValidDiscordWebhook(arg)) {
          console.warn("[DISCORD] URL invalida. Debe empezar por https://discord.com/api/webhooks/");
          return;
        }
        world.setDynamicProperty(KEY_AVISOS, arg);
        console.warn("[DISCORD] Webhook AVISOS guardado correctamente. Enviando prueba...");
        sendEmbed("avisos", "Villa Esmeralda - #avisos-servidor Conectado", "Aqui recibiras avisos diarios: Ministro, Encargos Urgentes, Airdrops, La Niebla, Pasaporte y Resumen Semanal.", 3066993);
      } else if (action === "votaciones") {
        if (!isValidDiscordWebhook(arg)) {
          console.warn("[DISCORD] URL invalida. Debe empezar por https://discord.com/api/webhooks/");
          return;
        }
        world.setDynamicProperty(KEY_VOTACIONES, arg);
        console.warn("[DISCORD] Webhook VOTACIONES guardado correctamente. Enviando prueba...");
        sendEmbed("votaciones", "Villa Esmeralda - #votaciones Conectado", "Aqui se publicaran las encuestas creadas desde Minecraft y sus resultados finales.", 3447003);
      } else if (action === "staff") {
        if (!isValidDiscordWebhook(arg)) {
          console.warn("[DISCORD] URL invalida. Debe empezar por https://discord.com/api/webhooks/");
          return;
        }
        world.setDynamicProperty(KEY_STAFF, arg);
        console.warn("[DISCORD] Webhook STAFF guardado correctamente. Enviando prueba...");
        sendEmbed("staff", "Villa Esmeralda Staff Conectado", "El canal privado de seguridad y auditoria ha sido configurado correctamente.", 15158332);
      } else if (action === "test") {
        const tests = [
          { key: KEY_ANUNCIOS, ch: "anuncios", title: "Prueba #anuncios", desc: "Canal de anuncios y changelog funcionando.", color: 15844367, delay: 0 },
          { key: KEY_AVISOS, ch: "avisos", title: "Prueba #avisos-servidor", desc: "Canal de avisos del servidor funcionando.", color: 3066993, delay: 10 },
          { key: KEY_VOTACIONES, ch: "votaciones", title: "Prueba #votaciones", desc: "Canal de votaciones in-game funcionando.", color: 3447003, delay: 20 },
          { key: KEY_STAFF, ch: "staff", title: "Prueba #staff-log", desc: "Canal privado de staff funcionando.", color: 15158332, delay: 30 }
        ];
        const hasLegacy = Boolean(readWebhookKey(KEY_PUBLIC_LEGACY));
        let sent = 0;
        for (const t of tests) {
          if (readWebhookKey(t.key)) {
            sent++;
            system.runTimeout(() => sendEmbed(t.ch, t.title, t.desc, t.color), t.delay);
          }
        }
        if (sent === 0 && hasLegacy) {
          sendEmbed("avisos", "Prueba (webhook legacy)", "Canal publico legacy funcionando. Configura anuncios, avisos y votaciones para separar los canales.", 3447003);
          sent = 1;
        }
        if (sent === 0) {
          console.warn("[DISCORD] No hay ningun webhook configurado todavia.");
        } else {
          console.warn(`[DISCORD] Enviando ${sent} prueba(s) escalonada(s)...`);
        }
      } else if (action === "status") {
        const st = (k) => (readWebhookKey(k) ? "CONFIGURADO" : "NO CONFIGURADO");
        const leg = readWebhookKey(KEY_PUBLIC_LEGACY) ? " | LegacyPublic: ACTIVO" : "";
        console.warn(
          `[DISCORD] Anuncios: ${st(KEY_ANUNCIOS)} | Avisos: ${st(KEY_AVISOS)} | Votaciones: ${st(KEY_VOTACIONES)} | Staff: ${st(KEY_STAFF)}${leg}`
        );
      } else if (action === "clear") {
        world.setDynamicProperty(KEY_ANUNCIOS, undefined);
        world.setDynamicProperty(KEY_AVISOS, undefined);
        world.setDynamicProperty(KEY_VOTACIONES, undefined);
        world.setDynamicProperty(KEY_STAFF, undefined);
        world.setDynamicProperty(KEY_PUBLIC_LEGACY, undefined);
        console.warn("[DISCORD] Todos los webhooks han sido eliminados.");
      } else {
        console.warn("[DISCORD] Uso: scriptevent villa:discord_config <anuncios|avisos|votaciones|staff <url> | test | status | clear>");
      }
      return;
    }

    if (event.id === "villa:discord") {
      const raw = (event.message || "").trim();
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || typeof data !== "object") return;
      const ch = normalizeChannel(data.channel);
      sendEmbed(ch, data.title, data.description, data.color);
    }
  } catch (e) {}
});
