import { useEffect, useCallback, useMemo, useState, type ReactNode } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { JsonValue } from "@getpaseo/protocol/agent-types";
import { BackHeader } from "@/components/headers/back-header";
import { RetainedPanel } from "@/components/retained-panel";
import {
  PaneFocusProvider,
  PaneProvider,
  createPaneFocusContextValue,
  type PaneContextValue,
  type PaneCommands,
} from "@/panels/pane-context";
import { getPanelRegistration } from "@/panels/panel-registry";
import { ensurePanelsRegistered } from "@/panels/register-panels";
import { buildDeterministicWorkspaceTabId } from "@/workspace-tabs/identity";
import type { WorkspaceTabTarget } from "@/workspace-tabs/model";
import { useStableEvent } from "@/hooks/use-stable-event";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { parseWorkspaceRef, workspaceRef } from "@/workspace/ref";
import { SheetPaneHostProvider, type SheetPaneHost } from "@/screens/workspace/sheet-pane/host";
import { WorkspaceProvider, WorkspaceScreenModelProvider } from "@/workspace/context";
import {
  createWorkspaceHostPort,
  createWorkspaceScreenModel,
  type WorkspaceScreenModel,
} from "@/workspace/screen-model";

// Vibing supplies terminals, the browser and setup itself; drafts are Bots chats.
type UnshownKind = "new_tab" | "draft" | "terminal" | "browser" | "setup";
export type BotChatPanelTarget = Exclude<WorkspaceTabTarget, { kind: UnshownKind }>;

const UNSHOWN_KINDS: ReadonlySet<WorkspaceTabTarget["kind"]> = new Set<UnshownKind>([
  "new_tab",
  "draft",
  "terminal",
  "browser",
  "setup",
]);

export function isBotChatPanelTarget(target: WorkspaceTabTarget): target is BotChatPanelTarget {
  return !UNSHOWN_KINDS.has(target.kind);
}

export interface BotChatPanelEntry {
  /** Stable per target, like a workspace tab id. */
  id: string;
  target: BotChatPanelTarget;
  state?: JsonValue;
  revision: number;
}

interface PanelStack {
  chatKey: string | null;
  entries: BotChatPanelEntry[];
  /**
   * The diff closed with Back. A workspace keeps its diff tab mounted, and the diff publishes
   * review comments to the composer only while mounted, so Bots keeps it mounted but hidden.
   */
  retained: BotChatPanelEntry | null;
}

/**
 * Panels opened from one chat in place of workspace tabs (subagents, Changes, files, plugin
 * panels), innermost last. Selecting another chat clears them.
 */
export function useBotChatPanelStack(chatKey: string | null) {
  const [stack, setStack] = useState<PanelStack>({
    chatKey,
    entries: [],
    retained: null,
  });
  const current = stack.chatKey === chatKey ? stack : { chatKey, entries: [], retained: null };
  const update = useCallback(
    (change: (stack: PanelStack) => Omit<PanelStack, "chatKey">) => {
      setStack((previous) => ({
        chatKey,
        ...change(
          previous.chatKey === chatKey ? previous : { chatKey, entries: [], retained: null },
        ),
      }));
    },
    [chatKey],
  );
  const open = useCallback(
    (target: WorkspaceTabTarget) => {
      if (!isBotChatPanelTarget(target)) return false;
      const id = buildDeterministicWorkspaceTabId(target);
      update(({ entries, retained }) => {
        const top = entries.at(-1);
        // Reopening the top panel retargets it, e.g. a diff focusing another file.
        if (top?.id === id)
          return {
            entries: [...entries.slice(0, -1), { ...top, target, revision: top.revision + 1 }],
            retained,
          };
        if (retained?.id === id)
          return {
            entries: [...entries, { ...retained, target, revision: retained.revision + 1 }],
            retained: null,
          };
        return { entries: [...entries, { id, target, revision: 0 }], retained };
      });
      return true;
    },
    [update],
  );
  const back = useCallback(
    () =>
      update(({ entries, retained }) => {
        const top = entries.at(-1);
        return {
          entries: entries.slice(0, -1),
          retained: top?.target.kind === "working_diff" ? top : retained,
        };
      }),
    [update],
  );
  const close = useCallback(
    () =>
      update(({ entries, retained }) => ({
        entries: [],
        retained:
          entries.toReversed().find((entry) => entry.target.kind === "working_diff") ?? retained,
      })),
    [update],
  );
  const setEntryState = useCallback(
    (id: string, state: JsonValue) =>
      update(({ entries, retained }) => ({
        entries: entries.map((entry) => (entry.id === id ? { ...entry, state } : entry)),
        retained: retained?.id === id ? { ...retained, state } : retained,
      })),
    [update],
  );
  return {
    top: current.entries.at(-1) ?? null,
    retained: current.retained,
    open,
    back,
    close,
    setEntryState,
  };
}

