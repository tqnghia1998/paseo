import type express from "express";
import type { Logger } from "pino";

export function registerProviderRefreshRoute(input: {
  app: express.Express;
  token: string | undefined;
  logger: Pick<Logger, "warn">;
  refresh: () => Promise<void>;
}): void {
  let pending: Promise<void> | undefined;
  let requested = false;

  const drain = async () => {
    while (requested) {
      requested = false;
      try {
        await input.refresh();
      } catch (error) {
        input.logger.warn({ err: error }, "Provider catalog refresh failed");
      }
    }
  };

  input.app.post("/api/providers/refresh", (req, res) => {
    const isLoopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      req.socket.remoteAddress ?? "",
    );
    if (
      !input.token ||
      !isLoopback ||
      req.header("x-paseo-worktree-cleanup-token") !== input.token
    ) {
      res.status(403).end();
      return;
    }

    requested = true;
    pending ??= Promise.resolve()
      .then(drain)
      .finally(() => {
        pending = undefined;
      });
    res.json({ acknowledged: true });
  });
}
