import {
  type AttachmentStore,
  type AttachmentMetadata,
  type SaveAttachmentInput,
} from "@/attachments/types";
import {
  blobToBase64,
  generateAttachmentId,
  normalizeMimeType,
  parseDataUrl,
} from "@/attachments/utils";

// VIBING: records hold the bytes, not a Blob. In the desktop app the Bots frame is a
// third-party iframe, and WebKit keeps its IndexedDB in memory, where a stored Blob's data is
// lost once its JavaScript object is garbage collected: the image then failed to upload
// ("Could not upload every image attachment"). Records from earlier versions still hold `blob`.
interface StoredAttachmentRecord {
  id: string;
  bytes?: ArrayBuffer;
  mimeType?: string;
  blob?: Blob;
  createdAt: number;
  fileName: string | null;
}

function recordSize(record: StoredAttachmentRecord): number {
  return record.bytes?.byteLength ?? record.blob?.size ?? 0;
}

function recordMimeType(record: StoredAttachmentRecord): string | undefined {
  return record.mimeType ?? record.blob?.type;
}

const DB_NAME = "paseo-attachment-bytes";
const STORE_NAME = "attachments";
const DB_VERSION = 1;

function ensureIndexedDb(): IDBFactory {
  const idb = globalThis.indexedDB;
  if (!idb) {
    throw new Error("IndexedDB is unavailable in this runtime.");
  }
  return idb;
}

function openAttachmentDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = ensureIndexedDb().open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };

    request.addEventListener("success", () => {
      resolve(request.result);
    });

    request.addEventListener("error", () => {
      reject(request.error ?? new Error("Failed to open attachment IndexedDB."));
    });
  });
}

function runTx<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    const request = run(store);

    request.addEventListener("success", () => {
      resolve(request.result);
    });

    request.addEventListener("error", () => {
      reject(request.error ?? new Error("IndexedDB transaction request failed."));
    });

    transaction.addEventListener("error", () => {
      reject(transaction.error ?? new Error("IndexedDB transaction failed."));
    });
  });
}

async function sourceToBlob(input: SaveAttachmentInput): Promise<{ blob: Blob; mimeType: string }> {
  const source = input.source;
  if (source.kind === "bytes") {
    const mimeType = normalizeMimeType(input.mimeType);
    const buffer = new ArrayBuffer(source.bytes.byteLength);
    new Uint8Array(buffer).set(source.bytes);
    return {
      blob: new Blob([buffer], { type: mimeType }),
      mimeType,
    };
  }

  if (source.kind === "blob") {
    const mimeType = normalizeMimeType(input.mimeType ?? source.blob.type);
    const blob =
      source.blob.type === mimeType
        ? source.blob
        : source.blob.slice(0, source.blob.size, mimeType);
    return { blob, mimeType };
  }

  if (source.kind === "data_url") {
    const parsed = parseDataUrl(source.dataUrl);
    const response = await fetch(source.dataUrl);
    const blob = await response.blob();
    const mimeType = normalizeMimeType(input.mimeType ?? parsed.mimeType ?? blob.type);
    return {
      blob: blob.type === mimeType ? blob : blob.slice(0, blob.size, mimeType),
      mimeType,
    };
  }

  const response = await fetch(source.uri);
  const blob = await response.blob();
  const mimeType = normalizeMimeType(input.mimeType ?? blob.type);
  return {
    blob: blob.type === mimeType ? blob : blob.slice(0, blob.size, mimeType),
    mimeType,
  };
}

async function loadRecord(db: IDBDatabase, id: string): Promise<StoredAttachmentRecord> {
  const record = await runTx<StoredAttachmentRecord | undefined>(db, "readonly", (store) =>
    store.get(id),
  );
  if (!record?.bytes && !record?.blob) {
    throw new Error(`Attachment ${id} was not found in IndexedDB.`);
  }
  return record;
}

async function loadBlob(db: IDBDatabase, id: string): Promise<Blob> {
  const record = await loadRecord(db, id);
  return record.bytes
    ? new Blob([record.bytes], { type: record.mimeType ?? "" })
    : (record.blob as Blob);
}