export type BotChatPane = PaneContextValue & {
  target: WorkspaceTabTarget;
  state?: JsonValue;
  panelRevision?: number;
};
export type BotChatPanelPane = BotChatPane & { target: BotChatPanelTarget };

export function buildBotChatPanes(input: {
  serverId: string;
  workspaceId: string;
  owner: string;
  currentAgentId: string | null;
  activeDraftId: string | null;
  panel: BotChatPanelEntry | null;
  retained: BotChatPanelEntry | null;
  panelAgentId: string | null;
  panelAgentWorkspaceId: string | null;
  openTarget: (target: WorkspaceTabTarget) => boolean;
  closePanel: () => void;
  setEntryState: (id: string, state: JsonValue) => void;
  onSelectChat: (agentId: string | null, draftId?: string) => void;
}): {
  pane: BotChatPane | null;
  panelPanes: { pane: BotChatPanelPane; visible: boolean }[];
} {
  const {
    serverId,
    workspaceId,
    owner,
    currentAgentId,
    activeDraftId,
    panel,
    retained,
    panelAgentId,
    panelAgentWorkspaceId,
    openTarget,
    closePanel,
    setEntryState,
    onSelectChat,
  } = input;

  const workspace = parseWorkspaceRef({ serverId, workspaceId });
  if (!workspace) return { pane: null, panelPanes: [] };
  const openTab: PaneCommands["openTab"] = (target) => {
    if (!openTarget(target)) {
      navigateToWorkspace({ ...workspace, target });
    }
  };
  const shared = {
    openTab,
    openPreferredTarget: openTab,
    openTargetToSide: openTab,
    openFileInWorkspace: ({ location }: Parameters<PaneCommands["openFileInWorkspace"]>[0]) =>
      openTab({ kind: "file", ...location }),
    openImportSheet: () => {},
  };
  const toPanelPane = (entry: BotChatPanelEntry): BotChatPanelPane => ({
    host: "main",
    paneId: owner,
    workspace:
      entry.target.kind === "agent" &&
      entry.target.agentId === panelAgentId &&
      panelAgentWorkspaceId
        ? workspaceRef(serverId, panelAgentWorkspaceId)
        : workspace,
    tabId: `${owner}:${entry.id}`,
    target: entry.target,
    state: entry.state,
    panelRevision: entry.revision,
    commands: {
      ...shared,
      retargetCurrentTab: openTab,
      setCurrentTabState: (state) => setEntryState(entry.id, state),
      closeCurrentTab: closePanel,
    },
  });

  return {
    pane: {
      host: "main",
      paneId: owner,
      workspace,
      tabId: currentAgentId ?? activeDraftId ?? owner,
      target: currentAgentId
        ? { kind: "agent", agentId: currentAgentId }
        : { kind: "draft", draftId: activeDraftId ?? owner },
      commands: {
        ...shared,
        retargetCurrentTab: (target) => {
          if (target.kind === "agent") onSelectChat(target.agentId);
          else openTab(target);
        },
        setCurrentTabState: () => {},
        closeCurrentTab: () => onSelectChat(null),
      },
    },
    panelPanes: [
      ...(panel ? [{ pane: toPanelPane(panel), visible: true }] : []),
      ...(retained ? [{ pane: toPanelPane(retained), visible: false }] : []),
    ],
  };
}

