import type { TransactionProposal } from "@productivity/core/agent/transaction-proposal";
import { createContext } from "react";

type ProposalChat = {
  latestProposalId: string | null;
  /** The agent is working or a message is being sent, so cards can't change. */
  busy: boolean;
  approveProposal: (proposal: TransactionProposal) => Promise<void>;
  /** The approved proposal whose rows the agent is writing right now. */
  importingProposalId: string | null;
  /** The approved proposal whose import turn ended in an error, this session. */
  failedImportProposalId: string | null;
};

export const proposalElementId = (proposalId: string) => `proposal-${proposalId}`;
export const proposalRowElementId = (proposalId: string, rowId: string) => `proposal-${proposalId}-${rowId}`;

export const ProposalChatContext = createContext<ProposalChat>({
  latestProposalId: null,
  busy: true,
  approveProposal: async () => {},
  importingProposalId: null,
  failedImportProposalId: null,
});