export function createIndexedDbAttachmentStore(): AttachmentStore {
  return {
    storageType: "web-indexeddb",

    async save(input): Promise<AttachmentMetadata> {
      const id = input.id ?? generateAttachmentId();
      const createdAt = Date.now();
      const { blob, mimeType } = await sourceToBlob(input);
      // Reading now also copies a pasted File that points at a temporary file on disk.
      const bytes = await blob.arrayBuffer();
      const fileName = input.fileName ?? null;
      const db = await openAttachmentDb();

      try {
        await runTx(db, "readwrite", (store) =>
          store.put({ id, bytes, mimeType, createdAt, fileName } satisfies StoredAttachmentRecord),
        );
      } finally {
        db.close();
      }

      return {
        id,
        mimeType,
        storageType: "web-indexeddb",
        storageKey: id,
        fileName,
        byteSize: bytes.byteLength,
        createdAt,
      };
    },

    async find(input): Promise<AttachmentMetadata | null> {
      const db = await openAttachmentDb();
      try {
        const key = input.storageKey || input.id;
        const record = await runTx<StoredAttachmentRecord | undefined>(db, "readonly", (store) =>
          store.get(key),
        );
        if (!record?.bytes && !record?.blob) {
          return null;
        }
        return {
          id: input.id,
          mimeType: normalizeMimeType(input.mimeType ?? recordMimeType(record)),
          storageType: "web-indexeddb",
          storageKey: key,
          fileName: record.fileName ?? input.fileName ?? null,
          byteSize: recordSize(record),
          createdAt: record.createdAt,
        };
      } finally {
        db.close();
      }
    },

    async encodeBase64({ attachment }): Promise<string> {
      const db = await openAttachmentDb();
      try {
        const blob = await loadBlob(db, attachment.storageKey);
        return await blobToBase64(blob);
      } finally {
        db.close();
      }
    },

    async readBytes({ attachment }): Promise<Uint8Array> {
      const db = await openAttachmentDb();
      try {
        const record = await loadRecord(db, attachment.storageKey);
        return new Uint8Array(record.bytes ?? (await (record.blob as Blob).arrayBuffer()));
      } finally {
        db.close();
      }
    },

    async has({ attachment }): Promise<boolean> {
      const db = await openAttachmentDb();
      try {
        const key = await runTx(db, "readonly", (store) => store.getKey(attachment.storageKey));
        return key !== undefined;
      } finally {
        db.close();
      }
    },

    async resolvePreviewUrl({ attachment }): Promise<string> {
      const db = await openAttachmentDb();
      try {
        const blob = await loadBlob(db, attachment.storageKey);
        return URL.createObjectURL(blob);
      } finally {
        db.close();
      }
    },

    async releasePreviewUrl({ url }): Promise<void> {
      URL.revokeObjectURL(url);
    },

    async delete({ attachment }): Promise<void> {
      const db = await openAttachmentDb();
      try {
        await runTx(db, "readwrite", (store) => store.delete(attachment.storageKey));
      } finally {
        db.close();
      }
    },

    async garbageCollect({ referencedIds }): Promise<void> {
      const db = await openAttachmentDb();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, "readwrite");
          const store = tx.objectStore(STORE_NAME);
          const cursorRequest = store.openCursor();

          cursorRequest.addEventListener("error", () => {
            reject(
              cursorRequest.error ?? new Error("Failed to iterate IndexedDB attachment store."),
            );
          });

          cursorRequest.addEventListener("success", () => {
            const cursor = cursorRequest.result;
            if (!cursor) {
              resolve();
              return;
            }

            const key = String(cursor.key);
            if (!referencedIds.has(key)) {
              cursor.delete();
            }
            cursor.continue();
          });

          tx.addEventListener("error", () => {
            reject(tx.error ?? new Error("Failed to garbage collect IndexedDB attachments."));
          });
        });
      } finally {
        db.close();
      }
    },
  };
}
