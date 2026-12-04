import { generateId } from "@sqlite-sync/core";
import type { Kysely } from "kysely";
import { useCallback, useMemo, useState } from "react";
import { reorderByOrder } from "../reorder";
import { createTransactionInTransaction } from "../transactions";
import { type UserDbDatabase, useDb, useDbQuery } from "../user-db/db-context";
import type { AccountItem, UserDb } from "../user-db/migrations";

export type AccountFields = Pick<AccountItem, "currency" | "description" | "labelColor" | "labelText"> & {
  balance: number;
};

export const accountsQuery = (q: Kysely<UserDb>) => q.selectFrom("account").selectAll().orderBy("order", "asc");

export function useAccounts() {
  const { data } = useDbQuery(accountsQuery);
  return data;
}

/**
 * Accounts stamped with the time the query delivered them, so a caller painting an optimistic
 * reorder can tell whether the query has caught up with it.
 */
export function useTimestampedAccounts() {
  const { data } = useDbQuery(accountsQuery, {
    mapData: (accounts) => ({ accounts, timestamp: Date.now() }),
  });
  return data;
}

/**
 * The accounts a picker offers: active ones plus any in `keepIds` (the accounts a record already
 * uses), so editing an old entry still shows its archived account.
 */
export function accountChoices<T extends Pick<AccountItem, "id" | "archivedAt">>(
  accounts: readonly T[],
  keepIds: readonly (string | null | undefined)[] = [],
) {
  return accounts.filter((account) => account.archivedAt == null || keepIds.includes(account.id));
}

export function useAccountChoices(keepIds: readonly (string | null | undefined)[] = []) {
  const accounts = useAccounts();
  const keepKey = keepIds.join("\u0000");
  // biome-ignore lint/correctness/useExhaustiveDependencies: keepKey stands in for keepIds
  return useMemo(() => accountChoices(accounts, keepIds), [accounts, keepKey]);
}

export function useAccount(accountId: string | null | undefined) {
  const { data } = useDbQuery((q) =>
    q
      .selectFrom("account")
      .selectAll()
      .where("id", "=", accountId ?? ""),
  );
  return data[0];
}

export function useAccountHasTransactions(accountId: string | null | undefined) {
  const { data } = useDbQuery((q) =>
    q
      .selectFrom("transaction_entry")
      .select(["id"])
      .where((eb) => eb.or([eb("accountId", "=", accountId ?? ""), eb("counterpartyAccountId", "=", accountId ?? "")]))
      .limit(1),
  );
  return data.length > 0;
}

export function useLinkedMonobankAccountCount(accountId: string | null | undefined) {
  const { data } = useDbQuery((q) =>
    q
      .selectFrom("monobank_account")
      .select(["id"])
      .where("linkedAccountId", "=", accountId ?? ""),
  );
  return accountId ? data.length : 0;
}

/** Balances under half a cent read as zero, so float residue doesn't block a clean archive. */
export function hasOpenBalance(account: Pick<AccountItem, "balance">) {
  return Math.abs(Number(account.balance)) >= 0.005;
}

export function useAccountLabels() {
  const { data } = useDbQuery((db) => db.selectFrom("account").select(["id", "labelText"]));
  return data;
}

export function createAccount(db: UserDbDatabase, fields: AccountFields) {
  const id = generateId();
  const createdAt = Date.now();

  db.executeTransaction((trx) => {
    const [maxOrderRow] = trx.executeKysely((q) =>
      q.selectFrom("account").select((eb) => eb.fn.max("order").as("maxOrder")),
    ).rows;

    const maxOrder = Number(maxOrderRow?.maxOrder ?? 0);

    trx.executeKysely((q) =>
      q.insertInto("account").values({
        id,
        currency: fields.currency,
        initialBalance: fields.balance,
        balance: fields.balance,
        description: fields.description,
        labelColor: fields.labelColor,
        labelText: fields.labelText,
        order: maxOrder + 1,
        excludeFromDashboard: false,
        archivedAt: null,
        createdAt,
        tombstone: false,
      }),
    );
  });

  return id;
}

/**
 * Saves the account details; a changed balance is recorded as an adjustment transaction.
 * `excludeFromDashboard` is left alone when omitted (the web toggles it from the row menu).
 */
