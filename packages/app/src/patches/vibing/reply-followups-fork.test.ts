import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AssistantMessageItem,
  PluginTimelineStreamItem,
  StreamItem,
  UserMessageItem,
} from "@/types/stream";

const mocks = vi.hoisted(() => ({
  handoff: vi.fn().mockReturnValue(true),
}));

vi.mock("@/composer/submission/writer", () => ({
  handoffCreatedAgentMessageSubmission: mocks.handoff,
}));

import { buildBotForkStartMessage, startBotForkChat } from "./bot-chat-fork";
import {
  ReplyFollowupsChipMenu,
  replyFollowupsTimelineExtraProps,
  resolveReplyFollowupsForkBoundary,
} from "./reply-followups-fork";

function user(id: string, seq: number): UserMessageItem {
  return {
    kind: "user_message",
    id,
    text: `prompt ${id}`,
    timestamp: new Date(seq * 1000),
    timelineCursor: { epoch: "ep-1", seq, anchorSeq: seq },
  };
}

function assistant(id: string, seq: number, messageId = `msg-${id}`): AssistantMessageItem {
  return {
    kind: "assistant_message",
    id,
    messageId,
    text: `reply ${id}`,
    timestamp: new Date(seq * 1000),
    timelineCursor: { epoch: "ep-1", seq, anchorSeq: seq },
  };
}

function followups(id: string, seq: number): PluginTimelineStreamItem {
  return {
    kind: "plugin",
    id,
    pluginId: "reply-followups",
    pluginItemId: `reply-followups:${id}`,
    itemKind: "reply-followups",
    version: 1,
    data: { prompts: ["Next step"] },
    timestamp: new Date(seq * 1000),
    timelineCursor: { epoch: "ep-1", seq, anchorSeq: seq },
  };
}

describe("resolveReplyFollowupsForkBoundary", () => {
  it("resolves each chip row to its own turn's assistant reply in multi-turn history", () => {
    const turn1Chips = followups("turn-1", 3);
    const turn2Chips = followups("turn-2", 6);
    const items: StreamItem[] = [
      user("u1", 1),
      assistant("a1", 2, "msg-1"),
      turn1Chips,
      user("u2", 4),
      assistant("a2", 5, "msg-2"),
      turn2Chips,
    ];

    expect(
      resolveReplyFollowupsForkBoundary({
        items,
        item: turn1Chips,
        supportsTimelineCursor: true,
      }),
    ).toEqual({
      boundaryCursor: { epoch: "ep-1", seq: 2 },
      boundaryMessageId: "msg-1",
    });

    expect(
      resolveReplyFollowupsForkBoundary({
        items,
        item: turn2Chips,
        supportsTimelineCursor: true,
      }),
    ).toEqual({
      boundaryCursor: { epoch: "ep-1", seq: 5 },
      boundaryMessageId: "msg-2",
    });
  });

  it("unwraps plugin-transformed assistant messages via item.source", () => {
    const sourceAssistant = assistant("a1", 2, "msg-1");
    const transformedAssistant: PluginTimelineStreamItem = {
      kind: "plugin",
      id: "transformed-a1",
      source: sourceAssistant,
      pluginId: "better-paseo",
      pluginItemId: "card-1",
      itemKind: "card",
      version: 1,
      data: {},
      timestamp: new Date(2000),
    };
    const chips = followups("turn-1", 3);
    const items: StreamItem[] = [user("u1", 1), transformedAssistant, chips];

    expect(
      resolveReplyFollowupsForkBoundary({
        items,
        item: chips,
        supportsTimelineCursor: true,
      }),
    ).toEqual({
      boundaryCursor: { epoch: "ep-1", seq: 2 },
      boundaryMessageId: "msg-1",
    });
  });

  it("stops at the turn trigger and falls back to the chip cursor when a footer-only reply was stripped", () => {
    const turn2Chips = followups("turn-2", 5);
    const items: StreamItem[] = [
      user("u1", 1),
      assistant("a1", 2, "msg-1"),
      user("u2", 4),
      turn2Chips,
    ];

    expect(
      resolveReplyFollowupsForkBoundary({
        items,
        item: turn2Chips,
        supportsTimelineCursor: true,
      }),
    ).toEqual({
      boundaryCursor: { epoch: "ep-1", seq: 5 },
    });

    expect(
      resolveReplyFollowupsForkBoundary({
        items,
        item: turn2Chips,
        supportsTimelineCursor: false,
      }),
    ).toBeUndefined();
  });

  it("uses boundaryMessageId when timeline cursors are unsupported", () => {
    const chips = followups("turn-1", 3);
    const items: StreamItem[] = [user("u1", 1), assistant("a1", 2, "msg-1"), chips];

    expect(
      resolveReplyFollowupsForkBoundary({
        items,
        item: chips,
        supportsTimelineCursor: false,
      }),
    ).toEqual({
      boundaryMessageId: "msg-1",
    });
  });
});

