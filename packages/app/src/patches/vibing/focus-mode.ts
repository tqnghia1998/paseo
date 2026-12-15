export function shouldUseEmbeddedLiveDesignMessaging(
  isEmbeddedFocusMode: boolean,
  search: string,
): boolean {
  return isEmbeddedFocusMode && new URLSearchParams(search).get("embedded-live-design") === "1";
}

export const isEmbeddedFocusMode = process.env.EXPO_PUBLIC_PASEO_EMBEDDED_FOCUS === "true";

function embeddedMessagingSearch(): string {
  if (!isEmbeddedFocusMode || typeof window === "undefined") return "";
  if (typeof window.name === "string" && window.name.startsWith("paseo-workspace:live-design:"))
    return "?embedded-live-design=1";
  return window.location.search;
}

export const isEmbeddedLiveDesignMessaging = shouldUseEmbeddedLiveDesignMessaging(
  isEmbeddedFocusMode,
  embeddedMessagingSearch(),
);

export function shouldUseEmbeddedChiefView(
  embedded: boolean,
  isFramed: boolean,
  search: string,
): boolean {
  return embedded && isFramed && new URLSearchParams(search).get("view") === "chief";
}

export function shouldUseEmbeddedTasksView(
  embedded: boolean,
  isFramed: boolean,
  search: string,
  frameName = "",
): boolean {
  return (
    embedded &&
    isFramed &&
    (frameName === "paseo-global:tasks" || new URLSearchParams(search).get("view") === "tasks")
  );
}

// The compact Chief chat is its own framed entry (`/?view=chief`); a top-level tab never qualifies.
export const isEmbeddedChiefView = shouldUseEmbeddedChiefView(
  isEmbeddedFocusMode,
  typeof window !== "undefined" && window.parent !== window,
  typeof window !== "undefined" ? window.location.search : "",
);
export const isEmbeddedTasksView = shouldUseEmbeddedTasksView(
  isEmbeddedFocusMode,
  typeof window !== "undefined" && window.parent !== window,
  typeof window !== "undefined" ? window.location.search : "",
  typeof window !== "undefined" && typeof window.name === "string" ? window.name : "",
);
export const isEmbeddedMockPickerView =
  isEmbeddedFocusMode &&
  typeof window !== "undefined" &&
  window.parent !== window &&
  new URLSearchParams(window.location.search).get("view") === "mock-picker";

export function preserveEmbeddedLiveDesignMessagingQuery(route: string, enabled: boolean): string {
  return enabled ? `${route}${route.includes("?") ? "&" : "?"}embedded-live-design=1` : route;
}

export function selectEmbeddedFocusMode<T>(embedded: T, standard: T): T {
  return isEmbeddedFocusMode ? embedded : standard;
}

// Bots owns conversation navigation. Keep only global appearance/settings and chat actions.
export function isEmbeddedShortcutAllowed(action: string): boolean {
  if (!isEmbeddedFocusMode) return true;
  const composerAction =
    action.startsWith("paseo/message-input.") || action === "paseo/agent.interrupt";
  // Chief and the Mock picker occupy their own routes.
  if (isEmbeddedChiefView || isEmbeddedMockPickerView) return composerAction;
  const appAction = [
    "paseo/theme.cycle",
    "paseo/settings.toggle",
    "paseo/shortcuts-dialog.toggle",
  ].includes(action);
  if (isEmbeddedTasksView) return appAction;
  return (
    appAction ||
    composerAction ||
    action === "paseo/command-center.toggle" ||
    action === "paseo/command-center.files"
  );
}
