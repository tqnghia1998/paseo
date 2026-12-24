// @vitest-environment jsdom
import { type ReactNode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({
  activate: undefined as ((agentId?: string, newChat?: boolean) => string | void) | undefined,
  hydrated: true,
  liveDesign: false,
  hostOrigin: "http://host" as string | null,
  agents: new Map<
    string,
    { id: string; cwd: string; createdAt: Date; labels: Record<string, string> }
  >([
    [
      "existing",
      {
        id: "existing",
        cwd: "/worktree",
        createdAt: new Date("2026-01-01"),
        labels: { "paseo-bots.bot": "reviewer" },
      },
    ],
    ["foreign", { id: "foreign", cwd: "/other", createdAt: new Date("2026-03-01"), labels: {} }],
    ["legacy", { id: "legacy", cwd: "/worktree", createdAt: new Date("2026-02-01"), labels: {} }],
  ]),
}));
vi.mock("./focus-mode", () => ({
  isEmbeddedFocusMode: true,
  get isEmbeddedLiveDesignMessaging() {
    return fake.liveDesign;
  },
}));
vi.mock("./workspace-boundary", () => ({
  useEmbeddedWorkspace: () => ({ serverId: "host", workspaceId: "workspace" }),
  getEmbeddedWorkspaceDirectory: () => "/worktree",
}));
vi.mock("@/stores/session-store", () => {
  const state = () => ({
    sessions: {
      host: { agents: fake.agents, agentDetails: new Map(), hasHydratedAgents: fake.hydrated },
    },
  });
  return {
    useSessionStore: Object.assign(
      (selector: (value: ReturnType<typeof state>) => unknown) => selector(state()),
      { getState: state },
    ),
  };
});
vi.mock("./host-messages", async (original) => ({
  ...(await original<typeof import("./host-messages")>()),
  getEmbeddedHostOrigin: () => fake.hostOrigin,
}));
vi.mock("./host-prompts", () => ({ useEmbeddedPromptActivation: () => {} }));
vi.mock("./live-design", () => ({
  useEmbeddedLiveDesignActivation: (input: { activateConversation: typeof fake.activate }) => {
    fake.activate = input.activateConversation;
  },
}));
import { BotWorkspaceBridge } from "./bot-workspace";
import { BotChatForkProvider, useBotChatFork } from "./bot-chat-fork";
import { botChatDraftId } from "./bot-chat-scope";
import { initializeHostedBotsSelection, readHostedBotsSelection } from "./host-bots-selection";
const localBotIds = ["reviewer", "vibing-general"];
const LAST_CHAT = "vibing:paseo-bots:last-chat:/worktree";
// Node's own localStorage global shadows jsdom's, so give the bridge a plain store.
beforeEach(() => {
  fake.hydrated = true;
  fake.liveDesign = false;
  fake.hostOrigin = "http://host";
  fake.agents.delete("design");
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  });
});
it("resumes the owning bot only in the bound worktree and routes legacy chats to General", () => {
  const activate = vi.fn();
  renderHook(() => BotWorkspaceBridge({ localBotIds, botId: "reviewer", onActivate: activate }));
  fake.activate!("existing");
  expect(activate).toHaveBeenLastCalledWith({ botId: "reviewer", agentId: "existing" });
  fake.activate!("foreign");
  expect(activate).toHaveBeenLastCalledWith({ botId: "reviewer", agentId: "existing" });
  fake.activate!("legacy");
  expect(activate).toHaveBeenLastCalledWith({ botId: "vibing-general", agentId: "legacy" });
});
it("gives each fresh Live Design conversation a distinct composer for its handshake", () => {
  const activate = vi.fn();
  renderHook(() => BotWorkspaceBridge({ localBotIds, botId: "reviewer", onActivate: activate }));
  const first = fake.activate!(undefined, true);
  const second = fake.activate!(undefined, true);
  expect(first).toMatch(/^paseo-bots:reviewer:workspace:/);
  expect(second).not.toBe(first);
  expect(activate).toHaveBeenLastCalledWith({ draftId: second });
});

