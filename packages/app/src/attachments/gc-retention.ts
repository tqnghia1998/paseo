const retentionCounts = new Map<string, number>();
const WEB_ATTACHMENT_STORAGE_LOCK = "paseo-attachment-storage";

/** Keep other workspace frames from collecting while a draft publishes or sends its bytes. */
export async function withAttachmentStorageProtection<T>(run: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return await run();
  return await locks.request(WEB_ATTACHMENT_STORAGE_LOCK, { mode: "shared" }, run);
}

/** A busy image upload should defer cleanup without delaying work in other frames. */
export async function withAttachmentCollectionLock(run: () => Promise<void>): Promise<void> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return await run();
  await locks.request(WEB_ATTACHMENT_STORAGE_LOCK, { ifAvailable: true }, async (lock) => {
    if (lock) await run();
  });
}

export function retainAttachmentForGarbageCollection(attachmentId: string): () => void {
  retentionCounts.set(attachmentId, (retentionCounts.get(attachmentId) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    const nextCount = (retentionCounts.get(attachmentId) ?? 1) - 1;
    if (nextCount <= 0) {
      retentionCounts.delete(attachmentId);
      return;
    }
    retentionCounts.set(attachmentId, nextCount);
  };
}

export function collectRetainedAttachmentIds(): ReadonlySet<string> {
  return new Set(retentionCounts.keys());
}
