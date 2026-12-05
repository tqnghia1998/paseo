import { readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";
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

it("keeps the client plugin approval sheet available when embedded navigation is hidden", () => {
  const layout = ts.createSourceFile(
    "_layout.tsx",
    readFileSync(new URL("../../app/_layout.tsx", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const sheets: ts.JsxSelfClosingElement[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isJsxSelfClosingElement(node) &&
      node.tagName.getText(layout) === "PluginExecutionApprovalSheet"
    ) {
      sheets.push(node);
    }
    ts.forEachChild(node, visit);
  }
  visit(layout);

  expect(sheets).toHaveLength(1);
  for (let node: ts.Node | undefined = sheets[0].parent; node; node = node.parent) {
    if (ts.isJsxExpression(node)) {
      expect(node.getText(layout)).not.toMatch(
        /\b(?:isEmbeddedFocusMode|selectEmbeddedFocusMode)\b/,
      );
    }
  }
});