it("opens a workspace draft before accepting a host prompt from another folder's history", () => {
  const activate = vi.fn();
  renderHook(() =>
    BotWorkspaceBridge({
      localBotIds,
      botId: "reviewer",
      selectedAgentId: "foreign",
      onActivate: activate,
    }),
  );
  fake.activate!();
  expect(activate).toHaveBeenCalledWith({
    draftId: expect.stringMatching(/^paseo-bots:reviewer:workspace:/),
  });
});

it("reopens the worktree's last chat when the surface remounts", () => {
  const first = renderHook(
    ({ selected }) =>
      BotWorkspaceBridge({
        localBotIds,
        botId: "reviewer",
        selectedAgentId: selected,
        onActivate: vi.fn(),
      }),
    { initialProps: { selected: null as string | null } },
  );
  first.rerender({ selected: "existing" });
  first.unmount();
  expect(localStorage.getItem(LAST_CHAT)).toBe(JSON.stringify("existing"));

  const activate = vi.fn();
  renderHook(() =>
    BotWorkspaceBridge({ localBotIds, botId: "vibing-general", onActivate: activate }),
  );
  expect(activate).toHaveBeenCalledWith({ botId: "reviewer", agentId: "existing" });
});

describe("hosted Bots selection", () => {
  const draft = { botId: "reviewer", draftId: "paseo-bots:reviewer:workspace:saved" };
  const launch = (selection: { agentId: string; draft?: typeof draft }) => {
    window.history.replaceState(
      null,
      "",
      `/?${new URLSearchParams({
        botsSelection: JSON.stringify(selection),
      })}`,
    );
    initializeHostedBotsSelection();
    window.history.replaceState(null, "", "/");
  };

  beforeEach(() => {
    cleanup();
    vi.stubGlobal("parent", { postMessage: vi.fn() });
    window.name = "paseo-workspace:bots:/worktree";
  });
  afterEach(() => {
    cleanup();
    initializeHostedBotsSelection();
    window.name = "";
    vi.unstubAllGlobals();
  });

  it.each([undefined, draft])(
    "restores the host selection (%j) over stale iframe history after the entry URL is replaced",
    (savedDraft) => {
      localStorage.setItem(LAST_CHAT, JSON.stringify("legacy"));
      localStorage.setItem(
        "vibing:paseo-bots:last-draft:/worktree",
        JSON.stringify({ botId: "reviewer", draftId: "paseo-bots:reviewer:workspace:stale" }),
      );
      launch({ agentId: "existing", draft: savedDraft });
      const activate = vi.fn();
      renderHook(() =>
        BotWorkspaceBridge({ localBotIds, botId: "reviewer", onActivate: activate }),
      );
      expect(activate).toHaveBeenCalledExactlyOnceWith(
        savedDraft ?? { botId: "reviewer", agentId: "existing" },
      );
    },
  );

  it("records the selected chat once its directory entry arrives even without a desktop referrer", () => {
    fake.hostOrigin = null;
    fake.hydrated = false;
    const activated = vi.fn();
    const chat = fake.agents.get("existing")!;
    fake.agents.delete(chat.id);
    try {
      const view = renderHook(() =>
        BotWorkspaceBridge({
          localBotIds,
          botId: "reviewer",
          selectedAgentId: chat.id,
          onActivate: activated,
        }),
      );
      expect(window.parent.postMessage).not.toHaveBeenCalled();
      fake.agents.set(chat.id, chat);
      view.rerender();
      expect(window.parent.postMessage).toHaveBeenCalledWith(
        { type: "paseo:bots-selection", selection: { agentId: chat.id } },
        "*",
      );
      expect(readHostedBotsSelection()).toEqual({ agentId: chat.id });
      expect(activated).not.toHaveBeenCalled();
    } finally {
      fake.agents.set(chat.id, chat);
    }
  });
});

it.each([null, "foreign", "deleted"])(
  "opens the newest worktree chat when saved selection %s cannot restore",
  (saved) => {
    const activate = vi.fn();
    localStorage.setItem(LAST_CHAT, JSON.stringify(saved));
    renderHook(() => BotWorkspaceBridge({ localBotIds, botId: "reviewer", onActivate: activate }));
    expect(activate).toHaveBeenCalledWith({ botId: "vibing-general", agentId: "legacy" });
  },
);

