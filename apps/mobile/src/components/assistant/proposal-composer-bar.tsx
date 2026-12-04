import { effectiveRows, proposalImportSummary } from "@productivity/core/agent/proposal-edits";
import { rowIsFlagged, type TransactionProposal } from "@productivity/core/agent/transaction-proposal";
import { useAccounts } from "@productivity/core/data/accounts";
import { useContext, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { setProposalStatus, useProposalEntry } from "../../lib/proposal-edits";
import { ActionSheet } from "../ui/action-sheet";
import { Icon } from "../ui/icon";
import { IconButton } from "../ui/icon-button";
import { ProposalChatContext } from "./proposal-chat-context";

/** The chat's open proposal, docked on the composer so its import stays in reach. */
export function ProposalComposerBar({
  proposal,
  disabled,
  onShowCard,
  onShowRow,
}: {
  proposal: TransactionProposal;
  /** Offline: Import can't be sent. */
  disabled: boolean;
  onShowCard: () => void;
  onShowRow: (rowId: string) => void;
}) {
  const { busy, approveProposal } = useContext(ProposalChatContext);
  const entry = useProposalEntry(proposal.proposalId);
  const accounts = useAccounts();
  const [approving, setApproving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const rows = useMemo(() => effectiveRows(proposal, entry), [proposal, entry]);
  if (entry.status !== "open") return null;

  const count = rows.filter((row) => row.included).length;
  const flagged = rows.filter(rowIsFlagged);

  const approve = () => {
    setApproving(true);
    void approveProposal(proposal).finally(() => setApproving(false));
  };

  return (
    <View className="mx-2 flex-row items-center gap-2 rounded-lg border border-border bg-muted/40 py-1 pr-1 pl-2.5">
      <Icon name="download" size={14} colorClassName="accent-muted-foreground" />
      <Pressable accessibilityRole="button" onPress={onShowCard} className="min-w-0 shrink">
        <Text numberOfLines={1} className="text-foreground text-xs tabular-nums">
          {proposalImportSummary(rows, proposal.accountId, accounts)}
        </Text>
      </Pressable>
      {flagged.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Show the first of ${flagged.length} to review`}
          hitSlop={6}
          onPress={() => onShowRow(flagged[0].id)}
        >
          <Text numberOfLines={1} className="text-amber-700 text-xs dark:text-amber-400">
            · {flagged.length} to review
          </Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Import ${count}`}
        accessibilityState={{ disabled: busy || approving || disabled || count === 0, busy: approving }}
        disabled={busy || approving || disabled || count === 0}
        onPress={approve}
        className="ml-auto h-8 flex-row items-center gap-1.5 rounded-md bg-secondary px-3 active:opacity-80 disabled:opacity-50"
      >
        {approving && <ActivityIndicator size={12} colorClassName="accent-secondary-foreground" />}
        <Text className="font-medium text-secondary-foreground text-xs">Import{count > 0 ? ` ${count}` : ""}</Text>
      </Pressable>
      <IconButton
        icon="more-horizontal"
        label="Proposal actions"
        onPress={() => setMenuOpen(true)}
        size={16}
        className="size-8"
        iconClassName="accent-muted-foreground"
      />
      <ActionSheet
        visible={menuOpen}
        title={proposal.title || "Proposed transactions"}
        onClose={() => setMenuOpen(false)}
        items={[
          { label: "Show card", icon: "list", onPress: onShowCard },
          {
            label: "Discard proposal",
            icon: "x",
            destructive: true,
            disabled: busy || approving,
            onPress: () => setProposalStatus(proposal.proposalId, "dismissed"),
          },
        ]}
      />
    </View>
  );
}
