import { describe, expect, it } from "vitest";
import { shouldUseEmbeddedTasksView } from "./focus-mode";

describe("embedded Tasks board view", () => {
  it("recognizes framed ?view=tasks and named paseo-global:tasks frames only in embedded mode", () => {
    expect(shouldUseEmbeddedTasksView(true, true, "?view=tasks")).toBe(true);
    expect(shouldUseEmbeddedTasksView(true, true, "", "paseo-global:tasks")).toBe(true);
    expect(shouldUseEmbeddedTasksView(false, true, "?view=tasks")).toBe(false);
    expect(shouldUseEmbeddedTasksView(true, false, "?view=tasks")).toBe(false);
    expect(shouldUseEmbeddedTasksView(true, true, "?view=bots")).toBe(false);
  });
});
