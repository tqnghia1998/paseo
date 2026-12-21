/** @vitest-environment jsdom */
import { expect, it, vi } from "vitest";
import { createRecordingCoreRegistries } from "@/core-actions/testing";
import { createOverlayRegistry } from "../overlays";
import { createKeyboardPipeline } from "../pipeline";
import { attachDomKeyboardSource } from "./dom.web";

it("leaves Escape to the open confirmation and restores the agent shortcut when it closes", () => {
  const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const core = createRecordingCoreRegistries();
  const pipeline = createKeyboardPipeline({
    getContext: () => ({ isMac: true, usesDesktopBindings: true, commandCenterOpen: false }),
    keybindings: core.keybindings,
    isCapturing: () => false,
    overlays: createOverlayRegistry(),
  });
  const detach = attachDomKeyboardSource({
    keyDown: pipeline.keyDown,
    keyUp() {},
    blur() {},
    commandCenterOpen: () => false,
    subscribeCommandCenter: () => () => {},
    activeScopes: () => [],
    subscribeScopes: () => () => {},
  });
  const dialog = document.createElement("dialog");
  dialog.className = "paseo-embedded-confirm";
  dialog.open = true;
  const cancel = document.createElement("button");
  dialog.append(cancel);
  document.body.append(dialog);

  const escape = () =>
    new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
      cancelable: true,
    });
  try {
    const dismiss = escape();
    cancel.dispatchEvent(dismiss);
    expect(core.ranIds()).toEqual([]);
    expect(dismiss.defaultPrevented).toBe(false);

    dialog.remove();
    document.body.dispatchEvent(escape());
    expect(core.ranIds()).toEqual(["paseo/agent.interrupt"]);
  } finally {
    dialog.remove();
    detach();
    pipeline.dispose();
    visible.mockRestore();
  }
});