/** Embedded panes use native chat and sheet content without mounting a workspace screen. */
export function BotChatPaneProviders({
  pane,
  active,
  focused,
  children,
}: {
  pane: BotChatPane;
  active: boolean;
  focused: boolean;
  children: ReactNode;
}) {
  const { workspace, tabId, paneId, host, panelRevision } = pane;
  // A state write must not change command identity for the mounted panel.
  const latest = useStableEvent(() => pane.commands);
  const context = useMemo<PaneContextValue>(
    () => ({
      workspace,
      tabId,
      paneId,
      host,
      commands: {
        openTab: (target) => latest().openTab(target),
        openPreferredTarget: (target, source) => latest().openPreferredTarget(target, source),
        openTargetToSide: (target) => latest().openTab(target),
        retargetCurrentTab: (target) => latest().retargetCurrentTab(target),
        setCurrentTabState: (state) => latest().setCurrentTabState(state),
        closeCurrentTab: () => latest().closeCurrentTab(),
        openFileInWorkspace: (request) => latest().openFileInWorkspace(request),
        openImportSheet: () => latest().openImportSheet(),
      },
    }),
    [workspace, tabId, paneId, host, latest],
  );
  // SheetPane bridges this model across its portal. Its WorkspacePaneContent binds
  // commands from the model, so sheet links must use the same stack as the chat.
  const model = useMemo<WorkspaceScreenModel>(() => {
    const open = (target: WorkspaceTabTarget) => {
      latest().openTab(target);
      return null; // No layout tab to reveal.
    };
    const base = createWorkspaceScreenModel(
      workspace,
      createWorkspaceHostPort({
        onUserAction: () => {},
        reportCopy: () => {},
        reportTerminal: () => {},
        reportScriptFailure: () => {},
      }),
    );
    return {
      ...base,
      commands: {
        ...base.commands,
        tabs: {
          ...base.commands.tabs,
          open,
          openPreview: open,
          openBeside: open,
          replace: (_tabId: string, target: WorkspaceTabTarget) => open(target),
        },
        files: {
          open: (location) => open({ kind: "file", ...location }),
          openPreferred: ({ location }) => open({ kind: "file", ...location }),
          openFromPane: ({ request }) => open({ kind: "file", ...request.location }),
        },
      },
    };
  }, [workspace, latest]);
  useEffect(() => () => model.dispose(), [model]);
  const focus = useMemo(
    () =>
      createPaneFocusContextValue({
        isWorkspaceFocused: active,
        isPaneFocused: focused,
      }),
    [active, focused],
  );
  const sheetHost = useMemo<SheetPaneHost>(
    () => ({
      isWorkspaceFocused: active,
    }),
    [active],
  );

  return (
    <WorkspaceProvider workspace={workspace}>
      <WorkspaceScreenModelProvider model={model}>
        <SheetPaneHostProvider value={sheetHost}>
          <PaneProvider
            value={context}
            target={pane.target}
            state={pane.state}
            panelRevision={panelRevision}
          >
            <PaneFocusProvider value={focus}>{children}</PaneFocusProvider>
          </PaneProvider>
        </SheetPaneHostProvider>
      </WorkspaceScreenModelProvider>
    </WorkspaceProvider>
  );
}

/**
 * The chat with the panel opened from it on top. The chat, and a diff closed with Back, stay
 * mounted underneath, keeping drafts, scroll position and review comments.
 */
export function BotChatPanelLayer({
  panes,
  active,
  onBack,
  testID,
  children,
}: {
  panes: ReadonlyArray<{ pane: BotChatPanelPane; visible: boolean }>;
  active: boolean;
  onBack(): void;
  testID?: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.container} testID={testID}>
      <RetainedPanel active={!panes.some(({ visible }) => visible)}>{children}</RetainedPanel>
      {panes.map(({ pane, visible }) => (
        <RetainedPanel key={pane.tabId} active={visible}>
          <BotChatPanelView pane={pane} active={active && visible} onBack={onBack} />
        </RetainedPanel>
      ))}
    </View>
  );
}

/** A panel as its workspace tab would show it, under a Back header. */
function BotChatPanelView({
  pane,
  active,
  onBack,
}: {
  pane: BotChatPanelPane;
  active: boolean;
  onBack(): void;
}) {
  ensurePanelsRegistered();
  const registration = getPanelRegistration(pane.target.kind);
  if (!registration) throw new Error(`No panel registration for kind: ${pane.target.kind}`);
  const descriptor = registration.useDescriptor(pane.target as never, {
    serverId: pane.workspace.serverId,
    workspaceId: pane.workspace.workspaceId,
    tabId: pane.tabId,
  });
  const Panel = registration.component;
  return (
    <View style={styles.container} testID="bots-panel">
      <BackHeader title={descriptor.label} onBack={onBack} />
      <BotChatPaneProviders pane={pane} active={active} focused={active}>
        <Panel />
      </BotChatPaneProviders>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minWidth: 0, minHeight: 0 },
});
