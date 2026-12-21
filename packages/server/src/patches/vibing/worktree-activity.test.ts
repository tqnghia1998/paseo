import { expect, it } from "vitest";
import express from "express";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import pino from "pino";
import { AgentManager } from "../../server/agent/agent-manager.js";
import type { WorkspaceRegistry } from "../../server/workspace-registry.js";
import { registerWorktreeRoutes } from "./worktree-runtime.js";
import { getWorktreeActivity } from "./worktree-activity.js";

function withNoPendingInput<T extends object>(
  agent: T,
): T & { pendingPermissions: Map<string, never> } {
  return Object.assign({}, agent, { pendingPermissions: new Map<string, never>() });
}

it("reports live worktree activity without a connected workspace iframe", () => {
  const agents = [
    {
      id: "agent-1",
      cwd: "/repo/src",
      workspaceId: "ws",
      lifecycle: "running",
      activeTurnId: "turn",
    },
    { id: "agent-2", cwd: "/idle", lifecycle: "idle", activeTurnId: null },
    { id: "agent-3", cwd: "/legacy", lifecycle: "idle", activeTurnId: "still-open" },
    { id: "agent-4", cwd: "/helper", lifecycle: "running", activeTurnId: "hidden", internal: true },
    {
      id: "agent-5",
      cwd: "/repo",
      workspaceId: "ws",
      lifecycle: "running",
      activeTurnId: "second",
    },
  ] as const;
  expect(
    getWorktreeActivity(agents.map(withNoPendingInput), [
      { workspaceId: "ws", cwd: "/repo", worktreeRoot: "/repo", archivedAt: null },
    ]).runningPaths,
  ).toEqual(["/repo", "/legacy"]);
});

it("does not report idle agents or agents owned by an archived workspace", () => {
  expect(
    getWorktreeActivity(
      [
        {
          id: "agent-6",
          cwd: "/repo",
          workspaceId: "ws",
          lifecycle: "running",
          activeTurnId: "turn",
        },
        { id: "agent-7", cwd: "/idle", lifecycle: "idle", activeTurnId: null },
      ].map(withNoPendingInput),
      [{ workspaceId: "ws", cwd: "/repo", worktreeRoot: null, archivedAt: "2026-10-12" }],
    ).runningPaths,
  ).toEqual([]);
});

it("reports background work and provider subagents after their parent turn ends", () => {
  const agents = [
    {
      id: "parent",
      cwd: "/repo/nested",
      workspaceId: "feature",
      lifecycle: "idle",
      activeTurnId: null,
    },
    { id: "sibling", cwd: "/other", lifecycle: "idle", activeTurnId: null },
    { id: "internal", cwd: "/hidden", lifecycle: "idle", activeTurnId: null, internal: true },
  ] as const;
  const workspaces = [
    { workspaceId: "feature", cwd: "/repo", worktreeRoot: "/repo", archivedAt: null },
  ];
  const working = new Set(["parent", "internal"]);
  const snapshot = () =>
    getWorktreeActivity(agents.map(withNoPendingInput), workspaces, (id) => working.has(id))
      .runningPaths;
  expect(snapshot()).toEqual(["/repo"]);
  working.delete("parent");
  expect(snapshot()).toEqual([]);
  working.add("sibling");
  expect(snapshot()).toEqual(["/other"]);
});

it("serves background and nested provider activity without any iframe connected", async () => {
  let backgroundCount = 0;
  const runningParents = new Set<string>();
  const pendingPermissions = new Map();
  const parent = {
    id: "parent",
    cwd: "/repo/src",
    workspaceId: "ws",
    lifecycle: "idle",
    activeTurnId: null,
  };
  const app = express();
  registerWorktreeRoutes({
    app,
    token: "test-token",
    logger: pino({ enabled: false }),
    agentManager: {
      listAgents: () =>
        [
          { ...parent, pendingPermissions: new Map() },
          { ...parent, id: "child", pendingPermissions },
          {
            ...parent,
            id: "hidden",
            cwd: "/hidden",
            workspaceId: undefined,
            internal: true,
            pendingPermissions,
          },
          {
            ...parent,
            id: "archived",
            cwd: "/archived",
            workspaceId: "archived",
            pendingPermissions,
          },
        ] as ReturnType<AgentManager["listAgents"]>,
      getAgentBackgroundWorkSummary: () =>
        backgroundCount ? { count: backgroundCount } : undefined,
      getRunningSubagentParentIds: () => runningParents,
    },
    workspaceRegistry: {
      listAll: async () =>
        [
          { workspaceId: "ws", cwd: "/repo/src", worktreeRoot: "/repo", archivedAt: null },
          {
            workspaceId: "archived",
            cwd: "/archived",
            worktreeRoot: "/archived",
            archivedAt: "2026-10-12",
          },
        ] as Awaited<ReturnType<WorkspaceRegistry["listAll"]>>,
    },
    cleanupWorktrees: async () => {},
    stopWorktrees: async () => {},
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/worktrees/activity`;
  const read = async () => {
    const response = await fetch(url, {
      headers: { "x-paseo-worktree-cleanup-token": "test-token" },
    });
    expect(response.status).toBe(200);
    return response.json();
  };
  try {
    expect(await read()).toEqual({ runningPaths: [], needsInputPaths: [] });
    pendingPermissions.set("question", { id: "question" });
    expect(await read()).toEqual({ runningPaths: [], needsInputPaths: ["/repo"] });
    backgroundCount = 1;
    expect(await read()).toEqual({ runningPaths: ["/repo"], needsInputPaths: ["/repo"] });
    backgroundCount = 0;
    runningParents.add("parent");
    expect(await read()).toEqual({ runningPaths: ["/repo"], needsInputPaths: ["/repo"] });
    runningParents.delete("parent");
    runningParents.add("other");
    expect(await read()).toEqual({ runningPaths: [], needsInputPaths: ["/repo"] });
    pendingPermissions.clear();
    expect(await read()).toEqual({ runningPaths: [], needsInputPaths: [] });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it("collects running parents in one pass even with deep delegation and cycles", () => {
  let reads = 0;
  const agents = new Map();
  function add(id: string, parent?: string, lifecycle = "idle", internal = false) {
    agents.set(id, {
      id,
      lifecycle,
      internal,
      get labels() {
        reads++;
        return { "paseo.parent-agent-id": parent };
      },
    });
  }
  for (let i = 0; i < 500; i++) add(String(i), i ? String(i - 1) : undefined);
  add("active", "499", "running");
  add("hidden", "inactive", "running", true);
  add("inactive");
  add("a", "b");
  add("b", "a");
  add("provider", "a");
  add("background", "root");
  add("root");
  const manager = Object.assign(Object.create(AgentManager.prototype), {
    agents,
    runningProviderSubagents: new Map([["provider", new Set(["nested"])]]),
    backgroundWork: { summary: (id: string) => (id === "background" ? { count: 1 } : undefined) },
  }) as AgentManager;
  const parents = manager.getRunningSubagentParentIds();
  expect(reads).toBeLessThanOrEqual(agents.size);
  expect(parents).toEqual(
    new Set([...Array.from({ length: 500 }, (_, i) => String(i)), "provider", "a", "b", "root"]),
  );
});
