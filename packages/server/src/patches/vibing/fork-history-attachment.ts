import type { TimelineChatHistoryAttachment } from "@getpaseo/protocol/agent-types";
import type { AgentPromptInput, AgentTimelineItem } from "../../server/agent/agent-sdk-types.js";

const FORK_CHAT_HISTORY_PREFIX =
  "<chat-history-summary>\nChat history from a previous Paseo agent.";
const PROVIDER_SWITCH_HANDOFF_PREFIX =
  "<chat-history-summary>\nChat history from this Paseo conversation before switching from ";
const CLOSING_SUMMARY_TAG = "</chat-history-summary>";

/**
 * Extracts compact persisted `chat_history` attachment metadata from a user-submitted prompt.
 * Omits the full history body (which already lives in `providerPromptText`) so SQLite rows
 * avoid duplicating the summary, and ignores internal provider-switch handoffs.
 */
export function extractSubmittedChatHistoryAttachments(
  prompt: AgentPromptInput,
): TimelineChatHistoryAttachment[] {
  if (!Array.isArray(prompt)) return [];
  const out: TimelineChatHistoryAttachment[] = [];
  for (const block of prompt) {
    if (
      block.type === "text" &&
      "contextKind" in block &&
      block.contextKind === "chat_history" &&
      !block.text.startsWith(PROVIDER_SWITCH_HANDOFF_PREFIX)
    ) {
      out.push({
        type: "text",
        mimeType: "text/plain",
        contextKind: "chat_history",
        title: block.title ?? "Chat history",
        text: "",
      });
    }
  }
  return out;
}

/**
 * Extracts the `<chat-history-summary>...</chat-history-summary>` block from a stored
 * `providerPromptText` for a forked user message (excluding provider-switch handoffs).
 */
export function extractForkChatHistorySummary(
  providerPromptText: string | undefined,
  userText: string,
): string | null {
  if (!providerPromptText?.startsWith(FORK_CHAT_HISTORY_PREFIX)) return null;
  let candidate = providerPromptText;
  const trimmedUser = userText.trim();
  if (trimmedUser.length > 0) {
    for (const separator of ["\n\n", "\n"]) {
      const suffix = `${separator}${trimmedUser}`;
      if (candidate.endsWith(suffix)) {
        candidate = candidate.slice(0, -suffix.length);
        break;
      }
    }
  }
  if (candidate.endsWith(CLOSING_SUMMARY_TAG)) {
    return candidate;
  }
  const end = candidate.lastIndexOf(CLOSING_SUMMARY_TAG);
  if (end < 0) return null;
  return candidate.slice(0, end + CLOSING_SUMMARY_TAG.length);
}

/**
 * Hydrates `chat_history` attachment text from `providerPromptText` on timeline fetches,
 * and backfills legacy persisted fork rows written before `user_message.attachments` existed.
 */
export function attachLegacyForkChatHistory(
  item: AgentTimelineItem,
  providerPromptText: string | undefined,
): AgentTimelineItem {
  if (item.type !== "user_message") return item;
  const summary = extractForkChatHistorySummary(providerPromptText, item.text);
  if (item.attachments?.length) {
    if (!summary) return item;
    let changed = false;
    const hydrated = item.attachments.map((attachment) => {
      if (attachment.contextKind === "chat_history" && !attachment.text) {
        changed = true;
        return { ...attachment, text: summary };
      }
      return attachment;
    });
    return changed ? { ...item, attachments: hydrated } : item;
  }
  if (!summary) return item;
  return {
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
  };
}
