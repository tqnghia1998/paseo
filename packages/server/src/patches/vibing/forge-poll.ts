/**
 * Vibing keeps many feature workspaces open at once, and each one polls its
 * merge request through `glab` (about five CLI calls per poll: list, view,
 * approvals, pipeline, jobs). Upstream polls every 20 s while a pipeline is
 * pending, which with a few dozen workspaces meant close to 90 `glab` runs a
 * minute. Vibing polls GitLab and other generic forges every 2 minutes whatever
 * the pipeline state; pushes, fetches and manual refreshes still update at once.
 */
export const VIBING_FORGE_PR_STATUS_POLL_INTERVAL_MS = 120_000;
