import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createDaemonTestContext, type DaemonTestContext } from "../../server/test-utils/index.js";

let ctx: DaemonTestContext;
let cwd: string;

beforeEach(async () => {
  ctx = await createDaemonTestContext();
  cwd = mkdtempSync(path.join(tmpdir(), "fork-history-attachment-"));
});

afterEach(async () => {
  await ctx.cleanup();
  rmSync(cwd, { recursive: true, force: true });
}, 30_000);

test("persists compact chat_history attachment metadata on forked user_message timeline rows", async () => {
  const source = await ctx.client.createAgent({ provider: "claude", cwd });
  await ctx.client.sendMessage(source.id, "Check repository state");
  expect((await ctx.client.waitForFinish(source.id, 15_000)).status).toBe("idle");

  const fork = await ctx.client.buildAgentForkContext(source.id);
  expect(fork.attachment?.contextKind).toBe("chat_history");

  const forked = await ctx.client.createAgent({
    provider: "claude",
    cwd,
    initialPrompt: "Stage and commit",
    clientMessageId: "fork-msg-1",
    attachments: fork.attachment ? [fork.attachment] : [],
  });
  expect((await ctx.client.waitForFinish(forked.id, 15_000)).status).toBe("idle");

  const timeline = await ctx.client.fetchAgentTimeline(forked.id, { direction: "tail", limit: 20 });
  const userRow = timeline.entries.find((entry) => entry.item.type === "user_message");
  expect(userRow?.item).toEqual(
    expect.objectContaining({
      type: "user_message",
      text: "Stage and commit",
      clientMessageId: "fork-msg-1",
      attachments: [
        {
          type: "text",
          mimeType: "text/plain",
          contextKind: "chat_history",
          title: "Chat history",
          text: fork.attachment?.text,
        },
      ],
    }),
  );
}, 60_000);
