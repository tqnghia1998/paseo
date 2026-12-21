import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import pino from "pino";
import { expect, test, vi } from "vitest";
import { registerProviderRefreshRoute } from "./provider-refresh.js";

test("coalesces new requests into one trailing refresh while a probe is running", async () => {
  const app = express();
  let finishFirst!: () => void;
  const firstRefresh = new Promise<void>((resolve) => {
    finishFirst = resolve;
  });
  const refresh = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  refresh.mockReturnValueOnce(firstRefresh);
  registerProviderRefreshRoute({
    app,
    token: "fixture-refresh",
    logger: pino({ enabled: false }),
    refresh,
  });

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/providers/refresh`;
  const request = () =>
    fetch(endpoint, {
      method: "POST",
      headers: { "x-paseo-worktree-cleanup-token": "fixture-refresh" },
    });
  try {
    for (const _ of [1, 2, 3]) {
      const response = await request();
      expect(await response.json()).toEqual({ acknowledged: true });
    }
    expect(refresh).toHaveBeenCalledTimes(1);
    finishFirst();
    await expect.poll(() => refresh.mock.calls.length, { timeout: 10_000 }).toBe(2);
  } finally {
    finishFirst();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      }),
    );
  }
});
