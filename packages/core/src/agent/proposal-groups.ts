import type { EffectiveProposalRow, ProposalRowFields } from "./transaction-proposal";

/** The row's effect on an account, in that account's currency; null when the row doesn't touch it. */
export function signedAmount(row: ProposalRowFields, accountId: string): number | null {
  if (row.type === "income") return row.accountId === accountId ? row.amount : null;
  if (row.type === "expense") return row.accountId === accountId ? -row.amount : null;
  if (row.accountId === accountId) return -row.amount;
  if (row.counterpartyAccountId === accountId) return row.counterpartyAmount ?? row.amount;
  return null;
}

export type ProposalGroup = {
  accountId: string;
  rows: EffectiveProposalRow[];
  /** Every included row's effect on this account, transfers listed under another account too. */
  net: number;
};

/** Rows by account, the proposal's own account first; a transfer touching it is listed there. */
export function groupProposalRows(rows: readonly EffectiveProposalRow[], defaultAccountId: string): ProposalGroup[] {
  const groups = new Map<string, ProposalGroup>();
  for (const row of rows) {
    const touchesDefault = row.accountId === defaultAccountId || row.counterpartyAccountId === defaultAccountId;
    const accountId = touchesDefault ? defaultAccountId : row.accountId;
    let group = groups.get(accountId);
    if (!group) {
      group = { accountId, rows: [], net: 0 };
      groups.set(accountId, group);
    }
    group.rows.push(row);
  }
  for (const group of groups.values()) {
    group.net = rows.reduce((sum, row) => sum + (row.included ? (signedAmount(row, group.accountId) ?? 0) : 0), 0);
  }
  return [...groups.values()].sort(
    (a, b) => Number(b.accountId === defaultAccountId) - Number(a.accountId === defaultAccountId),
  );
}
