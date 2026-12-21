import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Pressable, Text } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoreRegistriesProvider } from "@/core-actions/testing";
import { ReplyFollowupsChipMenu, ReplyFollowupsForkProvider } from "./reply-followups-fork";

vi.mock("@/constants/layout", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/constants/layout")>()),
  useIsCompactFormFactor: () => false,
}));

function fireContextMenu(element: HTMLElement) {
  element.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: 120,
      clientY: 160,
    }),
  );
}

describe("ReplyFollowupsChipMenu", () => {
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("React", React);
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    root.unmount();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it("opens Fork in new chat on right-click, locks while pending, and leaves left-click intact", async () => {
    let finishFork!: () => void;
    const onFork = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishFork = resolve;
        }),
    );
    const onSend = vi.fn();

    flushSync(() =>
      root.render(
        <CoreRegistriesProvider>
          <ReplyFollowupsForkProvider onForkPrompt={onFork}>
            <ReplyFollowupsChipMenu prompt="Push commits to origin">
              <Pressable testID="followup-chip" onPress={onSend}>
                <Text>Push commits to origin</Text>
              </Pressable>
            </ReplyFollowupsChipMenu>
          </ReplyFollowupsForkProvider>
        </CoreRegistriesProvider>,
      ),
    );

    const chip = document.querySelector<HTMLElement>('[data-testid="followup-chip"]')!;
    flushSync(() => chip.click());
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onFork).not.toHaveBeenCalled();

    flushSync(() => fireContextMenu(chip));
    await expect
      .poll(() => document.querySelector('[data-testid="reply-followup-fork-in-new-chat"]'))
      .not.toBeNull();
    expect(onSend).toHaveBeenCalledTimes(1);

    const item = document.querySelector<HTMLElement>(
      '[data-testid="reply-followup-fork-in-new-chat"]',
    )!;
    expect(item.textContent).toContain("Fork in new chat");
    flushSync(() => item.click());
    await expect.poll(() => onFork.mock.calls.length).toBe(1);
    expect(onFork).toHaveBeenCalledWith("Push commits to origin");

    // Stays open and locked while the fork request is in flight.
    expect(document.querySelector('[data-testid="reply-followup-chip-menu"]')).not.toBeNull();
    flushSync(() => item.click());
    expect(onFork).toHaveBeenCalledTimes(1);

    finishFork();
    await expect
      .poll(() => document.querySelector('[data-testid="reply-followup-chip-menu"]'))
      .toBeNull();
  });

  it("renders the chip without a context menu when forking is unavailable", () => {
    const onSend = vi.fn();
    flushSync(() =>
      root.render(
        <CoreRegistriesProvider>
          <ReplyFollowupsForkProvider>
            <ReplyFollowupsChipMenu prompt="Run tests">
              <Pressable testID="followup-chip" onPress={onSend}>
                <Text>Run tests</Text>
              </Pressable>
            </ReplyFollowupsChipMenu>
          </ReplyFollowupsForkProvider>
        </CoreRegistriesProvider>,
      ),
    );

    const chip = document.querySelector<HTMLElement>('[data-testid="followup-chip"]')!;
    flushSync(() => fireContextMenu(chip));
    expect(document.querySelector('[data-testid="reply-followup-chip-trigger"]')).toBeNull();
    expect(document.querySelector('[data-testid="reply-followup-chip-menu"]')).toBeNull();
  });
});
