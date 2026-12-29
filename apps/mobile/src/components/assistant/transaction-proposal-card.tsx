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
import { useRouter } from "expo-router";
import { Fragment, useContext, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, Text, View, type ViewInstance } from "react-native";
import { IMPORTANCE_STYLE, TRANSACTION_TYPE_STYLE } from "../../lib/finance";
import { setProposalRowEditing } from "../../lib/proposal-row-editing";
import { cn } from "../../lib/utils";
import { Checkbox } from "../ui/checkbox";
import { Icon, MaterialIcon } from "../ui/icon";
import { ProposalChatContext, proposalTargetKey } from "./proposal-chat-context";
import { ToolErrorChip } from "./tool-chip";

/** The agent's `proposeTransactions` card: rows to tick, edit and answer before the user imports them. */
export function TransactionProposalCard({ data }: { data: string }) {
  const proposal = useMemo(() => parseProposal(data), [data]);
  if (!proposal) return <ToolErrorChip label="Could not show the proposed transactions" />;
  return <ProposalCard proposal={proposal} />;
}

function ProposalCard({ proposal }: { proposal: TransactionProposal }) {
  const router = useRouter();
  const { db } = useDb();
  const { latestProposalId, busy, importingProposalId, failedImportProposalId, registerTarget } =
    useContext(ProposalChatContext);
  const entry = useProposalEntry(proposal.proposalId);
  const accounts = useAccounts();
  const [expanded, setExpanded] = useState(false);

  const rows = useMemo(() => effectiveRows(proposal, entry), [proposal, entry]);
  const groups = useMemo(() => groupProposalRows(rows, proposal.accountId), [rows, proposal.accountId]);
  const baseById = useMemo(() => new Map(proposal.rows.map((row) => [row.id, row])), [proposal]);
  const duplicateIds = proposal.rows.flatMap((row) => (row.duplicateOf ? [row.duplicateOf] : []));
  const duplicates = useTransactionsByIds(duplicateIds);
  const duplicatesById = new Map(duplicates.map((row) => [row.id, row]));
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  const id = proposal.proposalId;
  // The server records the approval, so it reaches the entry a moment after the import starts.
  const approved = entry.status === "approved" || importingProposalId === id;
  const dismissed = entry.status === "dismissed";
  const replaced = !approved && entry.status === "open" && latestProposalId !== id;
  const closed = approved || entry.status !== "open" || replaced;
  const editable = !closed && !busy;

  const includedCount = rows.filter((row) => row.included).length;
  const singleGroup = groups.length === 1 ? groups[0] : undefined;
  const singleCurrency = singleGroup && accountById.get(singleGroup.accountId)?.currency;
  const transactionCount = transactionCountLabel(rows.length);
  const accountsCaption = singleGroup
    ? (accountById.get(singleGroup.accountId)?.labelText ?? "Unknown account")
    : `${groups.length} accounts`;

  const currentRows = () => effectiveRows(proposal, getProposalEntry(db, id));

  const answer = (row: EffectiveProposalRow, option: ProposalFlagOption) =>
    editProposalRow(db, id, row.id, (edit) => answeredRowEdit(edit, option));

  const save = (row: EffectiveProposalRow, values: ProposalRowFields) => {
    const base = baseById.get(row.id);
    if (base) editProposalRow(db, id, row.id, (edit) => savedRowEdit(edit, base, values));
  };

  const openRow = (row: EffectiveProposalRow, push = true) => {
    if (!editable) return;
    const hasNext = Boolean(nextFlaggedRow(currentRows(), row.id));
    setProposalRowEditing({
      values: rowFields(row),
      flag: row.flag,
      onSave: (values) => save(row, values),
      onAnswer: (option) => answer(row, option),
      onNext: hasNext
        ? () => {
            const next = nextFlaggedRow(currentRows(), row.id);
            if (next) openRow(next, false);
            else router.back();
          }
        : undefined,
    });
    if (push) router.push({ pathname: "/transaction/[id]", params: { id: "proposal" } });
  };

  const collapsible = closed && !approved;
  const showRows = !collapsible || expanded;

  return (
    <View
      ref={(view) => registerTarget(proposalTargetKey(id), view)}
      collapsable={false}
      className={cn("w-full overflow-hidden rounded-xl border border-border bg-card", collapsible && "opacity-70")}
    >
      <View className={cn("flex-row items-center gap-3 px-4 py-2.5", showRows && "border-border border-b")}>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text numberOfLines={1} className="font-medium text-foreground text-sm">
            {proposal.title || "Proposed transactions"}
          </Text>
          <StatusLine
            importing={approved && importingProposalId === id}
            failed={approved && failedImportProposalId === id}
            approved={approved}
            text={
              approved
                ? `Imported ${includedCount}`
                : dismissed
                  ? `Discarded · ${transactionCount}`
                  : replaced
                    ? `Replaced by an updated proposal below · ${transactionCount}`
                    : closed
                      ? `No longer open · ${transactionCount}`
                      : [accountsCaption, proposalDateRange(rows)].filter(Boolean).join(" · ")
            }
            includedCount={includedCount}
          />
        </View>
        {dismissed && latestProposalId === id && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => setProposalStatus(db, id, "open")}
            className="h-8 justify-center rounded-md border border-border px-3 active:bg-muted disabled:opacity-50"
          >
            <Text className="font-medium text-foreground text-xs">Reopen</Text>
          </Pressable>
        )}
        {collapsible && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? "Hide transactions" : "Show transactions"}
            accessibilityState={{ expanded }}
            hitSlop={8}
            onPress={() => setExpanded((value) => !value)}
            className="size-8 items-center justify-center rounded-full active:bg-muted"
          >
            <Icon name={expanded ? "chevron-up" : "chevron-down"} size={16} colorClassName="accent-muted-foreground" />
          </Pressable>
        )}
      </View>

      {showRows &&
        groups.map((group, groupIndex) => {
          const account = accountById.get(group.accountId);
          const currency = account?.currency ?? "";
          return (
            <Fragment key={group.accountId}>
              {!singleGroup && (
                <View
                  className={cn(
                    "flex-row items-baseline justify-between gap-3 bg-muted/40 px-4 py-1.5",
                    groupIndex > 0 && "border-border border-t",
                  )}
                >
                  <Text numberOfLines={1} className="min-w-0 shrink font-medium text-foreground text-xs">
                    {account?.labelText ?? "Unknown account"}
                    {currency ? <Text className="font-normal text-muted-foreground"> {currency}</Text> : null}
                  </Text>
                  {currency ? (
                    <Text className="font-mono text-muted-foreground text-xs tabular-nums">
                      {formatBalance(group.net, currency)}
                    </Text>
                  ) : null}
                </View>
              )}
              {group.rows.map((row, rowIndex) => {
                const otherId = row.accountId === group.accountId ? row.counterpartyAccountId : row.accountId;
                return (
                  <ProposalRowLine
                    key={row.id}
                    targetRef={(view) => registerTarget(proposalTargetKey(id, row.id), view)}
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
                    divided={rowIndex > 0 || !singleGroup}
                    onToggle={() => editProposalRow(db, id, row.id, (edit) => ({ ...edit, included: !row.included }))}
                    onOpen={() => openRow(row)}
                    onAnswer={(option) => answer(row, option)}
                    onRevert={
                      editable && (row.edited || row.answer !== null)
                        ? () => editProposalRow(db, id, row.id, revertedRowEdit)
                        : undefined
                    }
                  />
                );
              })}
            </Fragment>
          );
        })}

      {!closed && singleGroup && singleCurrency && (
        <View className="flex-row border-border border-t px-4 py-2">
          <Text className="text-muted-foreground text-xs">
            Net{" "}
            <Text className="font-mono text-foreground tabular-nums">
              {formatBalance(singleGroup.net, singleCurrency)}
            </Text>
          </Text>
        </View>
      )}
    </View>
  );
}

