import {
  answeredRowEdit,
  effectiveRows,
  nextFlaggedRow,
  parseProposal,
  proposalDateRange,
  revertedRowEdit,
  rowFields,
  savedRowEdit,
  transactionCountLabel,
} from "@productivity/core/agent/proposal-edits";
import { groupProposalRows, signedAmount } from "@productivity/core/agent/proposal-groups";
import {
  type EffectiveProposalRow,
  KEEP_ANSWER,
  type ProposalFlag,
  type ProposalFlagOption,
  type ProposalRow,
  type ProposalRowFields,
  rowIsFlagged,
  type TransactionProposal,
} from "@productivity/core/agent/transaction-proposal";
import { formatBalance } from "@productivity/core/currency/format";
import { useAccounts } from "@productivity/core/data/accounts";
import {
  editProposalRow,
  getProposalEntry,
  setProposalStatus,
  useProposalEntry,
} from "@productivity/core/data/proposals";
import { useTransactionsByIds } from "@productivity/core/data/transactions";
import { formatShortDate } from "@productivity/core/date-time";
import { useDb } from "@productivity/core/user-db/db-context";
import { CheckCircle2, ChevronDown, CircleAlert, Sparkles, Undo2 } from "lucide-react";
import { Fragment, useContext, useMemo, useState } from "react";
import { type TransactionDialogProposalRow, useTransactionDialogStore } from "@/components/transaction-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { IMPORTANCE_STYLE, TRANSACTION_TYPE_STYLE } from "@/lib/finance-ui";
import { cn } from "@/lib/utils";
import { ProposalChatContext, proposalElementId, proposalRowElementId } from "./proposal-chat-context";

export default function TransactionProposalCard({ data }: { data: string }) {
  const proposal = useMemo(() => parseProposal(data), [data]);
  if (!proposal) {
    return (
      <div className="flex w-fit items-center gap-1.5 rounded-md border bg-muted/50 px-2 py-1 text-muted-foreground text-xs">
        <CircleAlert className="size-3 text-destructive" />
        Could not show the proposed transactions
      </div>
    );
  }
  return <ProposalCard proposal={proposal} />;
}

