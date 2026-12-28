import { useId, useRef, useState, useMemo, useCallback, type ReactNode } from "react";
import { Text, View, type ViewStyle } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { CHAT_COLUMN_RAIL_DATASET, ChatColumnRailSurface } from "@/chat-rail";
import { Composer } from "@/composer";
import type { DictationTarget } from "@/dictation";
import { ComposerDock } from "@/composer/dock";
import { useComposerEditingSession, useComposerFullscreen } from "@/composer/editing-session";
import { useAgentInputDraft } from "@/composer/draft/input-draft";
import { useDraftAgentCreateFlow } from "@/composer/draft/create-flow";
import { FileDropZone } from "@/components/file-drop/file-drop-zone";
import { uploadImageAttachments } from "@/attachments/service";
import type { MessagePayload } from "@/composer/types";
import type { NativeBotChatProps } from "./bot-chat-types";
import { useDraftWorkspaceAttachmentScopeKey } from "@/attachments/workspace-attachments-store";
import { ComposerImportPill } from "@/composer/draft/import-pill";
import { COMPOSER_PILL_CLEARANCE, COMPOSER_PILL_MIN_HEIGHT } from "@/composer/pill-styles";
import { ImportSessionSheet } from "@/components/import-session-sheet";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { shouldAutoFocusWorkspaceDraftComposer } from "@/screens/workspace/workspace-draft-pane-focus";

import { PluginComposerPills } from "@/plugins";
import { useIsCompactFormFactor } from "@/constants/layout";
import { botChatDraftId } from "./bot-chat-scope";
import { FormPreferencesScopeContext } from "@/hooks/use-form-preferences";
import { CreateAgentPreferencesService } from "@/create-agent-preferences/service";
import { botChatStartSettings } from "./bot-chat-runtime";

export function NativeBotChatDraft(props: Omit<NativeBotChatProps, "agentId" | "onSelectChat">) {
  const draftId = props.draftId ?? botChatDraftId(props.botId, props.workspaceId ?? props.cwd);
  return <ScopedBotChatDraft key={draftId} {...props} draftId={draftId} />;
}

function ScopedBotChatDraft(
  props: Omit<NativeBotChatProps, "agentId" | "onSelectChat"> & { draftId: string },
) {
  // Keep per-conversation choices out of global composer defaults and later bot drafts.
  const id = useId();
  const [service] = useState(
    () => new CreateAgentPreferencesService({ read: async () => null, write: async () => {} }),
  );
  const scope = useMemo(() => ({ id: `bot:${id}`, service }), [id, service]);
  return (
    <FormPreferencesScopeContext.Provider value={scope}>
      <BotChatDraft {...props} />
    </FormPreferencesScopeContext.Provider>
  );
}

