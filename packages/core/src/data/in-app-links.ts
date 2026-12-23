import { type Kysely, type SqlBool, sql } from "kysely";
import { useMemo } from "react";
import type { InAppLink } from "../in-app-links";
import { type UserDbDatabase, useDbQuery } from "../user-db/db-context";
import type { UserDb } from "../user-db/migrations";

export type InAppLinkKind = "note" | "task" | "account" | "transaction" | "habit";
export type InAppLinkTarget = { kind: InAppLinkKind; id: string };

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

const NO_ROWS = sql<SqlBool>`0`;

/** Of the given items, those that open as tasks (dated notes included). */
export const taskItemIdsQuery = (q: Kysely<UserDb>, itemIds: readonly string[]) =>
  q
    .selectFrom("item")
    .select("id")
    .where((eb) => eb.or([eb("type", "=", "task"), eb("dueAt", "is not", null)]))
    .$if(itemIds.length > 0, (qb) => qb.where("id", "in", itemIds))
    .$if(itemIds.length === 0, (qb) => qb.where(NO_ROWS));

/** What each link opens, for its icon. An item that isn't in the local database counts as a note. */
export function useInAppLinkKind(links: readonly InAppLink[]): (link: InAppLink) => InAppLinkKind {
  const itemIds = links.filter((link) => link.table === "item").map((link) => link.id);
  const { data } = useDbQuery((q) => taskItemIdsQuery(q, itemIds));
  return useMemo(() => {
    const taskIds = new Set(data.map((row) => row.id));
    return ({ table, id }) => {
      if (table === "item") return taskIds.has(id) ? "task" : "note";
      return table === "transaction_entry" ? "transaction" : table;
    };
  }, [data]);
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
