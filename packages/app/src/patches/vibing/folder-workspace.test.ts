// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WorkspaceDescriptor } from "@/stores/session-store";
import { openFolderWorkspace, useEmbeddedFolderWorkspace } from "./folder-workspace";

const runtime = vi.hoisted(() => ({
  connected: false,
  client: { openProject: vi.fn() },
  router: { replace: vi.fn() },
}));

vi.mock("expo-router", () => ({ useRouter: () => runtime.router }));
vi.mock("@/runtime/host-runtime", () => ({
  useHostRuntimeClient: () => runtime.client,
  useHostRuntimeIsConnected: () => runtime.connected,
}));

const existingWorkspace: WorkspaceDescriptor = {
  id: "workspace-existing",
  projectId: "project-1",
  projectDisplayName: "Repo",
  projectRootPath: "/workspace/repo",
  workspaceDirectory: "/workspace/repo-worktrees/feature-test",
  projectKind: "git",
  workspaceKind: "local_checkout",
  name: "feature-test",
  status: "done",
  statusEnteredAt: null,
  createdAt: null,
  lastUserMessageAt: null,
  archivingAt: null,
  diffStat: null,
  scripts: [],
};

describe("openFolderWorkspace", () => {
  it("uses the daemon's idempotent open-project path when the browser cache has not hydrated", async () => {
    const openProject = vi.fn().mockResolvedValue({
      workspace: existingWorkspace,
      error: null,
    });

    await expect(
      openFolderWorkspace({
        folderPath: "/workspace/repo-worktrees/feature-test",
        client: { openProject },
      }),
    ).resolves.toMatchObject({ id: "workspace-existing" });

    expect(openProject).toHaveBeenCalledWith("/workspace/repo-worktrees/feature-test");
  });

  it("resolves the current canonical workspace on every folder entry", async () => {
    const openProject = vi
      .fn()
      .mockResolvedValueOnce({ workspace: existingWorkspace, error: null })
      .mockResolvedValueOnce({
        workspace: { ...existingWorkspace, id: "workspace-canonical" },
        error: null,
      });

    await openFolderWorkspace({
      folderPath: "/workspace/repo-worktrees/feature-test/",
      client: { openProject },
    });

    await expect(
      openFolderWorkspace({
        folderPath: "/workspace/repo-worktrees/feature-test/",
        client: { openProject },
      }),
    ).resolves.toMatchObject({ id: "workspace-canonical" });

    expect(openProject).toHaveBeenCalledWith("/workspace/repo-worktrees/feature-test/");
    expect(openProject).toHaveBeenCalledTimes(2);
  });
});

it("opens the folder only after its client connects and retries after reconnect", async () => {
  runtime.client.openProject
    .mockRejectedValueOnce(new Error("Disconnected"))
    .mockResolvedValueOnce({ workspace: existingWorkspace, error: null });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const view = renderHook(() =>
    useEmbeddedFolderWorkspace({
      folder: existingWorkspace.workspaceDirectory,
      embeddedLiveDesignMessaging: false,
      targetServerId: "local",
    }),
  );
  try {
    expect(runtime.client.openProject).not.toHaveBeenCalled();
    runtime.connected = true;
    view.rerender();
    await waitFor(() => expect(log).toHaveBeenCalledOnce());
    runtime.connected = false;
    view.rerender();
    runtime.connected = true;
    view.rerender();
    await waitFor(() => expect(runtime.router.replace).toHaveBeenCalledOnce());
    expect(runtime.client.openProject).toHaveBeenCalledTimes(2);
  } finally {
    log.mockRestore();
    view.unmount();
  }
});