function BotChatDraft(
  props: Omit<NativeBotChatProps, "agentId" | "onSelectChat"> & {
    draftId: string;
  },
) {
  const { serverId, cwd, onStart, importLabels, onImported, draftId } = props;
  const compact = useIsCompactFormFactor();
  const draftAttachmentScopeKey = useDraftWorkspaceAttachmentScopeKey(draftId);
  const attachmentScopeKeys = useMemo(() => [draftAttachmentScopeKey], [draftAttachmentScopeKey]);
  const createdAgentId = useRef<string | undefined>(undefined);
  const resolveAgentId = useCallback(() => createdAgentId.current, []);
  const draftKey = `draft:${serverId}:${draftId}`;
  // A bot draft has no tab of its own to bring back, so dictation has nowhere to reopen.
  const dictationTarget = useMemo<DictationTarget>(
    () => ({ key: draftKey, sendsTo: draftKey, open: null }),
    [draftKey],
  );
  const input = useAgentInputDraft({
    draftKey,
    composer: {
      initialServerId: serverId,
      initialValues: {
        provider: props.provider,
        model: props.model,
        modeId: props.modeId,
        thinkingOptionId: props.thinkingOptionId,
      },
      lockedWorkingDir: cwd,
      isVisible: props.active,
      retainSelectionWhenHidden: true,
    },
  });
  const editingSession = useComposerEditingSession("chat");
  const fullscreen = useComposerFullscreen(editingSession);
  const client = useHostRuntimeClient(serverId);
  const flow = useDraftAgentCreateFlow({
    draftId,
    getPendingServerId: () => serverId,
    buildDraftAgent: () => null,
    createRequest: async ({ attempt, text, images = [], attachments = [] }) => {
      const runtimeChoice = botChatStartSettings(input.composerState);
      const uploaded = client ? await uploadImageAttachments({ client, images }) : undefined;
      if (images.length && uploaded?.length !== images.length)
        throw new Error("Could not upload every image attachment");
      const agentId = await onStart({
        text,
        messageId: attempt.clientMessageId,
        images: [],
        attachments: [...attachments, ...(uploaded ?? [])],
        ...runtimeChoice,
      });
      createdAgentId.current = agentId;
      return { agentId, result: undefined };
    },
    onCreateSuccess: () => {},
  });
  const { handleCreateFromInput, isSubmitting: submitting } = flow;
  const submit = useCallback(
    (payload: MessagePayload) =>
      handleCreateFromInput({
        text: payload.text.trim() || "See the attached files.",
        attachments: payload.attachments,
        cwd,
      }),
    [handleCreateFromInput, cwd],
  );
  const connected = useHostRuntimeIsConnected(serverId);
  const [importOpen, setImportOpen] = useState(false);
  const openImport = useCallback(() => setImportOpen(true), []);
  const closeImport = useCallback(() => setImportOpen(false), []);
  // Bot chats are scoped to the bound worktree, so imports stay there too.
  const canImport = Boolean(importLabels && onImported && props.workspaceId && cwd);
  const agentControls = useMemo(
    () =>
      input.composerState
        ? { ...input.composerState.agentControls, disabled: submitting }
        : undefined,
    [input.composerState, submitting],
  );
  return (
    <ChatColumnRailSurface serverId={serverId}>
      <FileDropZone style={styles.container}>
        <ComposerDock fullscreen={fullscreen}>
          <View style={styles.container} />
          <View style={styles.inputArea}>
            {input.composerState?.hasUserModifiedAgentSettings ? (
              <Text style={styles.runtimeHint} dataSet={CHAT_COLUMN_RAIL_DATASET}>
                Applies to this chat and delegated team members.
              </Text>
            ) : null}
            {!submitting && !fullscreen ? (
              <View style={styles.importPillRow} dataSet={CHAT_COLUMN_RAIL_DATASET}>
                <DraftPillContent>
                  {canImport ? (
                    <ComposerImportPill onPress={openImport} disabled={!connected} />
                  ) : null}
                  {props.workspaceId ? (
                    <PluginComposerPills
                      serverId={serverId}
                      workspaceId={props.workspaceId}
                      agentId={draftId}
                      compact={compact}
                    />
                  ) : null}
                </DraftPillContent>
              </View>
            ) : null}
            <Composer
              agentId={draftId}
              workspaceId={props.workspaceId}
              resolveLiveDesignAgentId={resolveAgentId}
              serverId={serverId}
              isPaneFocused={props.active}
              dictationTarget={dictationTarget}
              autoFocus={shouldAutoFocusWorkspaceDraftComposer({
                isPaneFocused: props.active,
                isSubmitting: submitting,
              })}
              onSubmitMessage={submit}
              isSubmitLoading={submitting || !cwd}
              textSource={input.textSource}
              onChangeText={input.editText}
              textReplacement={input.textReplacement}
              attachments={input.attachments}
              attachmentScopeKeys={attachmentScopeKeys}
              onChangeAttachments={input.setAttachments}
              cwd={cwd}
              clearDraft={input.clear}
              getDraftRevision={input.getRevision}
              editingSession={editingSession}
              commandDraft={input.composerState?.commandDraft}
              agentControls={agentControls}
            />
          </View>
        </ComposerDock>
        {canImport ? (
          <ImportSessionSheet
            visible={importOpen}
            client={client}
            serverId={serverId}
            cwd={cwd}
            workspaceId={props.workspaceId}
            labels={importLabels}
            scopeLocked
            onClose={closeImport}
            onImportedAgent={onImported}
          />
        ) : null}
      </FileDropZone>
    </ChatColumnRailSurface>
  );
}

function DraftPillContentView({
  children,
  contentMaxWidth,
}: {
  children: ReactNode;
  contentMaxWidth: ViewStyle["maxWidth"];
}) {
  return <View style={[styles.importPillContent, { maxWidth: contentMaxWidth }]}>{children}</View>;
}

// Settings temporarily uses the ordinary chat width; subscribe when this retained draft returns.
const DraftPillContent = withUnistyles(DraftPillContentView, (theme) => ({
  contentMaxWidth: theme.contentMaxWidth,
}));

const styles = StyleSheet.create((theme) => ({
  container: { flex: 1 },
  // Composer pads itself; extra inset here would shift it when the draft becomes a chat.
  inputArea: { width: "100%" },
  runtimeHint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    textAlign: "center",
    paddingHorizontal: theme.spacing[4],
    paddingBottom: theme.spacing[2],
  },
  importPillRow: {
    width: "100%",
    alignItems: "center",
    paddingHorizontal: theme.spacing[4],
    paddingBottom: {
      xs: COMPOSER_PILL_CLEARANCE.compact,
      md: COMPOSER_PILL_CLEARANCE.wide,
    },
  },
  importPillContent: {
    minHeight: COMPOSER_PILL_MIN_HEIGHT,
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
}));
