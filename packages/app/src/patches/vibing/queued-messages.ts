import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ComposerAttachment } from "@/attachments/types";
import { userAttachmentsOnly } from "@/attachments/workspace-attachment-utils";
import { UserComposerAttachmentSchema } from "@/stores/draft-store/state";
import { z } from "zod";

const QUEUED_MESSAGE_STORAGE_PREFIX = "paseo-queued-messages:";

const QueueSchema = z.record(
  z.string(),
  z.array(
    z.strictObject({
      id: z.string(),
      text: z.string(),
      attachments: z.array(UserComposerAttachmentSchema),
    }),
  ),
);

export interface QueuedMessage {
  id: string;
  text: string;
  attachments: ComposerAttachment[];
}
export interface QueuedMessageStorage {
  getAllKeys(): Promise<readonly string[]>;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

function storageKey(serverId: string): string {
  return `${QUEUED_MESSAGE_STORAGE_PREFIX}${encodeURIComponent(serverId)}`;
}

export function createQueuedMessagePersistence(storage: QueuedMessageStorage) {
  let write = Promise.resolve();

  return {
    async collectAttachmentIds(): Promise<ReadonlySet<string>> {
      await write;
      const ids = new Set<string>();
      const keys = await storage.getAllKeys();
      for (const key of keys) {
        if (!key.startsWith(QUEUED_MESSAGE_STORAGE_PREFIX)) continue;
        const raw = await storage.getItem(key);
        if (!raw) continue;
        const queue = QueueSchema.parse(JSON.parse(raw));
        for (const message of Object.values(queue).flat()) {
          for (const attachment of message.attachments) {
            if (attachment.kind === "image") ids.add(attachment.metadata.id);
          }
        }
      }
      return ids;
    },
    async load(serverId: string): Promise<Map<string, QueuedMessage[]>> {
      const key = storageKey(serverId);
      try {
        const raw = await storage.getItem(key);
        if (!raw) return new Map();
        const result = QueueSchema.safeParse(JSON.parse(raw));
        if (!result.success) throw new Error("Invalid queued-message checkpoint");
        return new Map(Object.entries(result.data) as [string, QueuedMessage[]][]);
      } catch {
        await storage.removeItem(key).catch(() => undefined);
        return new Map();
      }
    },
    async save(serverId: string, queue: Map<string, QueuedMessage[]>): Promise<void> {
      const key = storageKey(serverId);
      write = write.then(async () => {
        try {
          if (queue.size === 0 || [...queue.values()].every((messages) => messages.length === 0)) {
            await storage.removeItem(key);
            return undefined;
          }
          await storage.setItem(
            key,
            JSON.stringify(
              Object.fromEntries(
                [...queue].map(([agentId, messages]) => [
                  agentId,
                  messages.map(({ id, text, attachments }) => ({
                    id,
                    text,
                    attachments: userAttachmentsOnly(attachments),
                  })),
                ]),
              ),
            ),
          );
        } catch {
          // The in-memory queue remains authoritative when durable storage is unavailable.
        }
        return undefined;
      });
      await write;
    },
  };
}

export const queuedMessagePersistence = createQueuedMessagePersistence(AsyncStorage);

const migrations = new Map<string, Promise<void>>();

/** Keep the checkpoint until the daemon durably acknowledges each original message ID. */
export function migrateLegacyQueuedMessages(
  serverId: string,
  admit: (agentId: string, message: QueuedMessage) => Promise<unknown>,
  onError: (error: unknown) => void,
): Promise<void> {
  const current = migrations.get(serverId);
  if (current) return current;
  const migration = (async () => {
    const queue = await queuedMessagePersistence.load(serverId);
    for (const [agentId, messages] of queue) {
      let index = 0;
      for (const message of messages) {
        try {
          await admit(agentId, message);
        } catch (error) {
          onError(error);
          break;
        }
        index += 1;
        queue.set(agentId, messages.slice(index));
        await queuedMessagePersistence.save(serverId, queue);
      }
    }
  })().finally(() => {
    migrations.delete(serverId);
  });
  migrations.set(serverId, migration);
  return migration;
}
