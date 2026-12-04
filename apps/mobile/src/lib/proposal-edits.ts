import {
  type ProposalEntries,
  type ProposalEntry,
  pendingProposalSnapshot as pendingSnapshot,
  proposalEntry,
  pruneProposalEntries,
  withRowEdit,
  withSent,
  withStatus,
} from "@productivity/core/agent/proposal-edits";
import type {
  ProposalFlag,
  ProposalFlagOption,
  ProposalRowEdit,
  ProposalRowFields,
  ProposalSnapshot,
  ProposalStatus,
  TransactionProposal,
} from "@productivity/core/agent/transaction-proposal";
import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";

/**
 * The user's work in proposal cards, kept on this device as the web keeps it in localStorage; a
 * snapshot goes with their next message. A file rather than SecureStore: a card's edits can
 * outgrow what a keychain entry should hold.
 */
const file = new File(Paths.document, "assistant-proposal-edits.json");

function load(): ProposalEntries {
  try {
    if (!file.exists) return {};
    const parsed = JSON.parse(file.textSync()) as { byProposal?: ProposalEntries };
    return pruneProposalEntries(parsed.byProposal ?? {});
  } catch (error) {
    console.warn("Couldn't read proposal edits", error);
    return {};
  }
}

let byProposal = load();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function update(proposalId: string, change: (entry: ProposalEntry) => ProposalEntry) {
  byProposal = { ...byProposal, [proposalId]: change(proposalEntry(byProposal, proposalId)) };
  for (const listener of listeners) listener();
  try {
    file.write(JSON.stringify({ byProposal }));
  } catch (error) {
    console.warn("Couldn't save proposal edits", error);
  }
}

export function useProposalEntry(proposalId: string) {
  return useSyncExternalStore(subscribe, () => proposalEntry(byProposal, proposalId));
}

export function getProposalEntry(proposalId: string) {
  return proposalEntry(byProposal, proposalId);
}

export function editProposalRow(proposalId: string, rowId: string, edit: (edit: ProposalRowEdit) => ProposalRowEdit) {
  update(proposalId, (entry) => withRowEdit(entry, rowId, edit));
}

export function setProposalStatus(proposalId: string, status: ProposalStatus) {
  update(proposalId, (entry) => withStatus(entry, status));
}

export function markProposalSent(proposalId: string) {
  update(proposalId, (entry) => withSent(entry));
}

export function pendingProposalSnapshot(
  proposal: TransactionProposal | null,
  status?: ProposalStatus,
): ProposalSnapshot | null {
  return proposal ? pendingSnapshot(proposal, getProposalEntry(proposal.proposalId), status) : null;
}

/**
 * The proposal row open in the transaction editor (`/transaction/proposal`). A route can't take
 * callbacks, so the card hands them over here, as the web's dialog store does; `revision` makes
 * the editor start over when "Save & next" moves it to another row.
 */
export type ProposalRowEditing = {
  values: ProposalRowFields;
  flag: ProposalFlag | null;
  onSave: (values: ProposalRowFields) => void;
  onAnswer: (option: ProposalFlagOption) => void;
  /** Opens the next flagged row; absent when there is none. */
  onNext?: () => void;
  revision: number;
};

let editing: ProposalRowEditing | null = null;
let revision = 0;

export function setProposalRowEditing(row: Omit<ProposalRowEditing, "revision">) {
  revision += 1;
  editing = { ...row, revision };
  for (const listener of listeners) listener();
}

export function useProposalRowEditing() {
  return useSyncExternalStore(subscribe, () => editing);
}
