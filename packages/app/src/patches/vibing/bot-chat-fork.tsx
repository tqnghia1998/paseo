import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { AgentAttachment } from "@getpaseo/protocol/messages";
import { handoffCreatedAgentMessageSubmission } from "@/composer/submission/writer";
import type { ForkAgentSource } from "@/hooks/use-fork-agent";
import { generateDraftId } from "@/stores/draft-keys";
import { createUserMessage, generateMessageId } from "@/types/stream";
import type { NativeBotChatProps } from "./bot-chat-types";

export interface BotChatForkStartInput {
  prompt: string;
  attachment: AgentAttachment;
  agent: ForkAgentSource;
}

export function buildBotForkStartMessage(
  input: BotChatForkStartInput,
): Parameters<NativeBotChatProps["onStart"]>[0] {
  const { prompt, attachment, agent } = input;
  const featureValues =
    agent.options && Object.keys(agent.options).length > 0 ? { ...agent.options } : undefined;
  const agentSettings = agent.provider
    ? {
        provider: agent.provider,
        model: agent.model ?? agent.runtimeInfo?.model ?? null,
        modeId: agent.currentModeId ?? agent.runtimeInfo?.modeId ?? null,
        thinkingOptionId: agent.thinkingOptionId ?? agent.runtimeInfo?.thinkingOptionId ?? null,
        ...(featureValues ? { featureValues } : {}),
      }
    : undefined;

  return {
    text: prompt,
    messageId: generateMessageId(),
    images: [],
    attachments: [attachment],
    ...(agentSettings ? { agentSettings } : {}),
  };
}

/**
 * Starts a forked bot chat directly and hands off the initial user message (with its
 * `Chat history` attachment) to the client stream store, matching `useDraftAgentCreateFlow`.
 */
export async function startBotForkChat(input: {
  serverId: string;
  fork: BotChatForkStartInput;
  onStart: (
    message: Parameters<NativeBotChatProps["onStart"]>[0],
  ) => Promise<string | null | undefined>;
}): Promise<string | null | undefined> {
  const message = buildBotForkStartMessage(input.fork);
  const createdAgentId = await input.onStart(message);
  if (createdAgentId) {
    handoffCreatedAgentMessageSubmission(
      input.serverId,
      createdAgentId,
      createUserMessage({
        clientMessageId: message.messageId,
        text: message.text,
        timestamp: new Date(),
        attachments: message.attachments,
      }),
    );
  }
  return createdAgentId;
}

const BotChatForkContext = createContext<{
  createDraftId: () => string;
  openDraft: (draftId: string) => void;
  startFork?: (input: BotChatForkStartInput) => Promise<void>;
} | null>(null);

export function BotChatForkProvider({
  openDraft,
  startFork,
  draftIdPrefix,
  children,
}: {
  openDraft: (draftId: string) => void;
  startFork?: (input: BotChatForkStartInput) => Promise<void>;
  draftIdPrefix?: string;
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({
      createDraftId: () =>
        draftIdPrefix ? `${draftIdPrefix}:${generateDraftId()}` : generateDraftId(),
      openDraft,
      ...(startFork ? { startFork } : {}),
    }),
    [draftIdPrefix, openDraft, startFork],
  );
  return <BotChatForkContext.Provider value={value}>{children}</BotChatForkContext.Provider>;
}

export function useBotChatFork() {
  return useContext(BotChatForkContext);
}
