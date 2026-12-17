import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text } from "react-native";
import { useTranslation } from "react-i18next";
import Check from "lucide-react-native/icons/check";
import Copy from "lucide-react-native/icons/copy";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { AgentAttachment } from "@getpaseo/protocol/messages";
import type { ComposerAttachment } from "@/attachments/types";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { mutedIconColorMapping } from "@/components/ui/icon-color";
import { paneContentToolbarIconSize, ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { useIsCompactFormFactor } from "@/constants/layout";
import { writeMarkdownToRichClipboard } from "@/utils/rich-clipboard";
import { getDefaultMarkdownClipboardEnvironment } from "@/utils/rich-clipboard-default-environment";

const OPENING_TAG_RE = /^<chat-history-summary>\r?\n?/;
const CLOSING_TAG_RE = /\r?\n?<\/chat-history-summary>$/;
const COPIED_RESET_MS = 1500;

const ThemedCopy = withUnistyles(Copy, mutedIconColorMapping);
const ThemedCheck = withUnistyles(Check, mutedIconColorMapping);

export interface ChatHistoryPreview {
  title: string;
  text: string;
}

export function formatChatHistoryPreviewText(raw: string): string {
  return raw.trim().replace(OPENING_TAG_RE, "").replace(CLOSING_TAG_RE, "").trim();
}

export function extractAgentChatHistoryPreview(
  attachment: AgentAttachment,
): ChatHistoryPreview | null {
  if (attachment.type !== "text" || attachment.contextKind !== "chat_history") {
    return null;
  }
  const text = formatChatHistoryPreviewText(attachment.text);
  if (!text) return null;
  return {
    title: attachment.title?.trim() || "Chat history",
    text,
  };
}

export function extractComposerChatHistoryPreview(
  attachment: ComposerAttachment,
): ChatHistoryPreview | null {
  if (attachment.kind === "chat_history" || attachment.kind === "agent_attachment") {
    return extractAgentChatHistoryPreview(attachment.attachment);
  }
  return null;
}

function ChatHistoryCopyButton({ content }: { content: string }) {
  const { t } = useTranslation();
  const compact = useIsCompactFormFactor();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = useCallback(async () => {
    if (!content) return;
    await writeMarkdownToRichClipboard(content, getDefaultMarkdownClipboardEnvironment());
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, COPIED_RESET_MS);
  }, [content]);

  const Glyph = copied ? ThemedCheck : ThemedCopy;
  return (
    <ToolbarButton
      compact={compact}
      label={copied ? t("message.actions.copied") : t("common.actions.copy")}
      onPress={handleCopy}
    >
      <Glyph size={paneContentToolbarIconSize(compact)} />
    </ToolbarButton>
  );
}

export function ChatHistoryViewerModal({
  preview,
  onClose,
}: {
  preview: ChatHistoryPreview | null;
  onClose: () => void;
}) {
  const content = preview?.text ?? "";
  const title = preview?.title ?? "Chat history";
  const header = useMemo(
    () => ({
      title,
      actions: <ChatHistoryCopyButton content={content} />,
    }),
    [content, title],
  );

  if (!preview) return null;
  return (
    <AdaptiveModalSheet
      visible
      onClose={onClose}
      desktopMaxWidth={800}
      testID="chat-history-context-viewer"
      header={header}
    >
      <Text selectable style={styles.text}>
        {preview.text}
      </Text>
    </AdaptiveModalSheet>
  );
}

const styles = StyleSheet.create((theme) => ({
  text: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.sm,
    flexShrink: 1,
  },
}));
