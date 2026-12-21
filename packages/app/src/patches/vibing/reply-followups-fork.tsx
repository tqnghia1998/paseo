import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import Split from "lucide-react-native/icons/split";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import {
  resolveAssistantTurnForkBoundary,
  type AssistantTurnForkBoundary,
} from "@/agent-stream/turn-boundary";
import { isTurnTrigger } from "@/agent-stream/turn-membership";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useStableEvent } from "@/hooks/use-stable-event";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { getAssistantReply, type PluginTimelineStreamItem, type StreamItem } from "@/types/stream";
import { REPLY_FOLLOWUPS_ROW_KIND } from "./reply-followups";

export type ReplyFollowupsForkHandler = (prompt: string) => Promise<void> | void;

export interface ReplyFollowupsChipMenuProps {
  prompt: string;
  disabled?: boolean;
  children: ReactNode;
}

const ReplyFollowupsForkContext = createContext<ReplyFollowupsForkHandler | null>(null);

const ThemedSplit = withUnistyles(Split);
const foregroundColorMapping = (theme: Theme) => ({ color: theme.colors.foreground });

/**
 * Resolves the fork boundary for a `reply-followups` chip row to its own turn.
 * Prefers the preceding assistant reply in the same turn (matching `CompletedTurnFooter`
 * and normalized legacy row placement), falling back to the chip row's own timeline cursor
 * when a footer-only reply was stripped from the stream.
 */
export function resolveReplyFollowupsForkBoundary(input: {
  items: readonly StreamItem[];
  item: PluginTimelineStreamItem;
  supportsTimelineCursor: boolean;
}): AssistantTurnForkBoundary | undefined {
  const { items, item, supportsTimelineCursor } = input;
  const index = items.findIndex((candidate) => candidate.id === item.id);
  if (index > 0) {
    for (let i = index - 1; i >= 0; i--) {
      if (getAssistantReply(items[i])) {
        const boundary = resolveAssistantTurnForkBoundary({
          items,
          startIndex: i,
          supportsTimelineCursor,
        });
        if (boundary) return boundary;
      }
      if (isTurnTrigger(items[i])) break;
    }
  }
  if (supportsTimelineCursor && item.timelineCursor) {
    return {
      boundaryCursor: {
        epoch: item.timelineCursor.epoch,
        seq: item.timelineCursor.seq,
      },
    };
  }
  return undefined;
}

export function ReplyFollowupsForkProvider({
  onForkPrompt,
  children,
}: {
  onForkPrompt?: ReplyFollowupsForkHandler;
  children: ReactNode;
}) {
  const stableFork = useStableEvent((prompt: string) => onForkPrompt?.(prompt));
  if (!onForkPrompt) return children;
  return (
    <ReplyFollowupsForkContext.Provider value={stableFork}>
      {children}
    </ReplyFollowupsForkContext.Provider>
  );
}

export function ReplyFollowupsChipMenu({
  prompt,
  disabled = false,
  children,
}: ReplyFollowupsChipMenuProps) {
  const onForkPrompt = useContext(ReplyFollowupsForkContext);
  const [isOpen, setIsOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next && pending) return;
      setIsOpen(next);
    },
    [pending],
  );

  const handleSelect = useCallback(async () => {
    if (!onForkPrompt || pending) return;
    setPending(true);
    try {
      await onForkPrompt(prompt);
    } finally {
      if (mountedRef.current) {
        setPending(false);
        setIsOpen(false);
      }
    }
  }, [onForkPrompt, pending, prompt]);

  const forkIcon = useMemo(
    () => <ThemedSplit size={ICON_SIZE.sm} uniProps={foregroundColorMapping} />,
    [],
  );

  if (!onForkPrompt) return children;

  return (
    <ContextMenu open={isOpen} onOpenChange={handleOpenChange}>
      <ContextMenuTrigger
        contextOnly
        disabled={disabled || pending}
        style={styles.trigger}
        testID="reply-followup-chip-trigger"
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent align="start" minWidth={200} testID="reply-followup-chip-menu">
        <ContextMenuItem
          closeOnSelect={false}
          disabled={pending}
          leading={forkIcon}
          onSelect={handleSelect}
          status={pending ? "pending" : undefined}
          testID="reply-followup-fork-in-new-chat"
        >
          Fork in new chat
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function replyFollowupsTimelineExtraProps(
  item: PluginTimelineStreamItem,
  onForkPrompt?: ReplyFollowupsForkHandler,
): { chipMenu: ComponentType<ReplyFollowupsChipMenuProps> } | undefined {
  if (item.itemKind !== REPLY_FOLLOWUPS_ROW_KIND || !onForkPrompt) return undefined;
  return { chipMenu: ReplyFollowupsChipMenu };
}

const styles = StyleSheet.create(() => ({
  trigger: {
    maxWidth: "100%",
  },
}));
