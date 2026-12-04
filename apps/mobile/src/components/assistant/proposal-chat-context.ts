import type { TransactionProposal } from "@productivity/core/agent/transaction-proposal";
import { createContext } from "react";
import type { ViewInstance } from "react-native";

type ProposalChat = {
  latestProposalId: string | null;
  /** The agent is working or a message is being sent, so cards can't change. */
  busy: boolean;
  approveProposal: (proposal: TransactionProposal) => Promise<void>;
  /** The approved proposal whose rows the agent is writing right now. */
  importingProposalId: string | null;
  /** The approved proposal whose import turn ended in an error, this session. */
  failedImportProposalId: string | null;
  /** Cards and rows register their views so the composer bar can scroll the transcript to them. */
  registerTarget: (key: string, view: ViewInstance | null) => void;
};

export const proposalTargetKey = (proposalId: string, rowId?: string) =>
  rowId ? `${proposalId}/${rowId}` : proposalId;

export const ProposalChatContext = createContext<ProposalChat>({
  latestProposalId: null,
  busy: true,
  approveProposal: async () => {},
  importingProposalId: null,
  failedImportProposalId: null,
  registerTarget: () => {},
});
