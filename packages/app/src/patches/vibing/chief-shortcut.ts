import type { KeyboardInputEvent } from "@/keyboard";
import { isEmbeddedFocusMode } from "./focus-mode";
import { getEmbeddedHostOrigin } from "./host-messages";

export function forwardChiefShortcut(event: KeyboardInputEvent): boolean {
  if (
    !(event.metaKey || event.ctrlKey) ||
    event.altKey ||
    event.shiftKey ||
    event.isComposing ||
    event.key.toLowerCase() !== "k"
  )
    return false;
  if (
    !isEmbeddedFocusMode ||
    typeof window === "undefined" ||
    window.parent === window ||
    (window.name !== "paseo-chief" && !window.name.startsWith("paseo-workspace:bots:"))
  )
    return false;

  if (!event.repeat) {
    const origin = getEmbeddedHostOrigin();
    // WKWebView can omit the referrer for Tauri's custom scheme. The message
    // carries no data and the host checks the focused frame's origin and source.
    window.parent.postMessage(
      { type: "paseo:toggle-chief" },
      origin && origin !== "null" ? origin : "*",
    );
  }
  return true;
}
