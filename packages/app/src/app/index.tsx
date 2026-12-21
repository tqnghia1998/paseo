import React from "react";
import { useLocalSearchParams, type Href } from "expo-router";
import { useRouteLocationSelector } from "@/navigation/route-location";
import { StartupRouteSurface } from "@/screens/startup-redirect-surface";
import { useEarliestOnlineHostServerId, useHostRuntimeBootstrapState } from "@/app/_layout";
import {
  resolveStartupRoute,
  resolveWorkspaceSelectionStatus,
} from "@/navigation/host-runtime-bootstrap";
import { useHostRegistryStatus, useHosts } from "@/runtime/host-runtime";
import { useHasHydratedWorkspaces, useWorkspaceExists } from "@/stores/session-store-hooks";
import {
  useIsLastWorkspaceSelectionHydrated,
  useLastWorkspaceSelection,
} from "@/stores/navigation-active-workspace-store";
import { shouldUseDesktopDaemon } from "@/desktop/daemon/desktop-daemon";
import { resolveEmbeddedTasksEntryRoute } from "@/patches/vibing/embedded-tools";
import { useEmbeddedFolderWorkspace } from "@/patches/vibing/folder-workspace";
import {
  isEmbeddedChiefView,
  isEmbeddedMockPickerView,
  isEmbeddedTasksView,
} from "@/patches/vibing/focus-mode";
import { ChiefEmbeddedChat } from "@/patches/vibing/chief-chat";
import { MockPicker } from "@/patches/vibing/mock-picker";

const isDesktop = shouldUseDesktopDaemon();
const isSpecialEmbeddedView =
  isEmbeddedChiefView || isEmbeddedMockPickerView || isEmbeddedTasksView;

function EmbeddedTasksEntry({
  serverId,
  bootstrapState,
}: {
  serverId: string | null;
  bootstrapState: ReturnType<typeof useHostRuntimeBootstrapState>;
}) {
  return (
    <StartupRouteSurface
      redirectHref={serverId ? (resolveEmbeddedTasksEntryRoute(serverId) as Href) : null}
      bootstrapState={isDesktop ? bootstrapState : undefined}
    />
  );
}

export default function Index() {
  const pathname = useRouteLocationSelector((location) => location.pathname);
  const params = useLocalSearchParams<{ folder?: string; "embedded-live-design"?: string }>();

  const bootstrapState = useHostRuntimeBootstrapState();
  const anyOnlineHostServerId = useEarliestOnlineHostServerId();
  const hosts = useHosts();
  const hostRegistryStatus = useHostRegistryStatus();
  const workspaceSelection = useLastWorkspaceSelection();
  const isWorkspaceSelectionLoaded = useIsLastWorkspaceSelectionHydrated();
  const workspaceSelectionServerId = workspaceSelection?.serverId ?? null;
  const workspaceSelectionWorkspaceId = workspaceSelection?.workspaceId ?? null;
  const hasHydratedWorkspaceSelectionHost = useHasHydratedWorkspaces(workspaceSelectionServerId);
  const workspaceSelectionExists = useWorkspaceExists(
    workspaceSelectionServerId,
    workspaceSelectionWorkspaceId,
  );
  const targetServerId = anyOnlineHostServerId || hosts[0]?.serverId || null;

  const folderParam = useEmbeddedFolderWorkspace({
    folder: isSpecialEmbeddedView ? undefined : params.folder,
    embeddedLiveDesignMessaging: params["embedded-live-design"] === "1",
    targetServerId,
  });

  if (isEmbeddedChiefView) return <ChiefEmbeddedChat />;
  if (isEmbeddedMockPickerView) return <MockPicker />;
  if (isEmbeddedTasksView) {
    return <EmbeddedTasksEntry serverId={targetServerId} bootstrapState={bootstrapState} />;
  }

  const startupRoute = resolveStartupRoute({
    route: { kind: "index", pathname },
    startupBlocker: bootstrapState.startupBlocker,
    hostRegistryStatus,
    hosts,
    anyOnlineHostServerId,
    workspaceSelection,
    workspaceSelectionStatus: resolveWorkspaceSelectionStatus({
      hasHydratedWorkspaces: hasHydratedWorkspaceSelectionHost,
      workspaceExists: workspaceSelectionExists,
    }),
    isWorkspaceSelectionLoaded,
    isWaitingForHost: bootstrapState.isWaitingForHost,
    isWaitingForSetup: bootstrapState.isWaitingForSetup,
  });

  return (
    <StartupRouteSurface
      redirectHref={!folderParam && startupRoute.kind === "redirect" ? startupRoute.href : null}
      bootstrapState={isDesktop ? bootstrapState : undefined}
    />
  );
}
