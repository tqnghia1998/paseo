import { Redirect, useLocalSearchParams } from "expo-router";
import { useRouteLocationSelector } from "@/navigation/route-location";
import { StartupSplashScreen } from "@/screens/startup-splash-screen";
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
import { useEmbeddedFolderWorkspace } from "@/patches/vibing/folder-workspace";
import { isEmbeddedChiefView, isEmbeddedMockPickerView } from "@/patches/vibing/focus-mode";
import { ChiefEmbeddedChat } from "@/patches/vibing/chief-chat";
import { MockPicker } from "@/patches/vibing/mock-picker";

const isDesktop = shouldUseDesktopDaemon();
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
    folder: isEmbeddedChiefView || isEmbeddedMockPickerView ? undefined : params.folder,
    embeddedLiveDesignMessaging: params["embedded-live-design"] === "1",
    targetServerId,
  });

  if (isEmbeddedChiefView) return <ChiefEmbeddedChat />;
  if (isEmbeddedMockPickerView) return <MockPicker />;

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

  const splash = <StartupSplashScreen bootstrapState={isDesktop ? bootstrapState : undefined} />;
  if (folderParam) {
    return splash;
  }

  if (startupRoute.kind === "redirect") {
    // The loading screen stays up until the target route paints; a redirect alone renders nothing.
    return (
      <>
        {splash}
        <Redirect href={startupRoute.href} />
      </>
    );
  }

  return splash;
}
