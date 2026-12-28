import { world, system } from "@minecraft/server";
import { http, HttpRequest, HttpHeader, HttpRequestMethod } from "@minecraft/server-net";

const KEY_PUBLIC = "villa_discord_webhook_public";
const KEY_STAFF = "villa_discord_webhook_staff";
const MIN_INTERVAL_MS = 800;

const lastSendAt = {
  public: 0,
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

function getWebhookUrl(channel) {
  try {
    const key = channel === "staff" ? KEY_STAFF : KEY_PUBLIC;
    const val = world.getDynamicProperty(key);
    return isValidDiscordWebhook(val) ? val.trim() : null;
  } catch (e) {
    return null;
  }
}

function sendEmbed(channel, title, description, color) {
  try {
    const url = getWebhookUrl(channel);
    if (!url) return;

    const now = Date.now();
    const bucket = channel === "staff" ? "staff" : "public";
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

      if (action === "public") {
        if (!isValidDiscordWebhook(arg)) {
          console.warn("[DISCORD] URL invalida. Debe empezar por https://discord.com/api/webhooks/");
          return;
        }
        world.setDynamicProperty(KEY_PUBLIC, arg);
        console.warn("[DISCORD] Webhook PUBLICO guardado correctamente. Enviando prueba...");
        sendEmbed("public", "Villa Esmeralda Conectado", "El canal publico de anuncios en vivo ha sido configurado correctamente.", 3066993);
      } else if (action === "staff") {
        if (!isValidDiscordWebhook(arg)) {
          console.warn("[DISCORD] URL invalida. Debe empezar por https://discord.com/api/webhooks/");
          return;
        }
        world.setDynamicProperty(KEY_STAFF, arg);
        console.warn("[DISCORD] Webhook STAFF guardado correctamente. Enviando prueba...");
        sendEmbed("staff", "Villa Esmeralda Staff Conectado", "El canal privado de seguridad y auditoria ha sido configurado correctamente.", 15158332);
      } else if (action === "test") {
        const hasPub = Boolean(getWebhookUrl("public"));
        const hasStaff = Boolean(getWebhookUrl("staff"));
        if (!hasPub && !hasStaff) {
          console.warn("[DISCORD] No hay ningun webhook configurado todavia.");
          return;
        }
        if (hasPub) sendEmbed("public", "Prueba de Conexion", "Webhook publico funcionando en PebbleHost BDS.", 3447003);
        if (hasStaff) sendEmbed("staff", "Prueba de Conexion (Staff)", "Webhook de staff funcionando en PebbleHost BDS.", 15844367);
        console.warn(`[DISCORD] Pruebas enviadas (public=${hasPub}, staff=${hasStaff}).`);
      } else if (action === "status") {
        const pubStatus = getWebhookUrl("public") ? "CONFIGURADO" : "NO CONFIGURADO";
        const staffStatus = getWebhookUrl("staff") ? "CONFIGURADO" : "NO CONFIGURADO";
        console.warn(`[DISCORD] Estado -> Publico: ${pubStatus} | Staff: ${staffStatus}`);
      } else if (action === "clear") {
        world.setDynamicProperty(KEY_PUBLIC, undefined);
        world.setDynamicProperty(KEY_STAFF, undefined);
        console.warn("[DISCORD] Ambos webhooks han sido eliminados.");
      } else {
        console.warn("[DISCORD] Uso: scriptevent villa:discord_config <public <url> | staff <url> | test | status | clear>");
      }
      return;
    }

    if (event.id === "villa:discord") {
      const raw = (event.message || "").trim();
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || typeof data !== "object") return;
      const ch = data.channel === "staff" ? "staff" : "public";
      sendEmbed(ch, data.title, data.description, data.color);
    }
  } catch (e) {}
});
