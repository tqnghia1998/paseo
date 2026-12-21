import type express from "express";
import type { Logger } from "pino";

interface ReleaseResult {
  collected: ReadonlyArray<unknown>;
  failures: ReadonlyArray<unknown>;
}

/**
 * Space App Vibing's Release memory button: close every idle agent runtime now instead of after
 * the idle period. The idle cleanup's own checks decide what is idle (no turn, run, permission,
 * replacement, background work or pending caller, and no provider veto); closed chats keep their
 * history and resume on the next message. Loopback, host-token-gated like /api/worktrees/activity.
 */
export function registerReleaseIdleRuntimesRoute(input: {
  app: express.Express;
  token: string | undefined;
  logger: Pick<Logger, "warn">;
  release: () => Promise<ReleaseResult>;
}): void {
  input.app.post("/api/runtimes/release", (req, res) => {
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
    void (async () => {
      try {
        const result = await input.release();
        res.json({ closed: result.collected.length, failed: result.failures.length });
      } catch (error) {
        input.logger.warn({ err: error }, "Idle runtime release failed");
        res.status(502).json({ error: "Release failed" });
      }
    })();
  });
}