describe("direct chat restoration", () => {
  beforeEach(() => {
    fake.agents.set("worker", {
      id: "worker",
      cwd: "/worktree",
      createdAt: new Date("2026-05-01"),
      labels: { "paseo-bots.bot": "reviewer", "paseo-bots.asked-by": "lead" },
    });
    fake.agents.set("child", {
      id: "child",
      cwd: "/worktree",
      createdAt: new Date("2026-04-01"),
      labels: { "paseo.parent-agent-id": "worker" },
    });
  });
  afterEach(() => {
    fake.agents.delete("worker");
    fake.agents.delete("child");
  });

  it.each([null, "worker", "child"])("ignores automatic work with saved id %s", (saved) => {
    if (saved) localStorage.setItem(LAST_CHAT, JSON.stringify(saved));
    const activate = vi.fn();
    renderHook(() =>
      BotWorkspaceBridge({ localBotIds, botId: "vibing-general", onActivate: activate }),
    );
    expect(activate).toHaveBeenCalledWith({ botId: "vibing-general", agentId: "legacy" });
  });

  it("opens a delegated reviewer on request without replacing the last direct chat", () => {
    const activate = vi.fn();
    const view = renderHook(
      (selectedAgentId: string) =>
        BotWorkspaceBridge({
          localBotIds,
          botId: "reviewer",
          selectedAgentId,
          onActivate: activate,
        }),
      { initialProps: "existing" },
    );
    fake.activate!("worker");
    expect(activate).toHaveBeenCalledWith({ botId: "reviewer", agentId: "worker" });
    view.rerender("worker");
    expect(localStorage.getItem(LAST_CHAT)).toBe(JSON.stringify("existing"));
  });

  it("opens New Chat when only delegated chats are in scope", () => {
    fake.liveDesign = true;
    fake.agents.get("worker")!.labels["paseo-bots.context"] = "live-design";
    const activate = vi.fn();
    renderHook(() =>
      BotWorkspaceBridge({ localBotIds, botId: "vibing-general", onActivate: activate }),
    );
    expect(activate).toHaveBeenCalledWith({
      botId: "vibing-general",
      draftId: "paseo-bots-live-design:vibing-general:workspace",
    });
  });
});

it("preserves the last active chat when an explicit New Chat draft is opened", () => {
  const view = renderHook(
    ({ selected }) =>
      BotWorkspaceBridge({
        localBotIds,
        botId: "reviewer",
        selectedAgentId: selected,
        onActivate: vi.fn(),
      }),
    { initialProps: { selected: "existing" as string | null } },
  );
  view.rerender({ selected: null });
  expect(localStorage.getItem(LAST_CHAT)).toBe(JSON.stringify("existing"));
});

it("keeps an explicit New Chat after a warm workspace switch", () => {
  const activate = vi.fn();
  const view = renderHook(
    ({ selected }) =>
      BotWorkspaceBridge({
        localBotIds,
        botId: "reviewer",
        selectedAgentId: selected,
        onActivate: activate,
      }),
    { initialProps: { selected: "existing" as string | null } },
  );
  view.rerender({ selected: null });
  expect(activate).not.toHaveBeenCalled();
  act(() =>
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window.parent,
        origin: "http://host",
        data: { type: "space:paseo-workspace-activated" },
      }),
    ),
  );
  expect(activate).toHaveBeenCalledWith({
    botId: "reviewer",
    draftId: "paseo-bots:reviewer:workspace",
  });
});

it("restores the exact unsent draft and its bot after the feature unmounts", () => {
  const first = renderHook(
    ({ selected }) =>
      BotWorkspaceBridge({
        localBotIds,
        botId: "reviewer",
        selectedAgentId: selected,
        selectedDraftId: "paseo-bots:reviewer:workspace:live-design",
        onActivate: vi.fn(),
      }),
    { initialProps: { selected: "existing" as string | null } },
  );
  first.rerender({ selected: null });
  first.unmount();
  const activate = vi.fn();
  renderHook(() =>
    BotWorkspaceBridge({ localBotIds, botId: "vibing-general", onActivate: activate }),
  );
  expect(activate).toHaveBeenCalledWith({
    botId: "reviewer",
    draftId: "paseo-bots:reviewer:workspace:live-design",
  });
});

