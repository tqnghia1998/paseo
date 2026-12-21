// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { EmbeddedBotsReady } from "./bots-ready";

const fake = vi.hoisted(() => ({ serverId: null as string | null }));

vi.mock("./workspace-boundary", () => ({
  useEmbeddedWorkspace: () => (fake.serverId ? { serverId: fake.serverId } : null),
}));
vi.mock("./host-messages", async (original) => ({
  ...(await original<typeof import("./host-messages")>()),
  getEmbeddedHostOrigin: () => "http://host",
}));

it("announces the committed Bots surface for the bound workspace and answers only its parent", () => {
  const postMessage = vi.spyOn(window.parent, "postMessage").mockImplementation(() => {});
  const view = renderHook(() => EmbeddedBotsReady({ serverId: "local" }));
  try {
    expect(postMessage).not.toHaveBeenCalled();
    fake.serverId = "local";
    view.rerender();
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: "paseo:bots-ready" },
      "http://host",
    );
    const probe = (origin: string, source: Window | null = window.parent) =>
      window.dispatchEvent(
        new MessageEvent("message", {
          origin,
          source,
          data: { type: "space:paseo-bots-ready-request" },
        }),
      );
    probe("http://other");
    probe("http://host", null);
    expect(postMessage).toHaveBeenCalledTimes(1);
    probe("http://host");
    expect(postMessage).toHaveBeenCalledTimes(2);
  } finally {
    postMessage.mockRestore();
    view.unmount();
  }
});
