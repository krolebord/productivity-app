import {
  buildProposal,
  MAX_PROPOSAL_ROWS,
  type ProposalContext,
  ProposeTransactionsInputSchema,
  proposalModelOutput,
} from "@productivity/core/agent/transaction-proposal";
import { inferCategoryImportance } from "@productivity/core/finance/category-importance";
import { generateId } from "@sqlite-sync/core";
import { tool } from "ai";
import type { UserDbServer } from "../user-db/user-db-server";

type UserDbStub = DurableObjectStub<UserDbServer>;

async function loadContext(stub: UserDbStub, duplicateIds: string[]): Promise<ProposalContext> {
  const data = await stub.getProposalContext([...new Set(duplicateIds)]);
  return {
    accounts: new Map(data.accounts.map((account) => [account.id, account])),
    categories: new Set(data.categories),
    importanceByCategory: inferCategoryImportance(data.importanceRows),
    transactionIds: new Set(data.existingIds),
    generateId,
  };
}

const PROPOSE_DESCRIPTION = [
  "Show new transactions to the user as an editable card before writing them, e.g. from a bank statement.",
  "Give every row's full details; rows are validated against the user's accounts. The user can untick, edit and answer rows, then approve the card.",
  "Each call is the complete list and replaces the previous card. To change rows, call it again with the full updated list.",
  "When the user approves, write the approved rows yourself with mutateDb.",
  `At most ${MAX_PROPOSAL_ROWS} rows: propose a longer source in batches, the next one after the user approves the current one.`,
].join("\n");

export function createProposalTools(getStub: () => Promise<UserDbStub>) {
  return {
    proposeTransactions: tool({
      description: PROPOSE_DESCRIPTION,
      inputSchema: ProposeTransactionsInputSchema,
      execute: async (input) => {
        const duplicateIds = input.rows.flatMap((row) => (row.duplicateOf ? [row.duplicateOf] : []));
        const result = buildProposal(input, await loadContext(await getStub(), duplicateIds));
        if (!result.ok) throw new Error(result.errors.join("\n"));
        return result.proposal;
      },
      toModelOutput: ({ output }) => ({ type: "json" as const, value: proposalModelOutput(output) }),
    }),
  };
}