it("restores a fork's allocated draft after a warm switch and a remount", () => {
  const fork = renderHook(() => useBotChatFork(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <BotChatForkProvider
        openDraft={vi.fn()}
        draftIdPrefix={botChatDraftId("reviewer", "workspace")}
      >
        {children}
      </BotChatForkProvider>
    ),
  });
  const draftId = fork.result.current!.createDraftId();
  const activate = vi.fn();
  const first = renderHook(
    ({ selected }) =>
      BotWorkspaceBridge({
        localBotIds,
        botId: "reviewer",
        selectedAgentId: selected,
        selectedDraftId: draftId,
        onActivate: activate,
      }),
    { initialProps: { selected: "existing" as string | null } },
  );
  first.rerender({ selected: null });
  act(() =>
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window.parent,
        origin: "http://host",
        data: { type: "space:paseo-workspace-activated" },
      }),
    ),
  );
  expect(activate).toHaveBeenLastCalledWith({ botId: "reviewer", draftId });
  first.unmount();
  activate.mockClear();
  renderHook(() =>
    BotWorkspaceBridge({ localBotIds, botId: "vibing-general", onActivate: activate }),
  );
  expect(activate).toHaveBeenCalledWith({ botId: "reviewer", draftId });
});

it("stops restoring an unsent draft after the user selects a started chat", () => {
  const first = renderHook(
    ({ selected }) =>
      BotWorkspaceBridge({
        localBotIds,
        botId: "reviewer",
        selectedAgentId: selected,
        onActivate: vi.fn(),
      }),
    { initialProps: { selected: "existing" as string | null } },
  );
  first.rerender({ selected: null });
  first.rerender({ selected: "existing" });
  first.unmount();
  const activate = vi.fn();
  renderHook(() =>
    BotWorkspaceBridge({ localBotIds, botId: "vibing-general", onActivate: activate }),
  );
  expect(activate).toHaveBeenCalledWith({ botId: "reviewer", agentId: "existing" });
});

it("waits for hydration before choosing a fallback", () => {
  fake.hydrated = false;
  const activate = vi.fn();
  const view = renderHook(() =>
    BotWorkspaceBridge({ localBotIds, botId: "reviewer", onActivate: activate }),
  );
  expect(activate).not.toHaveBeenCalled();
  fake.hydrated = true;
  view.rerender();
  expect(activate).toHaveBeenCalledWith({ botId: "vibing-general", agentId: "legacy" });
});

it("leaves New Chat open only when the worktree has no unarchived chats", () => {
  const agents = Array.from(fake.agents.entries());
  fake.agents.clear();
  try {
    const activate = vi.fn();
    renderHook(() => BotWorkspaceBridge({ localBotIds, botId: "reviewer", onActivate: activate }));
    expect(activate).toHaveBeenCalledWith({
      botId: "reviewer",
      draftId: "paseo-bots:reviewer:workspace",
    });
  } finally {
    for (const [id, agent] of agents) fake.agents.set(id, agent);
  }
});

it("ignores activation messages from other origins", () => {
  const activate = vi.fn();
  const view = renderHook(
    ({ selected }) =>
      BotWorkspaceBridge({
        localBotIds,
        botId: "reviewer",
        selectedAgentId: selected,
        onActivate: activate,
      }),
    { initialProps: { selected: "existing" as string | null } },
  );
  view.rerender({ selected: null });
  act(() =>
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window.parent,
        origin: "http://other",
        data: { type: "space:paseo-workspace-activated" },
      }),
    ),
  );
  expect(activate).not.toHaveBeenCalled();
});

it("does not override a chat the surface already selected", () => {
  const activate = vi.fn();
  localStorage.setItem(LAST_CHAT, JSON.stringify("existing"));
  renderHook(() =>
    BotWorkspaceBridge({
      localBotIds,
      botId: "reviewer",
      selectedAgentId: "legacy",
      onActivate: activate,
    }),
  );
  expect(activate).not.toHaveBeenCalled();
  expect(localStorage.getItem(LAST_CHAT)).toBe(JSON.stringify("legacy"));
});

