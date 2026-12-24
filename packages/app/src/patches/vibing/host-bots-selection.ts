import { getEmbeddedHostOrigin } from "./host-messages";
import { isEmbeddedFocusMode } from "./focus-mode";
import { isWeb } from "@/constants/platform";

interface BotsSelection {
  agentId?: string;
  draft?: { botId: string; draftId: string };
}

let selection: BotsSelection | undefined;

function isHostedBotsFrame(): boolean {
  return (
    isWeb &&
    isEmbeddedFocusMode &&
    window.parent !== window &&
    window.name.startsWith("paseo-workspace:bots:")
  );
}

export function readHostedBotsSelection(): BotsSelection | undefined {
  return selection;
}

// Capture before folder entry replaces the URL with the Bots route.
export function initializeHostedBotsSelection(): void {
  if (!isHostedBotsFrame()) return;
  selection = undefined;
  try {
    const value: unknown = JSON.parse(
      new URLSearchParams(window.location.search).get("botsSelection") ?? "null",
    );
    if (!value || typeof value !== "object") return;
    const agentId =
      "agentId" in value && typeof value.agentId === "string" ? value.agentId : undefined;
    const draft = "draft" in value ? value.draft : undefined;
    if (
      draft &&
      typeof draft === "object" &&
      "botId" in draft &&
      typeof draft.botId === "string" &&
      "draftId" in draft &&
      typeof draft.draftId === "string"
    ) {
      selection = { agentId, draft: { botId: draft.botId, draftId: draft.draftId } };
    } else if (agentId) {
      selection = { agentId };
    }
  } catch {
    // Fall back to local history when the incoming selection is malformed.
  }
}

export function saveHostedBotsSelection(next: BotsSelection): void {
  if (!isHostedBotsFrame()) return;
  const origin = getEmbeddedHostOrigin();
  selection = next;
  // Tauri can have an opaque parent origin. Only navigation IDs are sent;
  // Vibing checks the sending frame and its loopback origin before saving.
  window.parent.postMessage(
    { type: "paseo:bots-selection", selection: next },
    origin && origin !== "null" && !origin.startsWith("tauri:") ? origin : "*",
  );
}
