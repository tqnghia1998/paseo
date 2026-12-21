import { describe, expect, it } from "vitest";
import {
  extractAgentChatHistoryPreview,
  extractComposerChatHistoryPreview,
  formatChatHistoryPreviewText,
} from "./chat-history-viewer";

describe("formatChatHistoryPreviewText", () => {
  it("strips the outer chat-history-summary tags while preserving the body", () => {
    const raw =
      "<chat-history-summary>\nChat history from a previous Paseo agent.\nSource agent: Review\n\n[User] Hello\n[Assistant] Hi\n</chat-history-summary>";
    expect(formatChatHistoryPreviewText(raw)).toBe(
      "Chat history from a previous Paseo agent.\nSource agent: Review\n\n[User] Hello\n[Assistant] Hi",
    );
  });

  it("keeps plain text without wrapper tags intact", () => {
    expect(formatChatHistoryPreviewText("  [User] Hello\n[Assistant] Hi  ")).toBe(
      "[User] Hello\n[Assistant] Hi",
    );
  });
});

describe("extractAgentChatHistoryPreview", () => {
  it("returns title and formatted text for non-empty chat_history attachments", () => {
    expect(
      extractAgentChatHistoryPreview({
        type: "text",
        mimeType: "text/plain",
        contextKind: "chat_history",
        title: "Chat history",
        text: "<chat-history-summary>\nEarlier turns\n</chat-history-summary>",
      }),
    ).toEqual({
      title: "Chat history",
      text: "Earlier turns",
    });
  });

  it("returns null for empty chat_history attachments or ordinary text attachments", () => {
    expect(
      extractAgentChatHistoryPreview({
        type: "text",
        mimeType: "text/plain",
        contextKind: "chat_history",
        title: "Chat history",
        text: "",
      }),
    ).toBeNull();
    expect(
      extractAgentChatHistoryPreview({
        type: "text",
        mimeType: "text/plain",
        title: "notes.md",
        text: "Some note",
      }),
    ).toBeNull();
  });
});

describe("extractComposerChatHistoryPreview", () => {
  it("supports workspace chat_history drafts and restored agent_attachment drafts", () => {
    const attachment = {
      type: "text" as const,
      mimeType: "text/plain" as const,
      contextKind: "chat_history" as const,
      title: "Chat history",
      text: "<chat-history-summary>\nDraft history\n</chat-history-summary>",
    };

    expect(
      extractComposerChatHistoryPreview({
        kind: "chat_history",
        id: "chat_history:draft-1",
        attachment,
        source: { serverId: "host", agentId: "agent-1" },
      }),
    ).toEqual({ title: "Chat history", text: "Draft history" });

    expect(
      extractComposerChatHistoryPreview({
        kind: "agent_attachment",
        attachment,
      }),
    ).toEqual({ title: "Chat history", text: "Draft history" });
  });
});
