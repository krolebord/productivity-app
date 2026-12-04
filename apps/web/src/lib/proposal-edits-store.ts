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
  ProposalRowEdit,
  ProposalSnapshot,
  ProposalStatus,
  TransactionProposal,
} from "@productivity/core/agent/transaction-proposal";
import { create } from "zustand";
import { persist } from "zustand/middleware";

interface ProposalEditsStore {
  byProposal: ProposalEntries;
  editRow: (proposalId: string, rowId: string, update: (edit: ProposalRowEdit) => ProposalRowEdit) => void;
  setStatus: (proposalId: string, status: ProposalStatus) => void;
  markSent: (proposalId: string) => void;
}

/** The user's work in proposal cards, kept on this device; a snapshot goes with their next message. */
export const useProposalEditsStore = create<ProposalEditsStore>()(
  persist(
    (set) => {
      const update = (proposalId: string, change: (entry: ProposalEntry) => ProposalEntry) =>
        set((state) => ({
          byProposal: { ...state.byProposal, [proposalId]: change(proposalEntry(state.byProposal, proposalId)) },
        }));
      return {
        byProposal: {},
        editRow: (proposalId, rowId, edit) => update(proposalId, (entry) => withRowEdit(entry, rowId, edit)),
        setStatus: (proposalId, status) => update(proposalId, (entry) => withStatus(entry, status)),
        markSent: (proposalId) => update(proposalId, withSent),
      };
    },
    {
      name: "assistant-proposal-edits",
      version: 2,
      migrate: () => ({ byProposal: {} }),
      onRehydrateStorage: () => (state) => {
        if (state) state.byProposal = pruneProposalEntries(state.byProposal);
      },
    },
  ),
);

export function pendingProposalSnapshot(
  proposal: TransactionProposal | null,
  status?: ProposalStatus,
): ProposalSnapshot | null {
  if (!proposal) return null;
  return pendingSnapshot(
    proposal,
    proposalEntry(useProposalEditsStore.getState().byProposal, proposal.proposalId),
    status,
  );
}