function ProposalCard({ proposal }: { proposal: TransactionProposal }) {
  const { latestProposalId, busy, importingProposalId, failedImportProposalId } = useContext(ProposalChatContext);
  const { db } = useDb();
  const entry = useProposalEntry(proposal.proposalId);
  const openProposalRow = useTransactionDialogStore((state) => state.openProposalRow);
  const closeDialog = useTransactionDialogStore((state) => state.close);
  const accounts = useAccounts();
  const [expanded, setExpanded] = useState(false);

  const rows = useMemo(() => effectiveRows(proposal, entry), [proposal, entry]);
  const groups = useMemo(() => groupProposalRows(rows, proposal.accountId), [rows, proposal.accountId]);
  const baseById = useMemo(() => new Map(proposal.rows.map((row) => [row.id, row])), [proposal]);
  const duplicateIds = proposal.rows.flatMap((row) => (row.duplicateOf ? [row.duplicateOf] : []));
  const duplicates = useTransactionsByIds(duplicateIds);
  const duplicatesById = new Map(duplicates.map((row) => [row.id, row]));
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  // The server records the approval, so it reaches the entry a moment after the import starts.
  const approved = entry.status === "approved" || importingProposalId === proposal.proposalId;
  const dismissed = entry.status === "dismissed";
  const replaced = !approved && entry.status === "open" && latestProposalId !== proposal.proposalId;
  const closed = approved || entry.status !== "open" || replaced;
  const editable = !closed && !busy;

  const includedCount = rows.filter((row) => row.included).length;
  const singleGroup = groups.length === 1 ? groups[0] : undefined;
  const singleCurrency = singleGroup && accountById.get(singleGroup.accountId)?.currency;
  const range = proposalDateRange(rows);
  const transactionCount = transactionCountLabel(rows.length);
  const accountsCaption = singleGroup
    ? (accountById.get(singleGroup.accountId)?.labelText ?? "Unknown account")
    : `${groups.length} accounts`;

  function answer(row: EffectiveProposalRow, option: ProposalFlagOption) {
    editProposalRow(db, proposal.proposalId, row.id, (edit) => answeredRowEdit(edit, option));
  }

  function revert(row: EffectiveProposalRow) {
    editProposalRow(db, proposal.proposalId, row.id, revertedRowEdit);
  }

  function setIncluded(row: EffectiveProposalRow, included: boolean) {
    editProposalRow(db, proposal.proposalId, row.id, (edit) => ({ ...edit, included }));
  }

  function save(row: EffectiveProposalRow, values: ProposalRowFields) {
    const base = baseById.get(row.id);
    if (!base) return;
    editProposalRow(db, proposal.proposalId, row.id, (edit) => savedRowEdit(edit, base, values));
  }

  function nextFlagged(afterId: string) {
    return nextFlaggedRow(effectiveRows(proposal, getProposalEntry(db, proposal.proposalId)), afterId);
  }

  function openRow(row: EffectiveProposalRow) {
    if (!editable) return;
    const hasNext = Boolean(nextFlagged(row.id));
    const dialogRow: TransactionDialogProposalRow = {
      values: rowFields(row),
      flag: row.flag,
      onSave: (values) => save(row, values),
      onAnswer: (option) => answer(row, option),
      onNext: hasNext
        ? () => {
            const next = nextFlagged(row.id);
            if (next) openRow(next);
            else closeDialog();
          }
        : undefined,
    };
    openProposalRow(dialogRow);
  }

  const collapsible = closed && !approved;
  const showRows = !collapsible || expanded;

  return (
    <figure
      id={proposalElementId(proposal.proposalId)}
      className={cn("w-full scroll-mt-3 overflow-hidden rounded-lg border bg-card", collapsible && "opacity-70")}
    >
      <figcaption className={cn("flex items-center gap-3 px-4 py-2.5", showRows && "border-b")}>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-medium text-sm">{proposal.title || "Proposed transactions"}</span>
          <span className="truncate text-muted-foreground text-xs">
            {approved && importingProposalId === proposal.proposalId ? (
              <span className="inline-flex items-center gap-1">
                <Spinner className="size-3" />
                Importing {includedCount}…
              </span>
            ) : approved && failedImportProposalId === proposal.proposalId ? (
              <span className="inline-flex items-center gap-1">
                <CircleAlert className="size-3 text-destructive" />
                The import didn't finish; ask the assistant what was written
              </span>
            ) : approved ? (
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" />
                Imported {includedCount}
              </span>
            ) : dismissed ? (
              `Discarded · ${transactionCount}`
            ) : replaced ? (
              `Replaced by an updated proposal below · ${transactionCount}`
            ) : closed ? (
              `No longer open · ${transactionCount}`
            ) : (
              [accountsCaption, range].filter(Boolean).join(" · ")
            )}
          </span>
        </div>
        {dismissed && latestProposalId === proposal.proposalId && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setProposalStatus(db, proposal.proposalId, "open")}
          >
            Reopen
          </Button>
        )}
        {collapsible && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-expanded={expanded}
            aria-label={expanded ? "Hide rows" : "Show rows"}
            onClick={() => setExpanded((value) => !value)}
          >
            <ChevronDown className={cn("transition-transform", expanded && "rotate-180")} />
          </Button>
        )}
      </figcaption>

      {showRows && (
        <div className="divide-y">
          {groups.map((group) => {
            const account = accountById.get(group.accountId);
            const currency = account?.currency ?? "";
            return (
              <Fragment key={group.accountId}>
                {!singleGroup && (
                  <div className="flex items-baseline justify-between gap-3 bg-muted/40 px-4 py-1.5 text-xs">
                    <span className="truncate font-medium">
                      {account?.labelText ?? "Unknown account"}
                      {currency && <span className="ml-1.5 font-normal text-muted-foreground">{currency}</span>}
                    </span>
                    {currency && (
                      <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                        {formatBalance(group.net, currency)}
                      </span>
                    )}
                  </div>
                )}
                {group.rows.map((row) => {
                  const otherId = row.accountId === group.accountId ? row.counterpartyAccountId : row.accountId;
                  return (
                    <ProposalRowLine
                      key={row.id}
                      elementId={proposalRowElementId(proposal.proposalId, row.id)}
                      row={row}
                      base={baseById.get(row.id)}
                      accountId={group.accountId}
                      currency={currency}
                      transferLabel={
                        row.type === "transfer"
                          ? `${row.accountId === group.accountId ? "To" : "From"} ${(otherId && accountById.get(otherId)?.labelText) || "another account"}`
                          : undefined
                      }
                      duplicate={row.duplicateOf ? duplicatesById.get(row.duplicateOf) : undefined}
                      flag={!closed && rowIsFlagged(row) ? row.flag : null}
                      disabled={!editable}
                      onToggle={(next) => setIncluded(row, next)}
                      onOpen={() => openRow(row)}
                      onAnswer={(option) => answer(row, option)}
                      onRevert={editable && (row.edited || row.answer !== null) ? () => revert(row) : undefined}
                    />
                  );
                })}
              </Fragment>
            );
          })}
        </div>
      )}

      {!closed && singleGroup && singleCurrency && (
        <div className="border-t px-4 py-2 text-muted-foreground text-xs">
          Net{" "}
          <span className="font-mono text-foreground tabular-nums">
            {formatBalance(singleGroup.net, singleCurrency)}
          </span>
        </div>
      )}
    </figure>
  );
}

