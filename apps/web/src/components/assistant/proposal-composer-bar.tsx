import { effectiveRows, proposalImportSummary } from "@productivity/core/agent/proposal-edits";
import { rowIsFlagged, type TransactionProposal } from "@productivity/core/agent/transaction-proposal";
import { useAccounts } from "@productivity/core/data/accounts";
import { setProposalStatus, useProposalEntry } from "@productivity/core/data/proposals";
import { useDb } from "@productivity/core/user-db/db-context";
import { Import, MoreHorizontal, ScrollText, X } from "lucide-react";
import { useContext, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroupAddon } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { ProposalChatContext, proposalElementId, proposalRowElementId } from "./proposal-chat-context";

/** The chat's open proposal, docked on the composer so its import stays in reach. */
export function ProposalComposerBar({ proposal }: { proposal: TransactionProposal }) {
  const { db } = useDb();
  const { busy, approveProposal, importingProposalId } = useContext(ProposalChatContext);
  const entry = useProposalEntry(proposal.proposalId);
  const accounts = useAccounts();
  const [approving, setApproving] = useState(false);

  const rows = useMemo(() => effectiveRows(proposal, entry), [proposal, entry]);
  if (entry.status !== "open" || importingProposalId === proposal.proposalId) return null;

  const count = rows.filter((row) => row.included).length;
  const summary = proposalImportSummary(rows, proposal.accountId, accounts);

  const flagged = rows.filter(rowIsFlagged);

  function showFirstFlag() {
    const first = flagged[0];
    if (!first) return;
    document
      .getElementById(proposalRowElementId(proposal.proposalId, first.id))
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function showCard() {
    document
      .getElementById(proposalElementId(proposal.proposalId))
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function approve() {
    setApproving(true);
    try {
      await approveProposal(proposal);
    } finally {
      setApproving(false);
    }
  }

  return (
    <InputGroupAddon align="block-start" className="cursor-default px-2 pt-2">
      <div className="flex w-full items-center gap-2 rounded-lg border bg-muted/40 py-1 pr-1 pl-2.5">
        <Import className="size-4 shrink-0 text-muted-foreground" />
        <button
          type="button"
          className="min-w-0 truncate text-left text-foreground text-xs tabular-nums"
          onClick={showCard}
        >
          {summary}
        </button>
        {flagged.length > 0 && (
          <button
            type="button"
            className="shrink-0 whitespace-nowrap text-amber-700 text-xs hover:underline dark:text-amber-400"
            onClick={showFirstFlag}
          >
            · {flagged.length} to review
          </button>
        )}
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="ml-auto h-7 px-2.5 text-xs"
          disabled={busy || approving || count === 0}
          onClick={approve}
        >
          {approving && <Spinner className="size-3.5" />}
          Import {count > 0 && count}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button type="button" size="icon-xs" variant="ghost" aria-label="Proposal actions" />}
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top">
            <DropdownMenuItem onClick={showCard}>
              <ScrollText />
              Show card
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              disabled={busy || approving}
              onClick={() => setProposalStatus(db, proposal.proposalId, "dismissed")}
            >
              <X />
              Discard proposal
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </InputGroupAddon>
  );
}
