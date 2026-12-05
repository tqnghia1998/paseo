import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

// Chief uses the same conversation controls as ordinary chats.
const composer = readFileSync(resolve(__dirname, "../../composer/index.tsx"), "utf8");

it("keeps the normal composer controls available in the Chief frame", () => {
  expect(composer).not.toContain("configurationLocked");
  expect(readFileSync(resolve(__dirname, "../../panels/agent-panel.tsx"), "utf8")).not.toContain(
    "configurationLocked={isEmbeddedChiefView}",
  );
});

it("uses the shared session mutations for the Chief model, mode, thinking and feature controls", () => {
  const mutations = readFileSync(resolve(__dirname, "../../composer/agent-mutations.ts"), "utf8");
  for (const [file, name] of [
    ["../../composer/agent-controls/index.tsx", "Model"],
    ["../../composer/agent-controls/index.tsx", "Options"],
    ["../../composer/agent-controls/index.tsx", "ThinkingOption"],
    ["../../composer/agent-controls/mode-control.tsx", "Mode"],
  ] as const) {
    expect(readFileSync(resolve(__dirname, file), "utf8")).toContain(`setLiveAgent${name}(`);
    expect(mutations).toContain(`client.setAgent${name}(`);
  }
});