function ProposalRowLine({
  elementId,
  row,
  base,
  accountId,
  currency,
  transferLabel,
  duplicate,
  flag,
  disabled,
  onToggle,
  onOpen,
  onAnswer,
  onRevert,
}: {
  elementId: string;
  row: EffectiveProposalRow;
  base: ProposalRow | undefined;
  accountId: string;
  currency: string;
  transferLabel: string | undefined;
  duplicate: { title: string; effectiveAt: number; amount: number; accountCurrency: string } | undefined;
  flag: ProposalFlag | null;
  disabled: boolean;
  onToggle: (included: boolean) => void;
  onOpen: () => void;
  onAnswer: (option: ProposalFlagOption) => void;
  onRevert: (() => void) | undefined;
}) {
  const importance = row.type === "expense" && row.importance ? IMPORTANCE_STYLE[row.importance] : null;
  const categoryIsNew = row.newCategory && row.category === base?.category;
  const amount = signedAmount(row, accountId) ?? 0;
  return (
    <div
      id={elementId}
      className={cn(
        "flex scroll-mt-3 items-start gap-3 px-4 py-2.5",
        !row.included && "opacity-55",
        flag && "border-l-2 border-l-amber-400 bg-amber-50/50 pl-3.5 dark:border-l-amber-600 dark:bg-amber-950/15",
      )}
    >
      <Checkbox
        className="mt-0.5"
        checked={row.included}
        disabled={disabled}
        aria-label={row.included ? `Skip ${row.title}` : `Include ${row.title}`}
        onCheckedChange={(checked) => onToggle(checked === true)}
      />
      <div className="relative flex min-w-0 flex-1 flex-col gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={onOpen}
          aria-label={`Edit ${row.title || "row"}`}
          className="absolute inset-0 disabled:cursor-default"
        />
        <div className="pointer-events-none relative flex min-w-0 items-start justify-between gap-3">
          <span className="flex min-w-0 flex-col gap-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm">{row.title || "Untitled"}</span>
              {row.edited && <span className="shrink-0 text-muted-foreground text-xs">edited</span>}
              {onRevert && (
                <button
                  type="button"
                  className="pointer-events-auto shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label={`Revert ${row.title || "row"} to the proposed values`}
                  title="Revert to proposed"
                  onClick={onRevert}
                >
                  <Undo2 className="size-3.5" />
                </button>
              )}
            </span>
            <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
              <span>{formatShortDate(row.effectiveAt)}</span>
              {transferLabel ? (
                <span className="rounded bg-muted px-1.5 py-0.5">{transferLabel}</span>
              ) : (
                row.category && (
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5",
                      categoryIsNew ? "border border-primary/50 border-dashed text-primary" : "bg-muted",
                    )}
                  >
                    {categoryIsNew ? `New: ${row.category}` : row.category}
                  </span>
                )
              )}
              {importance && <span className={cn("rounded px-1.5 py-0.5", importance.badge)}>{importance.label}</span>}
            </span>
            {duplicate && (
              <span className="text-amber-700 text-xs dark:text-amber-400">
                Possible duplicate of {duplicate.title || "a transaction"} · {formatShortDate(duplicate.effectiveAt)} ·{" "}
                {formatBalance(duplicate.amount, duplicate.accountCurrency)}
              </span>
            )}
            {flag && (
              <span className="text-amber-800 text-xs dark:text-amber-300">
                <Sparkles className="mr-1 inline size-3 align-[-1px]" />
                {flag.note}
              </span>
            )}
          </span>
          <span
            className={cn(
              "shrink-0 whitespace-nowrap font-medium font-mono text-sm tabular-nums",
              TRANSACTION_TYPE_STYLE[row.type].accent,
              !row.included && "line-through",
            )}
          >
            {formatBalance(amount, currency)}
          </span>
        </div>
        {flag && (
          <div className="relative flex flex-wrap gap-1.5">
            {flag.options.map((option) => (
              <Button
                key={option.label}
                type="button"
                size="sm"
                variant="outline"
                className="h-6 px-2 text-xs"
                disabled={disabled}
                onClick={() => onAnswer(option)}
              >
                {option.label}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-6 px-2 text-xs"
              title="Keep as proposed"
              disabled={disabled}
              onClick={() => onAnswer(KEEP_ANSWER)}
            >
              Keep
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
