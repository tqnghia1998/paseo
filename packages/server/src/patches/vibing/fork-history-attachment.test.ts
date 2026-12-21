import { describe, expect, it } from "vitest";
import {
  attachLegacyForkChatHistory,
  extractForkChatHistorySummary,
  extractSubmittedChatHistoryAttachments,
} from "./fork-history-attachment.js";

describe("extractSubmittedChatHistoryAttachments", () => {
  it("extracts compact chat_history metadata without copying the full summary text", () => {
    const attachments = extractSubmittedChatHistoryAttachments([
      {
        type: "text",
        mimeType: "text/plain",
        contextKind: "chat_history",
        title: "Chat history",
        text: "<chat-history-summary>\nChat history from a previous Paseo agent.\n\n[User] Hello\n</chat-history-summary>",
      },
      { type: "text", text: "Stage and commit" },
      { type: "text", mimeType: "text/plain", title: "notes.md", text: "ordinary text attachment" },
    ]);

    expect(attachments).toEqual([
      {
        type: "text",
        mimeType: "text/plain",
        contextKind: "chat_history",
        title: "Chat history",
        text: "",
      },
    ]);
  });

  it("ignores internal provider-switch handoff attachments", () => {
    const attachments = extractSubmittedChatHistoryAttachments([
      {
        type: "text",
        mimeType: "text/plain",
        contextKind: "chat_history",
        title: "Chat history",
        text: "<chat-history-summary>\nChat history from this Paseo conversation before switching from claude to codex.\n\n[User] Hello\n</chat-history-summary>",
      },
      { type: "text", text: "Continue" },
    ]);

    expect(attachments).toEqual([]);
  });

  it("returns empty for plain string prompts", () => {
    expect(extractSubmittedChatHistoryAttachments("Hello")).toEqual([]);
  });
});

describe("extractForkChatHistorySummary", () => {
  it("extracts the full summary block across single-newline and double-newline joins", () => {
    const summary =
      "<chat-history-summary>\nChat history from a previous Paseo agent.\nSource agent: Review\n\n[User] Check diff\n[Assistant] Done\n</chat-history-summary>";
    expect(extractForkChatHistorySummary(`${summary}\nStage and commit`, "Stage and commit")).toBe(
      summary,
    );
    expect(
      extractForkChatHistorySummary(`${summary}\n\nStage and commit`, "Stage and commit"),
    ).toBe(summary);
    expect(extractForkChatHistorySummary(summary, "")).toBe(summary);
  });

  it("ignores provider-switch handoffs", () => {
    expect(
      extractForkChatHistorySummary(
        "<chat-history-summary>\nChat history from this Paseo conversation before switching from claude to codex.\n</chat-history-summary>\nContinue",
        "Continue",
      ),
    ).toBeNull();
  });
});

describe("attachLegacyForkChatHistory", () => {
  const summary =
    "<chat-history-summary>\nChat history from a previous Paseo agent.\nSource agent: Review\n</chat-history-summary>";

  it("backfills Chat history metadata and summary text for legacy persisted fork rows", () => {
    const item = {
      type: "user_message" as const,
      text: "Stage and commit",
      clientMessageId: "msg-1",
      messageId: "msg-1",
    };

    expect(attachLegacyForkChatHistory(item, `${summary}\nStage and commit`)).toEqual({
      ...item,
      attachments: [
        {
          type: "text",
          mimeType: "text/plain",
          contextKind: "chat_history",
          title: "Chat history",
          text: summary,
        },
      ],
    });
  });

  it("hydrates empty persisted chat_history attachment text from providerPromptText", () => {
    const item = {
      type: "user_message" as const,
      text: "Stage and commit",
      attachments: [
        {
          type: "text" as const,
          mimeType: "text/plain" as const,
          contextKind: "chat_history" as const,
          title: "Custom history",
          text: "",
        },
      ],
    };

    expect(attachLegacyForkChatHistory(item, `${summary}\n\nStage and commit`)).toEqual({
      ...item,
      attachments: [
        {
          type: "text",
          mimeType: "text/plain",
          contextKind: "chat_history",
          title: "Custom history",
          text: summary,
        },
      ],
    });
  });

  it("does not touch provider-switch handoff rows or already-populated attachments", () => {
    const item = {
      type: "user_message" as const,
      text: "Continue",
    };
    expect(
      attachLegacyForkChatHistory(
        item,
        "<chat-history-summary>\nChat history from this Paseo conversation before switching from claude to codex.\n</chat-history-summary>\nContinue",
      ),
    ).toBe(item);

    const existing = {
      ...item,
      attachments: [
        {
          type: "text" as const,
          mimeType: "text/plain" as const,
          contextKind: "chat_history" as const,
          title: "Custom history",
          text: "Already hydrated",
        },
      ],
    };
    expect(attachLegacyForkChatHistory(existing, `${summary}\nContinue`)).toBe(existing);
  });
});
