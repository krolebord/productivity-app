import { createWasmMemoryDriver, SQLiteDbWrapper } from "@sqlite-sync/core";
import { beforeEach, describe, expect, it } from "vitest";
import type { UserDbDatabase } from "../user-db/db-context";
import type { UserDb } from "../user-db/migrations";
import { accountChoices, archiveAccount, hasOpenBalance, restoreAccount } from "./accounts";

// Plain tables standing in for the synced views (see notes.test.ts).
async function createTestDb() {
  const db = new SQLiteDbWrapper<UserDb>({ driver: await createWasmMemoryDriver() });
  db.execute(`create table account (
    id text primary key, currency text not null, balance real not null default 0, archivedAt integer)`);
  db.execute(`create table transaction_entry (
    id text primary key, type text, accountId text, accountCurrency text, amount real,
    counterpartyAccountId text, counterpartyCurrency text, counterpartyAmount real, title text,
    category text, importance text, notes text, effectiveAt integer, providerType text,
    providerId text, createdAt integer, updatedAt integer, tombstone integer)`);
  db.execute(`create table monobank_account (
    id text primary key, linkedAccountId text not null, lastError text not null, updatedAt integer)`);
  db.execute(`insert into account values ('card', 'UAH', 120.5, null), ('cash', 'USD', 0, null)`);
  db.execute(`insert into monobank_account values ('m1', 'card', 'stale', 0), ('m2', 'cash', '', 0)`);
  return db as unknown as UserDbDatabase;
}

const account = (db: UserDbDatabase, id: string) =>
  db.executeKysely((q) => q.selectFrom("account").select(["balance", "archivedAt"]).where("id", "=", id)).rows[0];

const links = (db: UserDbDatabase) =>
  db.executeKysely((q) => q.selectFrom("monobank_account").select(["id", "linkedAccountId", "lastError"]).orderBy("id"))
    .rows;

const transactions = (db: UserDbDatabase) =>
  db.executeKysely((q) => q.selectFrom("transaction_entry").select(["type", "accountId", "amount"])).rows;

describe("archiveAccount", () => {
  let db: UserDbDatabase;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it("archives without touching the balance, and unlinks only this account's Monobank links", () => {
    archiveAccount(db, "card");
    expect(account(db, "card").archivedAt).toEqual(expect.any(Number));
    expect(account(db, "card").balance).toBe(120.5);
    expect(transactions(db)).toEqual([]);
    expect(links(db)).toEqual([
      { id: "m1", linkedAccountId: "", lastError: "" },
      { id: "m2", linkedAccountId: "cash", lastError: "" },
    ]);
  });

  it("can zero the balance with an adjustment first", () => {
    archiveAccount(db, "card", { zeroBalance: true });
    expect(account(db, "card").balance).toBe(0);
    expect(transactions(db)).toEqual([{ type: "adjustment", accountId: "card", amount: -120.5 }]);
  });

  it("records no adjustment for an empty account", () => {
    archiveAccount(db, "cash", { zeroBalance: true });
    expect(account(db, "cash").archivedAt).toEqual(expect.any(Number));
    expect(transactions(db)).toEqual([]);
  });

  it("leaves an already archived account alone", () => {
    db.execute(`update account set archivedAt = 5 where id = 'card'`);
    archiveAccount(db, "card", { zeroBalance: true });
    expect(account(db, "card")).toEqual({ balance: 120.5, archivedAt: 5 });
    expect(transactions(db)).toEqual([]);
  });

  it("restores an archived account", () => {
    archiveAccount(db, "card");
    restoreAccount(db, "card");
    expect(account(db, "card").archivedAt).toBeNull();
  });
});

describe("accountChoices", () => {
  const accounts = [
    { id: "a", archivedAt: null },
    { id: "b", archivedAt: 10 },
    { id: "c", archivedAt: 20 },
  ];

  it("offers active accounts only", () => {
    expect(accountChoices(accounts).map((a) => a.id)).toEqual(["a"]);
  });

  it("keeps archived accounts the record already uses", () => {
    expect(accountChoices(accounts, ["c", undefined, null]).map((a) => a.id)).toEqual(["a", "c"]);
  });
});

describe("hasOpenBalance", () => {
  it("ignores float residue under half a cent", () => {
    expect(hasOpenBalance({ balance: 0.1 + 0.2 - 0.3 })).toBe(false);
    expect(hasOpenBalance({ balance: -0.01 })).toBe(true);
  });
});
