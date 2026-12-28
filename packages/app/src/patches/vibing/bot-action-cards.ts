import type { StreamItem } from "@/types/stream";

// Cards the user has to see or act on. The Bots plugin's own chat never folded them, so the
// native Bots chat must not hide them inside a finished turn either.
const BOT_ACTION_CARDS = new Set([
  "proposal",
  "app-sign-in",
  "interaction",
  "interaction-reference",
  "bot-handoff",
]);

export function isBotActionCard(item: StreamItem): boolean {
  return (
    item.kind === "plugin" && item.pluginId === "paseo-bots" && BOT_ACTION_CARDS.has(item.itemKind)
  );
}
