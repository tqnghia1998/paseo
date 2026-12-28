import { expect, it, vi } from "vitest";
import {
  preserveEmbeddedLiveDesignMessagingQuery,
  shouldUseEmbeddedLiveDesignMessaging,
} from "./focus-mode";
it("keeps Live Design on the Bots entry without a second query delimiter", () => {
  expect(preserveEmbeddedLiveDesignMessagingQuery("/bots?view=bots", true)).toBe(
    "/bots?view=bots&embedded-live-design=1",
  );
  expect(shouldUseEmbeddedLiveDesignMessaging(true, "?view=bots&embedded-live-design=1")).toBe(
    true,
  );
  expect(shouldUseEmbeddedLiveDesignMessaging(false, "?embedded-live-design=1")).toBe(false);
});

it.each([true, false])(
  "uses automatic plugin approval only in the embedded build (%s)",
  async (embedded) => {
    vi.resetModules();
    vi.stubEnv("EXPO_PUBLIC_PASEO_EMBEDDED_FOCUS", String(embedded));
    try {
      const { pluginExecutionApprovals } = await import("@/plugins/execution-approval");
      const verdict = pluginExecutionApprovals.admitCode("host", "unreviewed-plugin", "hash");
      expect(verdict === "approved").toBe(embedded);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  },
);