function StatusLine({
  importing,
  failed,
  approved,
  text,
  includedCount,
}: {
  importing: boolean;
  failed: boolean;
  approved: boolean;
  text: string;
  includedCount: number;
}) {
  if (importing) {
    return (
      <View className="flex-row items-center gap-1.5">
        <ActivityIndicator size={12} colorClassName="accent-muted-foreground" />
        <Text className="text-muted-foreground text-xs">Importing {includedCount}…</Text>
      </View>
    );
  }
  if (failed) {
    return (
      <View className="flex-row items-center gap-1">
        <Icon name="alert-circle" size={12} colorClassName="accent-destructive" />
        <Text numberOfLines={1} className="min-w-0 shrink text-muted-foreground text-xs">
          The import didn't finish; ask the assistant what was written
        </Text>
      </View>
    );
  }
  if (approved) {
    return (
      <View className="flex-row items-center gap-1">
        <Icon name="check-circle" size={12} colorClassName="accent-emerald-600 dark:accent-emerald-400" />
        <Text className="text-muted-foreground text-xs">{text}</Text>
      </View>
    );
  }
  return (
    <Text numberOfLines={1} className="text-muted-foreground text-xs">
      {text}
    </Text>
  );
}

function ProposalRowLine({
  targetRef,
  row,
  base,
  accountId,
  currency,
  transferLabel,
  duplicate,
  flag,
  disabled,
  divided,
  onToggle,
  onOpen,
  onAnswer,
  onRevert,
}: {
  targetRef: (view: ViewInstance | null) => void;
  row: EffectiveProposalRow;
  base: ProposalRow | undefined;
  accountId: string;
  currency: string;
  transferLabel: string | undefined;
  duplicate: { title: string; effectiveAt: number; amount: number; accountCurrency: string } | undefined;
  flag: ProposalFlag | null;
  disabled: boolean;
  divided: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onAnswer: (option: ProposalFlagOption) => void;
  onRevert: (() => void) | undefined;
}) {
  const importance = row.type === "expense" && row.importance ? IMPORTANCE_STYLE[row.importance] : null;
  const categoryIsNew = row.newCategory && row.category === base?.category;
  const amount = signedAmount(row, accountId) ?? 0;
  const title = row.title || "Untitled";
  return (
    <View
      ref={targetRef}
      collapsable={false}
      className={cn(
        "flex-row items-start gap-3 px-4 py-2.5",
        divided && "border-border border-t",
        !row.included && "opacity-55",
        flag && "border-l-2 border-l-amber-400 bg-amber-50/50 pl-3.5 dark:border-l-amber-600 dark:bg-amber-950/15",
      )}
    >
      <View className="pt-0.5">
        <Checkbox
          checked={row.included}
          disabled={disabled}
          label={row.included ? `Exclude ${title}` : `Include ${title}`}
          onPress={onToggle}
        />
      </View>
      <View className="min-w-0 flex-1 gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Edit ${title}`}
          disabled={disabled}
          onPress={onOpen}
          className="flex-row items-start justify-between gap-3"
        >
          <View className="min-w-0 flex-1 gap-1">
            <View className="flex-row items-center gap-1.5">
              <Text numberOfLines={1} className="min-w-0 shrink text-foreground text-sm">
                {title}
              </Text>
              {row.edited && <Text className="text-muted-foreground text-xs">edited</Text>}
              {onRevert && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Revert ${title} to the proposed values`}
                  hitSlop={10}
                  onPress={onRevert}
                >
                  <Icon name="rotate-ccw" size={13} colorClassName="accent-muted-foreground" />
                </Pressable>
              )}
            </View>
            <View className="flex-row flex-wrap items-center gap-1.5">
              <Text className="text-muted-foreground text-xs">{formatShortDate(row.effectiveAt)}</Text>
              {transferLabel ? (
                <Badge label={transferLabel} />
              ) : row.category ? (
                <Badge label={categoryIsNew ? `New: ${row.category}` : row.category} isNew={categoryIsNew} />
              ) : null}
              {importance && (
                <View className={cn("rounded px-1.5 py-0.5", importance.badge)}>
                  <Text className={cn("text-xs", importance.badgeText)}>{importance.label}</Text>
                </View>
              )}
            </View>
            {duplicate && (
              <Text className="text-amber-700 text-xs dark:text-amber-400">
                Possible duplicate of {duplicate.title || "a transaction"} · {formatShortDate(duplicate.effectiveAt)} ·{" "}
                {formatBalance(duplicate.amount, duplicate.accountCurrency)}
              </Text>
            )}
            {flag && (
              <View className="flex-row items-start gap-1">
                <MaterialIcon
                  name="creation"
                  size={12}
                  colorClassName="accent-amber-800 dark:accent-amber-300"
                  className="mt-0.5"
                />
                <Text className="min-w-0 shrink text-amber-800 text-xs dark:text-amber-300">{flag.note}</Text>
              </View>
            )}
          </View>
          <Text
            className={cn(
              "font-medium font-mono text-sm tabular-nums",
              TRANSACTION_TYPE_STYLE[row.type].accent,
              !row.included && "line-through",
            )}
          >
            {formatBalance(amount, currency)}
          </Text>
        </Pressable>
        {flag && (
          <View className="flex-row flex-wrap gap-1.5">
            {[...flag.options, KEEP_ANSWER].map((option) => (
              <AnswerButton
                key={option.label}
                label={option === KEEP_ANSWER ? "Keep" : option.label}
                accessibilityLabel={option === KEEP_ANSWER ? "Keep as proposed" : undefined}
                disabled={disabled}
                onPress={() => onAnswer(option)}
              />
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

function Badge({ label, isNew = false }: { label: string; isNew?: boolean }) {
  return (
    <View className={cn("rounded px-1.5 py-0.5", isNew ? "border border-primary/50 border-dashed" : "bg-muted")}>
      <Text numberOfLines={1} className={cn("text-xs", isNew ? "text-primary" : "text-muted-foreground")}>
        {label}
      </Text>
    </View>
  );
}

export function AnswerButton({
  label,
  accessibilityLabel,
  disabled = false,
  onPress,
  size = "sm",
}: {
  label: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  onPress: () => void;
  size?: "sm" | "md";
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        "justify-center rounded-md border border-border bg-background active:bg-muted disabled:opacity-50",
        size === "sm" ? "h-8 px-2.5" : "h-9 px-3",
      )}
    >
      <Text className={cn("font-medium text-foreground", size === "sm" ? "text-xs" : "text-sm")}>{label}</Text>
    </Pressable>
  );
}
