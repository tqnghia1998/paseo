import { useEffect, useRef, useState } from "react";
import { retainAttachmentForGarbageCollection } from "@/attachments/gc-retention";
import type { AttachmentMetadata } from "@/attachments/types";
import { releaseAttachmentPreviewUrl, resolveAttachmentPreviewUrl } from "@/attachments/service";

export type AttachmentPreviewUrl =
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "failed" };

const LOADING: AttachmentPreviewUrl = { status: "loading" };
const FAILED: AttachmentPreviewUrl = { status: "failed" };

const activePreviews = new Map<string, { url: Promise<string>; consumers: number }>();

function attachmentKey(attachment: AttachmentMetadata | null | undefined): string | null {
  if (!attachment) return null;
  return [attachment.id, attachment.storageType, attachment.storageKey, attachment.mimeType].join(
    "\u0000",
  );
}

function acquirePreview(key: string, attachment: AttachmentMetadata) {
  let preview = activePreviews.get(key);
  if (!preview) {
    const pending = { url: resolveAttachmentPreviewUrl(attachment), consumers: 0 };
    activePreviews.set(key, pending);
    void pending.url.catch(() => {
      // A new viewer can retry while another viewer still displays the error.
      if (activePreviews.get(key) === pending) activePreviews.delete(key);
    });
    preview = pending;
  }

  // The thumbnail and lightbox share the loaded bytes even if a sibling web frame
  // collects the IndexedDB copy. Keep the URL alive until both viewers release it.
  const shared = preview;
  shared.consumers += 1;
  const releaseRetention = retainAttachmentForGarbageCollection(attachment.id);
  return {
    url: shared.url,
    release() {
      releaseRetention();
      shared.consumers -= 1;
      if (shared.consumers > 0) return;
      if (activePreviews.get(key) === shared) activePreviews.delete(key);
      void shared.url
        .then(
          (url) => releaseAttachmentPreviewUrl({ attachment, url }),
          () => undefined,
        )
        .catch((error) => console.warn("[attachments] Failed to release preview URL", error));
    },
  };
}

/**
 * Resolves a displayable URL for a stored attachment. Stays `loading` until the URL for the
 * current attachment resolves, so a caller never shows a failure, or the previous attachment's
 * URL, while the next one is still resolving. A missing attachment stays `loading`.
 */
export function useAttachmentPreviewUrl(
  attachment: AttachmentMetadata | null | undefined,
): AttachmentPreviewUrl {
  const [resolved, setResolved] = useState<{
    key: string;
    preview: AttachmentPreviewUrl;
  } | null>(null);
  const attachmentRef = useRef(attachment);
  attachmentRef.current = attachment;
  const key = attachmentKey(attachment);

  useEffect(() => {
    const current = attachmentRef.current;
    if (!current || key === null) {
      return;
    }
    let disposed = false;
    const preview = acquirePreview(key, current);

    void (async () => {
      try {
        const url = await preview.url;
        if (!disposed) {
          setResolved({ key, preview: { status: "ready", url } });
        }
      } catch (error) {
        if (!disposed) {
          console.error("[attachments] Failed to resolve preview URL", {
            attachmentId: current.id,
            error,
          });
          setResolved({ key, preview: FAILED });
        }
      }
    })();

    return () => {
      disposed = true;
      preview.release();
      // A result lives only as long as its lookup. Kept, the same attachment coming back would
      // read a released URL, or an old failure, until the next lookup lands.
      setResolved((previous) => (previous?.key === key ? null : previous));
    };
  }, [key]);

  return resolved !== null && resolved.key === key ? resolved.preview : LOADING;
}
