import path from "node:path";
import type { ManagedAgent } from "../../server/agent/agent-manager.js";
import type { PersistedWorkspaceRecord } from "../../server/workspace-registry.js";

export function getWorktreeActivity(
  agents: ReadonlyArray<
    Pick<
      ManagedAgent,
      | "id"
      | "cwd"
      | "workspaceId"
      | "lifecycle"
      | "activeTurnId"
      | "internal"
      | "pendingPermissions"
    >
  >,
  workspaces: ReadonlyArray<
    Pick<PersistedWorkspaceRecord, "workspaceId" | "cwd" | "worktreeRoot" | "archivedAt">
  >,
  hasRelatedWork: (agentId: string) => boolean = () => false,
) {
  const workspacesById = new Map(workspaces.map((workspace) => [workspace.workspaceId, workspace]));
  const runningPaths = new Set<string>();
  const needsInputPaths = new Set<string>();
  for (const agent of agents) {
    if (agent.internal) continue;
    const needsInput = agent.pendingPermissions.size > 0;
    const running =
      agent.lifecycle === "running" || Boolean(agent.activeTurnId) || hasRelatedWork(agent.id);
    if (!running && !needsInput) continue;
    const workspace = agent.workspaceId ? workspacesById.get(agent.workspaceId) : undefined;
    if (workspace?.archivedAt) continue;
    const root = path.resolve(workspace?.worktreeRoot ?? workspace?.cwd ?? agent.cwd);
    if (running) runningPaths.add(root);
    if (needsInput) needsInputPaths.add(root);
  }
  return { runningPaths: [...runningPaths], needsInputPaths: [...needsInputPaths] };
}