it("skips chats whose bot was deleted or moved to a remote host", () => {
  const activate = vi.fn();
  localStorage.setItem(LAST_CHAT, JSON.stringify("existing"));
  renderHook(() =>
    BotWorkspaceBridge({
      botId: "vibing-general",
      localBotIds: ["vibing-general"],
      onActivate: activate,
    }),
  );
  expect(activate).toHaveBeenCalledWith({ botId: "vibing-general", agentId: "legacy" });
});

it("waits for the bot inventory before consuming restoration", () => {
  const activate = vi.fn();
  localStorage.setItem(LAST_CHAT, JSON.stringify("existing"));
  const view = renderHook(
    ({ ids }) =>
      BotWorkspaceBridge({ botId: "vibing-general", localBotIds: ids, onActivate: activate }),
    { initialProps: { ids: undefined as readonly string[] | undefined } },
  );
  expect(activate).not.toHaveBeenCalled();
  view.rerender({ ids: localBotIds });
  expect(activate).toHaveBeenCalledWith({ botId: "reviewer", agentId: "existing" });
});

it("opens a stable local draft when no remaining chat has a usable bot", () => {
  const activate = vi.fn();
  renderHook(() =>
    BotWorkspaceBridge({ botId: "removed", localBotIds: ["reviewer"], onActivate: activate }),
  );
  expect(activate).toHaveBeenCalledWith({ botId: "reviewer", agentId: "existing" });
  activate.mockClear();
  renderHook(() =>
    BotWorkspaceBridge({ botId: "removed", localBotIds: ["new-local-bot"], onActivate: activate }),
  );
  expect(activate).toHaveBeenCalledWith({
    botId: "new-local-bot",
    draftId: "paseo-bots:new-local-bot:workspace",
  });
});

it("keeps Live Design restoration, selection and drafts separate in the shared runtime", () => {
  fake.agents.set("design", {
    id: "design",
    cwd: "/worktree",
    createdAt: new Date("2026-04-01"),
    labels: { "paseo-bots.bot": "reviewer", "paseo-bots.context": "live-design" },
  });
  const workspaceActivate = vi.fn();
  const workspace = renderHook(() =>
    BotWorkspaceBridge({ localBotIds, botId: "reviewer", onActivate: workspaceActivate }),
  );
  expect(workspaceActivate).toHaveBeenLastCalledWith({
    botId: "vibing-general",
    agentId: "legacy",
  });
  workspaceActivate.mockClear();
  fake.activate!("design");
  expect(workspaceActivate).not.toHaveBeenCalled();
  workspace.unmount();

  fake.liveDesign = true;
  const designActivate = vi.fn();
  const design = renderHook(() =>
    BotWorkspaceBridge({ localBotIds, botId: "reviewer", onActivate: designActivate }),
  );
  expect(designActivate).toHaveBeenLastCalledWith({ botId: "reviewer", agentId: "design" });
  designActivate.mockClear();
  fake.activate!("existing");
  expect(designActivate).not.toHaveBeenCalled();
  expect(fake.activate!(undefined, true)).toMatch(/^paseo-bots-live-design:reviewer:workspace:/);
  design.unmount();
  fake.agents.delete("design");
});

it("does not restore the workspace's unsent draft into Live Design", () => {
  localStorage.setItem(
    "vibing:paseo-bots:last-draft:/worktree",
    JSON.stringify({ botId: "reviewer", draftId: "paseo-bots:reviewer:workspace" }),
  );
  fake.liveDesign = true;
  const activate = vi.fn();
  renderHook(() => BotWorkspaceBridge({ localBotIds, botId: "reviewer", onActivate: activate }));
  expect(activate).toHaveBeenLastCalledWith({
    botId: "reviewer",
    draftId: "paseo-bots-live-design:reviewer:workspace",
  });
  expect(localStorage.getItem("vibing:paseo-bots:last-draft:/worktree")).toContain(
    "paseo-bots:reviewer:workspace",
  );
});

