import { world } from "@minecraft/server";

/**
 * Sends a structured event to the optional VillaEsmeralda_Discord_BP companion pack
 * via scriptevent. Safe no-op if the Discord companion pack is not installed.
 */
export function sendDiscordEvent(channel, title, description, colorInt = 3066993) {
  try {
    const cleanTitle = String(title || "Villa Esmeralda").replace(/§./g, "").slice(0, 180);
    const cleanDesc = String(description || "").replace(/§./g, "").slice(0, 900);
    const payload = JSON.stringify({
      channel: channel === "staff" ? "staff" : "public",
      title: cleanTitle,
      description: cleanDesc,
      color: Number.isFinite(colorInt) ? colorInt : 3066993
    });
    const dim = world.getDimension("overworld");
    dim.runCommandAsync(`scriptevent villa:discord ${payload}`).catch(() => {});
  } catch (e) {}
}
