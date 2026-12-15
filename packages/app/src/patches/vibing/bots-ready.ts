import { useEffect } from "react";
import { isEmbeddedLiveDesignMessaging } from "./focus-mode";
import { getEmbeddedHostOrigin, subscribeToHostMessages } from "./host-messages";
import { useEmbeddedWorkspace } from "./workspace-boundary";

/** Report a mounted Bots surface, including its own loading or repair screen. */
export function EmbeddedBotsReady({ serverId }: { serverId: string }) {
  const bound = useEmbeddedWorkspace();
  const isBound = bound?.serverId === serverId;
  useEffect(() => {
    if (!isBound || isEmbeddedLiveDesignMessaging) return;
    const origin = getEmbeddedHostOrigin();
    if (!origin) return;

    const report = () => window.parent.postMessage({ type: "paseo:bots-ready" }, origin);
    const unsubscribe = subscribeToHostMessages(origin, (data) => {
      if (data.type === "space:paseo-bots-ready-request") report();
    });
    report();
    return unsubscribe;
  }, [isBound]);
  return null;
}
