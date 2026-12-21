import { expect, it, vi } from "vitest";
import { withAttachmentCollectionLock } from "@/attachments/gc-retention";
import { uploadImageAttachments, type ImageUploadClient } from "@/attachments/service";
import type { UserComposerAttachment } from "@/attachments/types";
import { createIndexedDbAttachmentStore } from "@/attachments/web/indexeddb-attachment-store";
import { submitAgentInput } from "@/composer/submit";
import { filesToImageAttachments } from "@/utils/image-attachments-from-files";
import { flushDraftPersistStorage, useDraftStore, withDraftAttachmentCheckpoint } from "./index";
import { collectReferencedAttachmentIdsFromState } from "./state";
import { createWebDraftStorage } from "./web-storage";

it("keeps pasted image bytes across workspace cleanup, draft restore, and send retry", async () => {
  expect(navigator.locks).toBeDefined();
  const draftKey = "draft:host:paseo-bots:attachment-checkpoint";
  const storage = createWebDraftStorage(localStorage);
  const peerAttachments = createIndexedDbAttachmentStore();
  const sharedReferences = () =>
    collectReferencedAttachmentIdsFromState(storage.snapshot("paseo-drafts"));
  const collectFromPeer = () =>
    withAttachmentCollectionLock(async () => {
      await peerAttachments.garbageCollect({ referencedIds: sharedReferences() });
    });

  const canvas = new OffscreenCanvas(8, 8);
  canvas.getContext("2d")?.fillRect(0, 0, 8, 8);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const file = new File([blob], "clipboard.png", { type: blob.type });
  const drafts = useDraftStore.getState();
  const save = (attachments: UserComposerAttachment[]) =>
    drafts.saveDraftInput({ draftKey, draft: { text: "Review this", attachments } });
  save([]);
  await flushDraftPersistStorage();

  try {
    const image = await withDraftAttachmentCheckpoint(async () => {
      const [pasted] = await filesToImageAttachments([{ file, mimeType: file.type }]);
      if (!pasted) throw new Error("Clipboard image was not persisted");
      expect(sharedReferences().has(pasted.id)).toBe(false);
      await collectFromPeer();
      await expect(peerAttachments.readBytes({ attachment: pasted })).resolves.toEqual(bytes);
      save([{ kind: "image", metadata: pasted }]);
      return pasted;
    });

    // A different workspace can now collect using the committed draft, without the original
    // composer's in-memory attachment references.
    await collectFromPeer();
    const getSavedImages = () =>
      storage.snapshot("paseo-drafts").drafts[draftKey]?.input.attachments;
    expect(getSavedImages()).toEqual([{ kind: "image", metadata: image }]);

    const uploadFile = vi.fn<ImageUploadClient["uploadFile"]>();
    uploadFile.mockResolvedValueOnce({ file: null, requestId: "failed", error: "Disconnected" });
    uploadFile.mockResolvedValueOnce({
      requestId: "retry",
      error: null,
      file: {
        type: "uploaded_file",
        id: "uploaded-image",
        fileName: file.name,
        mimeType: file.type,
        size: bytes.byteLength,
        path: "/uploads/clipboard.png",
      },
    });

    const submit = () => {
      const restored = getSavedImages();
      if (!restored) throw new Error("Draft checkpoint was not found");
      return submitAgentInput({
        message: "Review this",
        attachments: restored,
        isAgentRunning: false,
        canSubmit: true,
        queueMessage: async () => {
          throw new Error("Expected a direct send");
        },
        submitMessage: async ({ attachments }) => {
          await flushDraftPersistStorage();
          expect(sharedReferences().has(image.id)).toBe(false);
          await collectFromPeer();
          await uploadImageAttachments({
            client: { uploadFile, isRelayed: false },
            images: attachments.flatMap((attachment) =>
              attachment.kind === "image" ? [attachment.metadata] : [],
            ),
          });
        },
        clearDraft: (lifecycle) => drafts.clearDraftInput({ draftKey, lifecycle }),
        setUserInput: () => {},
        setAttachments: save,
        getDraftRevision: () => drafts.getDraftRevision(draftKey),
        setSendError: () => {},
        setIsProcessing: () => {},
        withAttachmentCheckpoint: withDraftAttachmentCheckpoint,
      });
    };

    await expect(submit()).resolves.toBe("failed");
    await collectFromPeer();
    expect(getSavedImages()).toEqual([{ kind: "image", metadata: image }]);
    await expect(submit()).resolves.toBe("submitted");
    expect(uploadFile.mock.calls).toEqual([
      [{ fileName: file.name, mimeType: file.type, bytes }],
      [{ fileName: file.name, mimeType: file.type, bytes }],
    ]);

    await vi.waitFor(async () => {
      await expect(peerAttachments.readBytes({ attachment: image })).rejects.toThrow("not found");
    });
  } finally {
    drafts.clearDraftInput({ draftKey });
    await flushDraftPersistStorage();
  }
});
