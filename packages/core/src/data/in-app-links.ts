import type { InAppLink } from "../in-app-links";
import type { UserDbDatabase } from "../user-db/db-context";

export type InAppLinkTarget = { kind: "note" | "task" | "account" | "transaction" | "habit"; id: string };

const POLL_INTERVAL_MS = 200;

/** The editor a link opens, or null when its row isn't in the local database. */
export function findInAppLinkTarget(db: UserDbDatabase, { table, id }: InAppLink): InAppLinkTarget | null {
  if (table === "item") {
    const [item] = db.executeKysely((q) => q.selectFrom("item").select(["type", "dueAt"]).where("id", "=", id)).rows;
    if (!item) return null;
    return { kind: item.type === "task" || item.dueAt != null ? "task" : "note", id };
  }
  const [row] = db.executeKysely((q) => q.selectFrom(table).select("id").where("id", "=", id)).rows;
  if (!row) return null;
  return { kind: table === "transaction_entry" ? "transaction" : table, id };
}

/**
 * Like findInAppLinkTarget, but gives a missing row up to `timeoutMs` to sync in: the assistant
 * can link to a row before it reaches this device.
 */
export async function waitForInAppLinkTarget(
  db: UserDbDatabase,
  link: InAppLink,
  { timeoutMs = 1500, signal }: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<InAppLinkTarget | null> {
  const deadline = Date.now() + timeoutMs;
  while (!signal?.aborted) {
    const target = findInAppLinkTarget(db, link);
    if (target || Date.now() >= deadline) return target;
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  return null;
}
