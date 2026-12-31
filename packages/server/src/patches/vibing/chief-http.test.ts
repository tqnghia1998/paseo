import express from "express";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, test, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { registerChiefRoutes } from "./chief-http.js";
import { createChiefTools } from "./chief-tools.js";
import { ChiefProviderUnavailableError, type createChiefSession } from "./chief-session.js";

const disposals: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  for (const dispose of disposals.splice(0).toReversed()) await dispose();
});
const apps = [
  { id: "app", name: "App", gitRepo: "", workspaces: [{ id: "branch/one", name: "Feature" }] },
];
async function fixture(handoffs?: Parameters<typeof registerChiefRoutes>[0]["handoffs"]) {
  const app = express();
  const router = express.Router();
  app.use("/api/chief", express.json({ limit: "2mb" }), router);
  const tools = createChiefTools();
  const connect = vi.fn(async () => ({
    protocol: 1,
    status: "ready",
    policy: "chief-v1",
    serverId: "fixture",
    agentId: "agent",
    workspaceId: "workspace",
    cwd: "/fixture",
    provider: "claude",
  }));
  const isConnected = vi.fn(() => true);
  const agentId = vi.fn(() => "agent");
  const notifyChief = vi.fn(async (_text: string) => true);
  const ready = vi.fn(() => true);
  const restart = vi.fn(async () => ({
    protocol: 1,
    status: "ready",
    policy: "chief-v1",
    serverId: "fixture",
    agentId: "fresh-agent",
    workspaceId: "workspace",
    cwd: "/fixture",
    provider: "claude",
  }));
  const setPromptConfig = vi.fn();
  const setProviderConfig = vi.fn();
  const finishRestart = vi.fn(async (_id: string) => {});
  const applyPromptConfig = vi.fn(async () => ({
    applied: "live" as const,
    hasPendingReload: false,
  }));
  const flushPendingPromptReload = vi.fn(async () => false);
  const hasPendingPromptReload = vi.fn(() => false);
  const pendingProviderSwitch = vi.fn<
    () => { agentId: string; provider: string; generation: number } | null
  >(() => null);
  const session = {
    connect,
    restart,
    finishRestart,
    isConnected,
    agentId,
    agentToken: () => "fixture-agent-token",
    setPromptConfig,
    setProviderConfig,
    applyPromptConfig,
    flushPendingPromptReload,
    hasPendingPromptReload,
    pendingProviderSwitch,
    defaultPersona: () => "Default Chief persona",
  } as unknown as ReturnType<typeof createChiefSession>;
  const chats = {
    list: vi.fn(async () => ({ total: 0, chats: [] })),
    read: vi.fn(async (): Promise<unknown> => ({ chat: { id: "c" }, messages: [] })),
    remove: vi.fn(async () => ({ deleted: ["c"], skipped: [] })),
    send: vi.fn(async () => ({ ok: true })),
    pendingInput: vi.fn(async (_id: string) => ({ requests: [] })),
    respond: vi.fn(async (_id: string, _request: string, _digest: string, _response: unknown) => ({
      ok: true,
    })),
    notifyPending: vi.fn(async () => {}),
  };
  registerChiefRoutes({
    router,
    hostToken: "fixture-host-token",
    session,
    tools,
    ready,
    notifyChief,
    handoffs,
    chats: chats as never,
  });
  const server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  disposals.push(async () => {
    tools.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chief`;
  const host = (route: string, body: unknown) =>
    fetch(url + route, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-paseo-worktree-cleanup-token": "fixture-host-token",
      },
      body: JSON.stringify(body),
    });
  return {
    url,
    host,
    connect,
    restart,
    finishRestart,
    isConnected,
    ready,
    tools,
    chats,
    notifyChief,
    agentId,
    setPromptConfig,
    setProviderConfig,
    applyPromptConfig,
    flushPendingPromptReload,
    hasPendingPromptReload,
    pendingProviderSwitch,
  };
}

test("cold plugin startup returns starting without attempting Chief launch", async () => {
  const { host, connect, ready } = await fixture();
  ready.mockReturnValue(false);
  const response = await host("/connect", { apps });
  expect(await response.json()).toEqual({ status: "starting" });
  expect(connect).not.toHaveBeenCalled();
});

test("connect reports a missing Claude provider distinctly and other failures generically", async () => {
  const { host, connect } = await fixture();
  connect.mockRejectedValueOnce(new ChiefProviderUnavailableError());
  const missing = await host("/connect", { apps });
  expect(missing.status).toBe(200);
  expect(await missing.json()).toEqual({ status: "unavailable", reason: "provider-unavailable" });
  connect.mockRejectedValueOnce(new Error("Provider 'claude' is not available."));
  const failed = await host("/connect", { apps });
  expect(failed.status).toBe(503);
  expect(await failed.json()).toEqual({ error: "Chief session unavailable" });
});

test("restart is host-only, needs a connected Chief and answers with the fresh descriptor", async () => {
  const { url, host, restart, isConnected } = await fixture();
  // Neither the agent's capability nor no capability at all can ask for a restart.
  for (const headers of [
    { authorization: "Bearer fixture-agent-token" },
    {} as Record<string, string>,
  ]) {
    const refused = await fetch(url + "/restart", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: "{}",
    });
    expect(refused.status).toBe(403);
  }
  expect(restart).not.toHaveBeenCalled();
  isConnected.mockReturnValueOnce(false);
  expect((await host("/restart", {})).status).toBe(503);
  expect(restart).not.toHaveBeenCalled();
  const fresh = await host("/restart", {});
  expect(fresh.status).toBe(200);
  expect(await fresh.json()).toMatchObject({ status: "ready", agentId: "fresh-agent" });
  expect(restart).toHaveBeenCalledTimes(1);
});

test("restart reports an unavailable provider without clearing tools and other failures generically", async () => {
  const { host, restart, tools } = await fixture();
  const reset = vi.spyOn(tools, "reset");
  restart.mockRejectedValueOnce(new ChiefProviderUnavailableError());
  const unavailable = await host("/restart", { provider: "antigravity", deferCleanup: true });
  expect(await unavailable.json()).toEqual({
    status: "unavailable",
    reason: "provider-unavailable",
  });
  expect(reset).not.toHaveBeenCalled();
  restart.mockRejectedValueOnce(new Error("boom"));
  const failed = await host("/restart", {});
  expect(failed.status).toBe(503);
  expect(JSON.stringify(await failed.json())).not.toContain("boom");
});

test("the host can defer cleanup and acknowledge the replacement by agent ID", async () => {
  const { url, host, restart, finishRestart } = await fixture();
  const agentId = "4d8de5fc-1580-4eb5-97d0-b4e36f7f1876";
  expect((await host("/restart", { deferCleanup: true })).status).toBe(200);
  expect(restart).toHaveBeenCalledWith({ deferCleanup: true });
  expect((await host("/restart/finish", { agentId: "invalid" })).status).toBe(400);
  const refused = await fetch(url + "/restart/finish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agentId }),
  });
  expect(refused.ok).toBe(false);
  expect(finishRestart).not.toHaveBeenCalled();
  expect((await host("/restart/finish", { agentId })).status).toBe(200);
  expect(finishRestart).toHaveBeenCalledExactlyOnceWith(agentId);
});

test("restart answers the host requests the old conversation was waiting on as unknown", async () => {
  const { host, tools } = await fixture();
  await host("/connect", { apps });
  const waiting = tools.openWorkspace({
    appId: "app",
    workspaceId: "branch/one",
    destination: "bots",
  });
  await host("/restart", {});
  expect(await waiting).toEqual({ outcome: "unknown" });
});

test("chat routes are host-only, need a connected Chief and validate their input", async () => {
  const { url, host, chats, isConnected } = await fixture();
  for (const route of ["/chats/list", "/chats/read", "/chats/delete", "/chats/send"]) {
    for (const headers of [
      { authorization: "Bearer fixture-agent-token" },
      {} as Record<string, string>,
    ]) {
      const refused = await fetch(url + route, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: "{}",
      });
      expect(refused.status, route).toBe(403);
    }
  }
  expect(chats.list).not.toHaveBeenCalled();
  isConnected.mockReturnValueOnce(false);
  expect((await host("/chats/list", {})).status).toBe(503);
  // Unknown keys, empty ids and oversize input are refused before anything runs.
  expect((await host("/chats/list", { extra: 1 })).status).toBe(400);
  expect((await host("/chats/read", {})).status).toBe(400);
  expect((await host("/chats/delete", { chatIds: [] })).status).toBe(400);
  expect((await host("/chats/delete", { chatIds: Array(101).fill("a") })).status).toBe(400);
  expect((await host("/chats/send", { chatId: "a", text: "x".repeat(4001) })).status).toBe(400);
  expect(chats.remove).not.toHaveBeenCalled();
  expect(chats.send).not.toHaveBeenCalled();
});

test("chat routes answer through the chats module, and a missing chat is a 404", async () => {
  const { host, chats } = await fixture();
  expect(await (await host("/chats/list", { status: "idle" })).json()).toEqual({
    total: 0,
    chats: [],
  });
  expect(chats.list).toHaveBeenCalledWith({ status: "idle" });
  expect(await (await host("/chats/delete", { chatIds: ["c"] })).json()).toEqual({
    deleted: ["c"],
    skipped: [],
  });
  expect(chats.remove).toHaveBeenCalledWith(["c"]);
  expect(await (await host("/chats/send", { chatId: "c", text: "hi" })).json()).toEqual({
    ok: true,
  });
  chats.read.mockResolvedValueOnce(null);
  expect((await host("/chats/read", { chatId: "nope" })).status).toBe(404);
  chats.list.mockRejectedValueOnce(new Error("secret detail"));
  const failed = await host("/chats/list", {});
  expect(failed.status).toBe(503);
  expect(JSON.stringify(await failed.json())).not.toContain("secret detail");
});

test("a cold same-port runtime refuses navigation polling until host reconciliation", async () => {
  const { host, isConnected } = await fixture();
  isConnected.mockReturnValue(false);
  expect((await host("/navigation/poll", { apps })).status).toBe(503);
});

test("agent and host capabilities cannot substitute for one another", async () => {
  const { url, host, connect } = await fixture();
  expect(
    (
      await fetch(url + "/connect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-paseo-worktree-cleanup-token": "fixture-agent-token",
        },
        body: JSON.stringify({ apps }),
      })
    ).status,
  ).toBe(403);
  expect(connect).not.toHaveBeenCalled();
  expect(
    (
      await fetch(url + "/mcp", {
        method: "POST",
        headers: { Authorization: "Bearer fixture-host-token" },
      })
    ).status,
  ).toBe(401);
  expect((await host("/connect", { apps })).status).toBe(200);
  expect(
    (
      await host("/navigation/poll", {
        apps: [{ ...apps[0], workspaces: [{ id: "bad\nidentity", name: "Name" }] }],
      })
    ).status,
  ).toBe(400);
});

test("open_feature carries a preparation diagnostic through the HTTP and MCP boundaries", async () => {
  const { url, host } = await fixture();
  await host("/connect", { apps });
  const client = new Client({ name: "chief-fixture", version: "1" });
  disposals.push(() => client.close());
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer fixture-agent-token" } },
    }),
  );
  const opening = client.callTool({
    name: "open_feature",
    arguments: { appId: "app", branch: "feat/protocol-0.9" },
  });
  let request: { id: string } | undefined;
  await vi.waitFor(async () => {
    const body = (await (await host("/navigation/poll", { apps })).json()) as {
      requests: Array<{ id: string }>;
    };
    request ??= body.requests[0];
    expect(request).toMatchObject({ kind: "open-branch" });
  });
  const error = "Branch 'feat/protocol-0.9' is already checked out at '/repo-worktrees/p09'.";
  const ack = await host(`/navigation/${request!.id}`, {
    outcome: "unavailable",
    reason: "failed",
    error,
  });
  expect(ack.status).toBe(200);
  expect(JSON.stringify(await opening)).toContain(error);
});

test("stateless MCP lists the host tools and navigation awaits an authenticated host ack", async () => {
  const { url, host } = await fixture();
  await host("/connect", { apps });
  const client = new Client({ name: "chief-fixture", version: "1" });
  disposals.push(() => client.close());
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer fixture-agent-token" } },
    }),
  );
  expect((await client.listTools()).tools.map((tool) => tool.name).sort()).toEqual([
    "list_apps",
    "list_workspaces",
    "open_feature",
    "open_workspace",
    "resolve_merge_request",
    "vibing_api",
    "vibing_api_catalog",
    "vibing_api_result",
  ]);
  // Without a configured Vibing backend the relay tools report a generic error.
  vi.stubEnv("PASEO_CHIEF_BACKEND_URL", "");
  const offline = await client.callTool({
    name: "vibing_api",
    arguments: { method: "GET", path: "/api/apps/live" },
  });
  vi.unstubAllEnvs();
  expect(offline.isError).toBe(true);
  expect(JSON.stringify(offline)).toContain("Vibing API is not connected");
  expect(JSON.stringify(offline)).not.toContain("fixture-host-token");
  const inventory = await client.callTool({ name: "list_apps", arguments: {} });
  expect(JSON.stringify(inventory)).toContain("App");
  const navigating = client.callTool({
    name: "open_workspace",
    arguments: { appId: "app", workspaceId: "branch/one", destination: "vscode" },
  });
  let request: { id: string; kind: string } | undefined;
  await vi.waitFor(async () => {
    const response = await host("/navigation/poll", { apps });
    const body = (await response.json()) as {
      requests: Array<{ id: string; kind: string }>;
      handoffs: unknown[];
    };
    expect(body.handoffs).toEqual([]);
    request ??= body.requests[0];
    expect(request).toBeDefined();
  });
  expect(request!.kind).toBe("navigate");
  expect((await host(`/navigation/${request!.id}`, { outcome: "resolved" })).status).toBe(409);
  const ack = await host(`/navigation/${request!.id}`, { outcome: "opened" });
  expect(await ack.json()).toEqual({ success: true });
  expect(JSON.stringify(await navigating)).toContain("opened");
});

test("merge request resolution round-trips through the host and the poll lists handoffs", async () => {
  const handoff = {
    chatId: "6f1c3b0e-8f6a-4a52-9a3f-0c1d2e3f4a5b",
    appId: "app",
    workspaceId: "branch/one",
    bot: "Reviewer",
    title: "Reviewer · Review !12",
    status: "working",
    createdAt: "2026-11-07T00:00:00.000Z",
  };
  const handoffs = {
    list: vi.fn(async () => [handoff]),
    startFeatureTask: vi.fn(),
    checkFeatureTask: vi.fn(async (chatId: string) => ({ chatId, status: "idle" })),
  } as unknown as NonNullable<Parameters<typeof registerChiefRoutes>[0]["handoffs"]>;
  const { url, host } = await fixture(handoffs);
  await host("/connect", { apps });
  const client = new Client({ name: "chief-fixture", version: "1" });
  disposals.push(() => client.close());
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer fixture-agent-token" } },
    }),
  );
  const names = (await client.listTools()).tools.map((tool) => tool.name);
  expect(names).toEqual(expect.arrayContaining(["start_feature_task", "check_feature_task"]));
  expect(names).not.toContain("ask_feature_bot");
  const mrUrl = "https://git.example.test/team/repo/-/merge_requests/12";
  const resolving = client.callTool({ name: "resolve_merge_request", arguments: { url: mrUrl } });
  let request: { id: string } | undefined;
  await vi.waitFor(async () => {
    const body = (await (await host("/navigation/poll", { apps })).json()) as {
      requests: Array<{ id: string }>;
      handoffs: unknown[];
    };
    expect(body.handoffs).toEqual([handoff]);
    request ??= body.requests[0];
    expect(request).toEqual({ id: expect.any(String), kind: "resolve-merge-request", url: mrUrl });
  });
  const ack = await host(`/navigation/${request!.id}`, {
    outcome: "unavailable",
    reason: "not-found",
  });
  expect(ack.status).toBe(200);
  expect(JSON.stringify(await resolving)).toContain("not-found");
  expect(
    JSON.stringify(
      await client.callTool({ name: "check_feature_task", arguments: { chatId: handoff.chatId } }),
    ),
  ).toContain("idle");
  expect((await fetch(url + "/review/mcp", { method: "POST" })).status).toBe(404);
});

test("Bot native pending-input and response routes remain host-only and preserve the exact request digest", async () => {
  const { host, url, chats } = await fixture();
  for (const route of ["/chats/pending-input", "/chats/respond"])
    expect(
      (
        await fetch(url + route, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
      ).status,
    ).toBe(403);
  expect((await host("/chats/pending-input", { chatId: "c" })).status).toBe(200);
  expect(chats.pendingInput).toHaveBeenCalledWith("c");
  const digest = "a".repeat(64);
  const response = { behavior: "deny", message: "Keep the current state" };
  expect(
    (await host("/chats/respond", { chatId: "c", requestId: "p", requestDigest: digest, response }))
      .status,
  ).toBe(200);
  expect(chats.respond).toHaveBeenCalledWith("c", "p", digest, response);
  expect(
    (
      await host("/chats/respond", {
        chatId: "c",
        requestId: "p",
        requestDigest: "wrong",
        response,
      })
    ).status,
  ).toBe(400);
  expect(chats.respond).toHaveBeenCalledTimes(1);
});

test("app notices queue once per Chief conversation and wait for idle delivery", async () => {
  const { host, url, notifyChief, agentId } = await fixture();
  expect((await fetch(url + "/notices", { method: "POST" })).status).toBe(403);
  const notice = { key: "branch-choice", text: "App state needs a decision in this conversation." };
  notifyChief.mockResolvedValueOnce(false);
  expect(await (await host("/notices", notice)).json()).toEqual({ queued: true });
  await host("/navigation/poll", { apps });
  await vi.waitFor(() => expect(notifyChief).toHaveBeenCalledTimes(1));
  await host("/navigation/poll", { apps });
  await vi.waitFor(() => expect(notifyChief).toHaveBeenCalledTimes(2));
  await host("/notices", notice);
  await host("/navigation/poll", { apps });
  expect(notifyChief).toHaveBeenCalledTimes(2);
  expect((await host("/notices", { ...notice, text: "Different text" })).status).toBe(409);
  agentId.mockReturnValue("fresh-agent");
  await host("/notices", notice);
  await host("/navigation/poll", { apps });
  await vi.waitFor(() => expect(notifyChief).toHaveBeenCalledTimes(3));
});

test("host-only prompt routes validate and update Chief prompt config", async () => {
  const { url, host, setPromptConfig, applyPromptConfig, hasPendingPromptReload } = await fixture();
  expect((await fetch(url + "/prompt")).status).toBe(403);
  expect((await fetch(url + "/prompt", { method: "POST" })).status).toBe(403);

  hasPendingPromptReload.mockReturnValueOnce(true);
  const getRes = await fetch(url + "/prompt", {
    headers: { "x-paseo-worktree-cleanup-token": "fixture-host-token" },
  });
  expect(getRes.status).toBe(200);
  expect(await getRes.json()).toEqual({
    hasPendingReload: true,
  });

  expect((await host("/prompt", { mode: "unknown" })).status).toBe(400);
  const validConfig = {
    customInstructions: "Be brief.",
  };
  const postRes = await host("/prompt", validConfig);
  expect(postRes.status).toBe(200);
  expect(applyPromptConfig).toHaveBeenCalledWith(validConfig);
  expect(await postRes.json()).toEqual({
    applied: "live",
    hasPendingReload: false,
  });

  const connectRes = await host("/connect", { apps, prompt: validConfig });
  expect(connectRes.status).toBe(200);
  expect(setPromptConfig).toHaveBeenCalledWith(validConfig);
});

test("host-only provider updates go through connect and restart", async () => {
  const { host, restart, setProviderConfig } = await fixture();
  expect((await host("/connect", { apps, provider: "antigravity" })).status).toBe(200);
  expect(setProviderConfig).toHaveBeenCalledWith("antigravity");
  expect((await host("/connect", { apps, provider: "Bad Provider!" })).status).toBe(400);
  expect(setProviderConfig).toHaveBeenCalledTimes(1);
  expect((await host("/restart", { provider: "claude", deferCleanup: true })).status).toBe(200);
  expect(restart).toHaveBeenCalledExactlyOnceWith({ deferCleanup: true, provider: "claude" });
  expect(setProviderConfig).toHaveBeenCalledTimes(1);
  expect((await host("/restart", { provider: "" })).status).toBe(400);
  expect((await host("/connect", { apps, provider: null })).status).toBe(200);
  expect(setProviderConfig).toHaveBeenLastCalledWith(null);
});

test("navigation poll reports pending in-chat provider switches to the host", async () => {
  const { host, pendingProviderSwitch } = await fixture();
  expect(await (await host("/navigation/poll", { apps })).json()).toEqual({
    requests: [],
    handoffs: [],
  });
  pendingProviderSwitch.mockReturnValue({
    agentId: "00000000-0000-4000-8000-000000000001",
    provider: "antigravity",
    generation: 2,
  });
  expect(await (await host("/navigation/poll", { apps })).json()).toEqual({
    requests: [],
    handoffs: [],
    providerSwitch: {
      agentId: "00000000-0000-4000-8000-000000000001",
      provider: "antigravity",
      generation: 2,
    },
  });
});
