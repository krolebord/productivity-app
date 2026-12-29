import { useMemo } from "react";
import { type ProposalEntry, pendingProposalSnapshot, proposalEntry } from "../agent/proposal-edits";
import type {
  ProposalRowEdit,
  ProposalSnapshot,
  ProposalStatus,
  TransactionProposal,
} from "../agent/transaction-proposal";
import { type UserDbDatabase, useDbQuery } from "../user-db/db-context";

export function useProposalEntry(proposalId: string): ProposalEntry {
  const { data } = useDbQuery((db) => db.selectFrom("transaction_proposal").selectAll().where("id", "=", proposalId));
  const row = data[0];
  return useMemo(() => proposalEntry(row), [row]);
}

export function getProposalEntry(db: UserDbDatabase, proposalId: string): ProposalEntry {
  const { rows } = db.executeKysely((q) =>
    q.selectFrom("transaction_proposal").selectAll().where("id", "=", proposalId),
  );
  return proposalEntry(rows[0]);
}

export function editProposalRow(
  db: UserDbDatabase,
  proposalId: string,
  rowId: string,
  update: (edit: ProposalRowEdit) => ProposalRowEdit,
) {
  const { rows } = getProposalEntry(db, proposalId);
  const rowEdits = JSON.stringify({ ...rows, [rowId]: update(rows[rowId] ?? { id: rowId }) });
  db.executeKysely((q) =>
    q.updateTable("transaction_proposal").set({ rowEdits, updatedAt: Date.now() }).where("id", "=", proposalId),
  );
}

/** Discards or reopens a proposal. Approvals are recorded by the server when it accepts the approving message. */
export function setProposalStatus(db: UserDbDatabase, proposalId: string, status: Exclude<ProposalStatus, "approved">) {
  db.executeKysely((q) =>
    q.updateTable("transaction_proposal").set({ status, updatedAt: Date.now() }).where("id", "=", proposalId),
  );
}

/** Read from the DB rather than the render, so an edit made just before sending is included. */
export function readPendingProposalSnapshot(
  db: UserDbDatabase,
  proposal: TransactionProposal | null,
  status?: ProposalStatus,
): ProposalSnapshot | null {
  return proposal && pendingProposalSnapshot(proposal, getProposalEntry(db, proposal.proposalId), status);
}