export function updateAccount(
  db: UserDbDatabase,
  account: Pick<AccountItem, "id" | "balance">,
  fields: AccountFields & { excludeFromDashboard?: boolean },
) {
  db.executeTransaction((trx) => {
    trx.executeKysely((q) =>
      q
        .updateTable("account")
        .set({
          labelText: fields.labelText,
          labelColor: fields.labelColor,
          currency: fields.currency,
          description: fields.description,
          ...(fields.excludeFromDashboard === undefined ? {} : { excludeFromDashboard: fields.excludeFromDashboard }),
        })
        .where("id", "=", account.id),
    );

    const delta = fields.balance - Number(account.balance);
    if (delta !== 0) {
      createTransactionInTransaction(trx, {
        type: "adjustment",
        accountId: account.id,
        amount: delta,
        effectiveAt: Date.now(),
        title: "Balance adjustment",
      });
    }
  });
}

export function deleteAccount(db: UserDbDatabase, accountId: string) {
  db.executeKysely((q) => q.deleteFrom("account").where("id", "=", accountId));
}

/**
 * Closes an account: it leaves the lists and pickers but keeps its history, and keeps counting in
 * every total. Monobank accounts linked to it are unlinked so imports stop landing in it.
 * `zeroBalance` first records an adjustment that brings the balance to 0.
 */
export function archiveAccount(db: UserDbDatabase, accountId: string, options: { zeroBalance?: boolean } = {}) {
  db.executeTransaction((trx) => {
    const [account] = trx.executeKysely((q) =>
      q.selectFrom("account").select(["balance", "archivedAt"]).where("id", "=", accountId),
    ).rows;
    if (!account || account.archivedAt != null) return;

    const now = Date.now();
    const balance = Number(account.balance);
    if (options.zeroBalance && balance !== 0) {
      createTransactionInTransaction(trx, {
        type: "adjustment",
        accountId,
        amount: -balance,
        effectiveAt: now,
        title: "Balance adjustment",
      });
    }

    trx.executeKysely((q) =>
      q
        .updateTable("monobank_account")
        .set({ linkedAccountId: "", lastError: "", updatedAt: now })
        .where("linkedAccountId", "=", accountId),
    );
    trx.executeKysely((q) => q.updateTable("account").set({ archivedAt: now }).where("id", "=", accountId));
  });
}

export function restoreAccount(db: UserDbDatabase, accountId: string) {
  db.executeKysely((q) => q.updateTable("account").set({ archivedAt: null }).where("id", "=", accountId));
}

export function setAccountExcludedFromDashboard(db: UserDbDatabase, accountId: string, excluded: boolean) {
  db.executeKysely((q) => q.updateTable("account").set({ excludeFromDashboard: excluded }).where("id", "=", accountId));
}

/**
 * Moves the account at `from` to index `to`; see reorderByOrder. Persist the changes with
 * `saveAccountOrder`.
 */
export const reorderAccounts = reorderByOrder;

export function saveAccountOrder(db: UserDbDatabase, changes: readonly { id: string; order: number }[]) {
  if (changes.length === 1) {
    const [{ id, order }] = changes;
    db.executeKysely((q) => q.updateTable("account").set({ order }).where("id", "=", id));
    return;
  }

  db.executeTransaction((trx) => {
    for (const { id, order } of changes) {
      trx.executeKysely((q) => q.updateTable("account").set({ order }).where("id", "=", id));
    }
  });
}

/**
 * Active accounts plus `moveAccount(from, to)`, which inserts the account at `from` at index `to`,
 * and the archived accounts, which don't reorder.
 * Reordering paints from local state until the query catches up, otherwise the row snaps
 * back to its old slot for a frame. Web wires it to dnd-kit, mobile to a drag gesture.
 */
export function useReorderableAccounts() {
  const db = useDb();
  const list = useTimestampedAccounts();

  const [optimisticList, setOptimisticList] = useState(list);
  const allAccounts = list.timestamp > optimisticList.timestamp ? list.accounts : optimisticList.accounts;
  const accounts = useMemo(() => allAccounts.filter((account) => account.archivedAt == null), [allAccounts]);
  const archivedAccounts = useMemo(() => allAccounts.filter((account) => account.archivedAt != null), [allAccounts]);

  const moveAccount = useCallback(
    (from: number, to: number) => {
      if (from === to || from < 0 || to < 0 || from >= accounts.length || to >= accounts.length) return;
      const { ordered, changes } = reorderAccounts(accounts, from, to);
      setOptimisticList({ accounts: [...ordered, ...archivedAccounts], timestamp: Date.now() });
      saveAccountOrder(db.db, changes);
    },
    [accounts, archivedAccounts, db],
  );

  return { accounts, archivedAccounts, moveAccount };
}
