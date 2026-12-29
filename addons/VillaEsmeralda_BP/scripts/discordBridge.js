import { world } from "@minecraft/server";

const ALLOWED_CHANNELS = new Set(["anuncios", "avisos", "votaciones", "staff", "public"]);

/**
 * Sends a structured event to the optional VillaEsmeralda_Discord_BP companion pack
 * via scriptevent. Safe no-op if the Discord companion pack is not installed.
 * Supported channels: "anuncios", "avisos" (alias "public"), "votaciones", "staff".
 */
export function sendDiscordEvent(channel, title, description, colorInt = 3066993) {
  try {
    const rawCh = ALLOWED_CHANNELS.has(channel) ? channel : "avisos";
    const resolvedCh = rawCh === "public" ? "avisos" : rawCh;
    const cleanTitle = String(title || "Villa Esmeralda").replace(/§./g, "").slice(0, 180);
    const cleanDesc = String(description || "").replace(/§./g, "").slice(0, 1500);
    const payload = JSON.stringify({
      channel: resolvedCh,
      title: cleanTitle,
      description: cleanDesc,
      color: Number.isFinite(colorInt) ? colorInt : 3066993
    });
    const dim = world.getDimension("overworld");
    dim.runCommandAsync(`scriptevent villa:discord ${payload}`).catch(() => {});
  } catch (e) {}
}
