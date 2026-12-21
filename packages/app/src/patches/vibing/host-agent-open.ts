import { router, type Href } from "expo-router";
import { useSessionStore } from "@/stores/session-store";
import { isEmbeddedFocusMode, isEmbeddedTasksView } from "./focus-mode";
import { getEmbeddedHostOrigin } from "./host-messages";
import { embeddedWorkspaceRoute } from "./workspace-boundary";

export const HOST_OPEN_AGENT = "paseo:open-agent";

/**
 * Hands an agent card click from an embedded plugin screen (such as Better Paseo's Tasks board)
 * to the embedding Space App Vibing host so it can switch to the owning feature worktree and open
 * the chat in Bots.
 */
export function openAgentInEmbeddedHost(input: { serverId: string; agentId: string }): boolean {
  if (!isEmbeddedFocusMode) return false;
  const origin = getEmbeddedHostOrigin();
  if (!origin) return false;

  const session = useSessionStore.getState().sessions[input.serverId];
  const agent = session?.agents.get(input.agentId) ?? session?.agentDetails.get(input.agentId);
  const workspace = agent?.workspaceId ? session?.workspaces?.get(agent.workspaceId) : undefined;
  const cwd = agent?.cwd ?? workspace?.workspaceDirectory ?? null;

  window.parent.postMessage(
    {
      type: HOST_OPEN_AGENT,
      agentId: input.agentId,
      cwd,
    },
    origin,
  );

  if (!isEmbeddedTasksView) {
    const route = embeddedWorkspaceRoute();
    if (route) router.replace(route as Href);
  }
  return true;
}
