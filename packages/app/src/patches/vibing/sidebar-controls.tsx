import { type ReactNode } from "react";
import { isEmbeddedFocusMode } from "./focus-mode";

export function EmbeddedPluginHeader({
  pluginId,
  children,
}: {
  pluginId: string;
  children: ReactNode;
}) {
  if (isEmbeddedFocusMode && pluginId === "paseo-bots") return null;
  return children;
}