describe("replyFollowupsTimelineExtraProps", () => {
  it("supplies the host chip menu only for reply-followups rows when forking is enabled", () => {
    const chips = followups("turn-1", 3);
    const onFork = vi.fn();

    expect(replyFollowupsTimelineExtraProps(chips, onFork)).toEqual({
      chipMenu: ReplyFollowupsChipMenu,
    });
    expect(replyFollowupsTimelineExtraProps(chips, undefined)).toBeUndefined();
    expect(
      replyFollowupsTimelineExtraProps({ ...chips, itemKind: "other-kind" }, onFork),
    ).toBeUndefined();
  });
});

describe("buildBotForkStartMessage", () => {
  it("carries the prompt, history attachment, and source agent runtime settings", () => {
    const attachment = {
      type: "text" as const,
      title: "Chat history",
      mimeType: "text/plain" as const,
      text: "Earlier turns",
    };

    const message = buildBotForkStartMessage({
      prompt: "Run tests",
      attachment,
      agent: {
        provider: "codex",
        cwd: "/worktree",
        model: null,
        currentModeId: null,
        thinkingOptionId: null,
        runtimeInfo: {
          model: "gpt-6.2",
          modeId: "full-access",
          thinkingOptionId: "high",
        },
        options: { plan_mode: true },
      },
    });

    expect(message).toEqual({
      text: "Run tests",
      messageId: expect.any(String),
      images: [],
      attachments: [attachment],
      agentSettings: {
        provider: "codex",
        model: "gpt-6.2",
        modeId: "full-access",
        thinkingOptionId: "high",
        featureValues: { plan_mode: true },
      },
    });
  });

  it("omits empty featureValues", () => {
    const message = buildBotForkStartMessage({
      prompt: "Push commits",
      attachment: {
        type: "text",
        title: "Chat history",
        mimeType: "text/plain",
        text: "Earlier turns",
      },
      agent: {
        provider: "claude",
        cwd: "/worktree",
        model: "opus",
        currentModeId: "default",
        thinkingOptionId: "medium",
        options: {},
      },
    });

    expect(message.agentSettings).toEqual({
      provider: "claude",
      model: "opus",
      modeId: "default",
      thinkingOptionId: "medium",
    });
    expect(message.agentSettings).not.toHaveProperty("featureValues");
  });
});

describe("startBotForkChat", () => {
  beforeEach(() => {
    mocks.handoff.mockClear();
  });

  it("hands off the initial user message with its Chat history attachment after creation", async () => {
    const attachment = {
      type: "text" as const,
      title: "Chat history",
      mimeType: "text/plain" as const,
      contextKind: "chat_history" as const,
      text: "<chat-history-summary>\nEarlier turns\n</chat-history-summary>",
    };
    const onStart = vi.fn().mockResolvedValue("agent-new");

    const createdId = await startBotForkChat({
      serverId: "host-1",
      fork: {
        prompt: "Stage and commit",
        attachment,
        agent: {
          provider: "codex",
          cwd: "/worktree",
          model: "gpt-6.2",
          currentModeId: "full-access",
          thinkingOptionId: "high",
          options: {},
        },
      },
      onStart,
    });

    expect(createdId).toBe("agent-new");
    expect(onStart).toHaveBeenCalledTimes(1);
    const sentMessage = onStart.mock.calls[0][0];
    expect(mocks.handoff).toHaveBeenCalledWith(
      "host-1",
      "agent-new",
      expect.objectContaining({
        kind: "user_message",
        clientMessageId: sentMessage.messageId,
        text: "Stage and commit",
        attachments: [attachment],
      }),
    );
  });

  it("skips handoff when onStart does not return an agent id", async () => {
    const onStart = vi.fn().mockResolvedValue(undefined);

    const createdId = await startBotForkChat({
      serverId: "host-1",
      fork: {
        prompt: "Stage and commit",
        attachment: {
          type: "text",
          title: "Chat history",
          mimeType: "text/plain",
          text: "Earlier turns",
        },
        agent: {
          provider: "codex",
          cwd: "/worktree",
          model: null,
          currentModeId: null,
          thinkingOptionId: null,
          options: {},
        },
      },
      onStart,
    });

    expect(createdId).toBeUndefined();
    expect(mocks.handoff).not.toHaveBeenCalled();
  });
});
