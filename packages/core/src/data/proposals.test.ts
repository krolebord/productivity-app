import { createWasmMemoryDriver, SQLiteDbWrapper } from "@sqlite-sync/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revertedRowEdit } from "../agent/proposal-edits";
import type { TransactionProposal } from "../agent/transaction-proposal";
import type { UserDbDatabase } from "../user-db/db-context";
import type { UserDb } from "../user-db/migrations";
import { editProposalRow, getProposalEntry, readPendingProposalSnapshot, setProposalStatus } from "./proposals";

const row = {
  type: "expense",
  amount: 4,
  accountId: "uah",
  counterpartyAccountId: "",
  counterpartyAmount: null,
  title: "Coffee",
  category: "Cafe",
  importance: null,
  notes: "",
  effectiveAt: 1000,
  flag: null,
  duplicateOf: null,
  included: true,
  newCategory: false,
} as const;

const proposal: TransactionProposal = {
  proposalId: "p1",
  title: "Nov",
  accountId: "uah",
  rows: [
    { ...row, id: "r1" },
    { ...row, id: "r2", title: "Tea" },
  ],
};

// A plain table standing in for the synced `transaction_proposal` view, with the row the server creates.
async function createTestDb() {
  const db = new SQLiteDbWrapper<UserDb>({ driver: await createWasmMemoryDriver() });
  db.execute(`create table transaction_proposal (
    id text primary key, tombstone integer not null default 0, conversationId text not null,
    status text not null default 'open', rowEdits text not null default '{}', updatedAt integer not null,
    seenUpdatedAt integer not null
  )`);
  db.execute(`insert into transaction_proposal (id, conversationId, updatedAt, seenUpdatedAt) values
    ('p1', 'c1', 5000, 5000), ('p2', 'c1', 5000, 5000)`);
  return db as unknown as UserDbDatabase;
}

describe("proposal cards", () => {
  let db: UserDbDatabase;
  beforeEach(async () => {
    vi.useFakeTimers({ now: 6000 });
    db = await createTestDb();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("treats a proposal without a row as closed", () => {
    const unknown = { ...proposal, proposalId: "old" };
    expect(getProposalEntry(db, "old").status).toBe("closed");
    expect(readPendingProposalSnapshot(db, unknown)).toBeNull();
    expect(readPendingProposalSnapshot(db, unknown, "approved")).toBeNull();
    editProposalRow(db, "old", "r1", (edit) => ({ ...edit, included: false }));
    expect(getProposalEntry(db, "old").status).toBe("closed");
  });

  it("keeps each row's edits, for one proposal only", () => {
    editProposalRow(db, "p1", "r1", (edit) => ({ ...edit, included: false }));
    editProposalRow(db, "p1", "r2", (edit) => ({ ...edit, changes: { amount: 7 } }));
    editProposalRow(db, "p1", "r1", (edit) => ({ ...edit, answer: "Kept" }));
    expect(getProposalEntry(db, "p1").rows).toEqual({
      r1: { id: "r1", included: false, answer: "Kept" },
      r2: { id: "r2", changes: { amount: 7 } },
    });
    editProposalRow(db, "p1", "r2", revertedRowEdit);
    expect(getProposalEntry(db, "p1").rows.r2).toEqual({ id: "r2" });
    expect(getProposalEntry(db, "p2").rows).toEqual({});
  });

  it("sends a card only when the agent hasn't seen its version", () => {
    expect(readPendingProposalSnapshot(db, null)).toBeNull();
    expect(readPendingProposalSnapshot(db, proposal)).toBeNull();
    expect(readPendingProposalSnapshot(db, proposal, "approved")).toMatchObject({
      status: "approved",
      updatedAt: 5000,
    });

    editProposalRow(db, "p1", "r1", (edit) => ({ ...edit, included: false }));
    const snapshot = readPendingProposalSnapshot(db, proposal);
    expect(snapshot).toMatchObject({ status: "open", updatedAt: 6000 });
    expect(snapshot?.rows.map((sent) => sent.included)).toEqual([false, true]);

    db.execute("update transaction_proposal set seenUpdatedAt = 6000 where id = 'p1'");
    expect(readPendingProposalSnapshot(db, proposal)).toBeNull();
  });

  it("sends edits from a device whose clock is behind the version the agent saw", () => {
    db.execute("update transaction_proposal set updatedAt = 9000, seenUpdatedAt = 9000 where id = 'p1'");
    editProposalRow(db, "p1", "r1", (edit) => ({ ...edit, included: false }));
    expect(readPendingProposalSnapshot(db, proposal)?.updatedAt).toBe(6000);
  });

  it("tells the agent about a discard with the next message", () => {
    setProposalStatus(db, "p1", "dismissed");
    expect(readPendingProposalSnapshot(db, proposal)?.status).toBe("dismissed");
    expect(getProposalEntry(db, "p2").status).toBe("open");
  });
});
