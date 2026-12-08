import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import pino from "pino";
import { expect, test, vi } from "vitest";
import { registerReleaseIdleRuntimesRoute } from "./release-idle-runtimes.js";

async function serve(release: () => Promise<{ collected: unknown[]; failures: unknown[] }>) {
  const app = express();
  registerReleaseIdleRuntimesRoute({
    app,
    token: "fixture-release",
    logger: pino({ enabled: false }),
    release,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/runtimes/release`;
  return {
    request: (token = "fixture-release") =>
      fetch(endpoint, { method: "POST", headers: { "x-paseo-worktree-cleanup-token": token } }),
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        }),
      ),
  };
}

test("reports how many idle runtimes the release closed", async () => {
  const release = vi.fn().mockResolvedValue({ collected: [{}, {}], failures: [{}] });
  const server = await serve(release);
  try {
    const response = await server.request();
    expect(await response.json()).toEqual({ closed: 2, failed: 1 });
    expect(release).toHaveBeenCalledTimes(1);
  } finally {
    await server.close();
  }
});

test("refuses a request without the host token and never releases", async () => {
  const release = vi.fn().mockResolvedValue({ collected: [], failures: [] });
  const server = await serve(release);
  try {
    expect((await server.request("wrong")).status).toBe(403);
    expect(release).not.toHaveBeenCalled();
  } finally {
    await server.close();
  }
});

test("answers 502 when the release throws", async () => {
  const server = await serve(() => Promise.reject(new Error("boom")));
  try {
    expect((await server.request()).status).toBe(502);
  } finally {
    await server.close();
  }
});
