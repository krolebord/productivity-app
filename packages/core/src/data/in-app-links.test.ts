import { createWasmMemoryDriver, SQLiteDbWrapper } from "@sqlite-sync/core";
import { beforeEach, describe, expect, it } from "vitest";
import type { UserDbDatabase } from "../user-db/db-context";
import type { UserDb } from "../user-db/migrations";
import { findInAppLinkTarget, waitForInAppLinkTarget } from "./in-app-links";

describe("in-app link targets", () => {
  let db: SQLiteDbWrapper<UserDb>;
  let userDb: UserDbDatabase;
  beforeEach(async () => {
    db = new SQLiteDbWrapper<UserDb>({ driver: await createWasmMemoryDriver() });
    db.execute("create table item (id text primary key, type text not null, dueAt integer)");
    db.execute("create table transaction_entry (id text primary key)");
    userDb = db as unknown as UserDbDatabase;
  });

  it("opens an item by what it is now, so a link survives note/task conversion", () => {
    db.execute("insert into item values ('a', 'note', null), ('b', 'task', null), ('c', 'note', 1)");
    const kindOf = (id: string) => findInAppLinkTarget(userDb, { table: "item", id })?.kind;
    expect(["a", "b", "c"].map(kindOf)).toEqual(["note", "task", "task"]);
    db.execute("update item set type = 'task' where id = 'a'");
    expect(kindOf("a")).toBe("task");
  });

  it("finds rows of other tables and reports missing ones", () => {
    db.execute("insert into transaction_entry values ('t')");
    expect(findInAppLinkTarget(userDb, { table: "transaction_entry", id: "t" })).toEqual({
      kind: "transaction",
      id: "t",
    });
    expect(findInAppLinkTarget(userDb, { table: "transaction_entry", id: "nope" })).toBeNull();
  });

  it("waits for a row that is still syncing, then gives up", async () => {
    const link = { table: "item", id: "late" } as const;
    const pending = waitForInAppLinkTarget(userDb, link, { timeoutMs: 2000 });
    db.execute("insert into item values ('late', 'note', null)");
    expect(await pending).toEqual({ kind: "note", id: "late" });
    expect(await waitForInAppLinkTarget(userDb, { table: "item", id: "never" }, { timeoutMs: 0 })).toBeNull();
  });
});