describe("Chief handoff Open requests", () => {
  const handoff = "6f1c3b0e-8f6a-4a52-9a3f-0c1d2e3f4a5b";
  const foreign = "6f1c3b0e-8f6a-4a52-9a3f-0c1d2e3f4a5c";
  beforeEach(() => {
    // Earlier tests leave their bridges mounted; only this test's bridge may answer.
    cleanup();
    fake.agents.set(handoff, {
      id: handoff,
      cwd: "/worktree",
      createdAt: new Date("2026-04-01"),
      labels: { "paseo-bots.bot": "reviewer", "paseo-bots.asked-by": "vibing-chief" },
    });
    fake.agents.set(foreign, {
      id: foreign,
      cwd: "/other",
      createdAt: new Date("2026-04-01"),
      labels: { "paseo-bots.bot": "reviewer" },
    });
  });
  afterEach(() => {
    cleanup();
    fake.agents.delete(handoff);
    fake.agents.delete(foreign);
    vi.restoreAllMocks();
  });
  const send = (data: Record<string, unknown>, origin = "http://host") =>
    act(() =>
      window.dispatchEvent(new MessageEvent("message", { source: window.parent, origin, data })),
    );
  const acks = (post: { mock: { calls: unknown[][] } }) =>
    post.mock.calls
      .map(([data]) => data as { type: string })
      .filter((data) => data.type === "paseo:open-chat-ack");

  it("opens an in-scope chat once and acknowledges every repeat", () => {
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    const activate = vi.fn();
    renderHook(() =>
      BotWorkspaceBridge({
        localBotIds,
        botId: "vibing-general",
        selectedAgentId: "existing",
        onActivate: activate,
      }),
    );
    const requestId = crypto.randomUUID();
    send({ type: "space:paseo-open-chat", requestId, agentId: handoff }, "http://other");
    expect(acks(post)).toEqual([]);
    send({ type: "space:paseo-open-chat", requestId, agentId: handoff });
    send({ type: "space:paseo-open-chat", requestId, agentId: handoff });
    expect(activate).toHaveBeenCalledTimes(1);
    expect(activate).toHaveBeenCalledWith({ botId: "reviewer", agentId: handoff });
    expect(acks(post)).toEqual([
      { type: "paseo:open-chat-ack", requestId, ok: true },
      { type: "paseo:open-chat-ack", requestId, ok: true },
    ]);
    expect(post).toHaveBeenCalledWith(expect.anything(), "http://host");
  });

  it("refuses chats outside this worktree's ordinary chat context", () => {
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    const activate = vi.fn();
    renderHook(() =>
      BotWorkspaceBridge({
        localBotIds,
        botId: "reviewer",
        selectedAgentId: "existing",
        onActivate: activate,
      }),
    );
    const requestId = crypto.randomUUID();
    send({ type: "space:paseo-open-chat", requestId, agentId: foreign });
    expect(acks(post)).toEqual([{ type: "paseo:open-chat-ack", requestId, ok: false }]);
    fake.liveDesign = true;
    const designRequest = crypto.randomUUID();
    send({ type: "space:paseo-open-chat", requestId: designRequest, agentId: handoff });
    expect(acks(post).at(-1)).toEqual({
      type: "paseo:open-chat-ack",
      requestId: designRequest,
      ok: false,
    });
    expect(activate).not.toHaveBeenCalled();
  });

  it("waits for hydration and briefly for a chat that has not arrived", () => {
    const post = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    fake.hydrated = false;
    const activate = vi.fn();
    const view = renderHook(() =>
      BotWorkspaceBridge({
        localBotIds,
        botId: "reviewer",
        selectedAgentId: "existing",
        onActivate: activate,
      }),
    );
    const requestId = crypto.randomUUID();
    send({ type: "space:paseo-open-chat", requestId, agentId: handoff });
    expect(acks(post)).toEqual([]);
    fake.hydrated = true;
    view.rerender();
    send({ type: "space:paseo-open-chat", requestId, agentId: handoff });
    expect(acks(post)).toEqual([{ type: "paseo:open-chat-ack", requestId, ok: true }]);

    const missing = crypto.randomUUID();
    const absent = crypto.randomUUID();
    send({ type: "space:paseo-open-chat", requestId: missing, agentId: absent });
    now += 2000;
    send({ type: "space:paseo-open-chat", requestId: missing, agentId: absent });
    expect(acks(post)).toHaveLength(1);
    now += 1500;
    send({ type: "space:paseo-open-chat", requestId: missing, agentId: absent });
    expect(acks(post).at(-1)).toEqual({
      type: "paseo:open-chat-ack",
      requestId: missing,
      ok: false,
    });
  });
});
