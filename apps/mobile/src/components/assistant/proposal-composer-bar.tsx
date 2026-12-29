import { effectiveRows, proposalImportSummary } from "@productivity/core/agent/proposal-edits";
import { rowIsFlagged, type TransactionProposal } from "@productivity/core/agent/transaction-proposal";
import { useAccounts } from "@productivity/core/data/accounts";
import { setProposalStatus, useProposalEntry } from "@productivity/core/data/proposals";
import { useDb } from "@productivity/core/user-db/db-context";
import { useContext, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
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
  const { db } = useDb();
  const { busy, approveProposal, importingProposalId } = useContext(ProposalChatContext);
  const entry = useProposalEntry(proposal.proposalId);
  const accounts = useAccounts();
  const [approving, setApproving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const rows = useMemo(() => effectiveRows(proposal, entry), [proposal, entry]);
  if (entry.status !== "open" || importingProposalId === proposal.proposalId) return null;

  const count = rows.filter((row) => row.included).length;
  const flagged = rows.filter(rowIsFlagged);

  const approve = () => {
    setApproving(true);
    void approveProposal(proposal).finally(() => setApproving(false));
  };

  return (
    <View className="mx-4 flex-row items-center gap-2 border-border border-b py-2">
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
            onPress: () => setProposalStatus(db, proposal.proposalId, "dismissed"),
          },
        ]}
      />
    </View>
  );
}
