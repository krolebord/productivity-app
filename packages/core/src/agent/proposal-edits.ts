import { formatBalance } from "../currency/format";
import { formatShortDate } from "../date-time";
import { groupProposalRows } from "./proposal-groups";
import { parseToolData } from "./tool-messages";
import {
  applyProposalEdits,
  type EffectiveProposalRow,
  KEEP_ANSWER,
  type ProposalFlagOption,
  type ProposalRow,
  type ProposalRowEdit,
  type ProposalRowFields,
  type ProposalSnapshot,
  type ProposalStatus,
  proposalSnapshot,
  rowIsFlagged,
  type TransactionProposal,
  TransactionProposalSchema,
} from "./transaction-proposal";

// The user's work in a proposal card, kept on the device (web: localStorage, mobile: a file).
// Both apps keep a `byProposal` record of these entries and update it through the helpers below.

export const PROPOSAL_TOOL_NAME = "proposeTransactions";

/** Entries untouched for this long are dropped when the store loads. */
export const PROPOSAL_EDITS_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

export type ProposalEntry = {
  rows: Record<string, ProposalRowEdit>;
  status: ProposalStatus;
  updatedAt: number;
  sentAt?: number;
};

export type ProposalEntries = Record<string, ProposalEntry>;

const EMPTY_ENTRY: ProposalEntry = { rows: {}, status: "open", updatedAt: 0 };

export function proposalEntry(byProposal: ProposalEntries, proposalId: string): ProposalEntry {
  return byProposal[proposalId] ?? EMPTY_ENTRY;
}

export function withRowEdit(
  entry: ProposalEntry,
  rowId: string,
  update: (edit: ProposalRowEdit) => ProposalRowEdit,
  now = Date.now(),
): ProposalEntry {
  return { ...entry, rows: { ...entry.rows, [rowId]: update(entry.rows[rowId] ?? { id: rowId }) }, updatedAt: now };
}

export function withStatus(entry: ProposalEntry, status: ProposalStatus, now = Date.now()): ProposalEntry {
  return { ...entry, status, updatedAt: now };
}

export function withSent(entry: ProposalEntry, now = Date.now()): ProposalEntry {
  return { ...entry, sentAt: now };
}

export function pruneProposalEntries(byProposal: ProposalEntries, now = Date.now()): ProposalEntries {
  const cutoff = now - PROPOSAL_EDITS_KEEP_MS;
  return Object.fromEntries(Object.entries(byProposal).filter(([, entry]) => entry.updatedAt > cutoff));
}

export function effectiveRows(proposal: TransactionProposal, entry: ProposalEntry): EffectiveProposalRow[] {
  return applyProposalEdits(proposal, Object.values(entry.rows));
}

function hasUnsentChanges(entry: ProposalEntry) {
  return entry.updatedAt > (entry.sentAt ?? 0);
}

/** The snapshot a message carries: only when the card changed since the last one was sent, or with a new status. */
export function pendingProposalSnapshot(
  proposal: TransactionProposal | null,
  entry: ProposalEntry,
  status?: ProposalStatus,
): ProposalSnapshot | null {
  if (!proposal) return null;
  if (!status && !hasUnsentChanges(entry)) return null;
  return proposalSnapshot(proposal, effectiveRows(proposal, entry), status ?? entry.status);
}

// --- Row edits ---

const FIELD_KEYS = [
  "type",
  "amount",
  "accountId",
  "counterpartyAccountId",
  "counterpartyAmount",
  "title",
  "category",
  "importance",
  "notes",
  "effectiveAt",
] as const satisfies readonly (keyof ProposalRowFields)[];

/** The editable fields of a row, for the transaction editor. */
export function rowFields(row: ProposalRowFields): ProposalRowFields {
  return Object.fromEntries(FIELD_KEYS.map((key) => [key, row[key]])) as ProposalRowFields;
}

export function answeredRowEdit(edit: ProposalRowEdit, option: ProposalFlagOption): ProposalRowEdit {
  return { ...edit, answer: option.label, changes: { ...edit.changes, ...option.changes } };
}

export function revertedRowEdit(edit: ProposalRowEdit): ProposalRowEdit {
  return { id: edit.id, included: edit.included };
}

/** The edit after saving the row in the editor; saving a flagged row unchanged keeps it as proposed. */
export function savedRowEdit(edit: ProposalRowEdit, base: ProposalRow, values: ProposalRowFields): ProposalRowEdit {
  const changes = Object.fromEntries(
    FIELD_KEYS.filter((key) => base[key] !== values[key]).map((key) => [key, values[key]]),
  ) as Partial<ProposalRowFields>;
  return {
    ...edit,
    changes,
    answer: edit.answer ?? (base.flag && Object.keys(changes).length === 0 ? KEEP_ANSWER.label : undefined),
  };
}

/** The next flagged row after `afterId`, wrapping around. */
export function nextFlaggedRow(rows: readonly EffectiveProposalRow[], afterId: string) {
  const start = rows.findIndex((row) => row.id === afterId);
  const ordered = [...rows.slice(start + 1), ...rows.slice(0, Math.max(start, 0))];
  return ordered.find((row) => row.id !== afterId && rowIsFlagged(row));
}

// --- Reading proposals and describing them ---

export function parseProposal(data: string): TransactionProposal | null {
  const parsed = TransactionProposalSchema.safeParse(parseToolData(data));
  return parsed.success ? parsed.data : null;
}

/** The chat's latest proposal; null when its newest proposal call is unreadable. Messages oldest first. */
export function latestProposal(
  messages: readonly { kind: string; toolName: string; toolState: string; data: string }[],
): TransactionProposal | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.kind !== "tool" || message.toolName !== PROPOSAL_TOOL_NAME || message.toolState !== "done") continue;
    return parseProposal(message.data);
  }
  return null;
}

export function transactionCountLabel(count: number) {
  return `${count} ${count === 1 ? "transaction" : "transactions"}`;
}

/** "Dec 14" or "Dec 14 – Dec 15". */
export function proposalDateRange(rows: readonly ProposalRowFields[]) {
  if (rows.length === 0) return "";
  const dates = rows.map((row) => row.effectiveAt);
  const first = formatShortDate(Math.min(...dates));
  const last = formatShortDate(Math.max(...dates));
  return first === last ? first : `${first} – ${last}`;
}

/** The composer bar's line: "3 to Credit Card · net -$21.55", or a count across accounts. */
export function proposalImportSummary(
  rows: readonly EffectiveProposalRow[],
  defaultAccountId: string,
  accounts: readonly { id: string; labelText: string; currency: string }[],
) {
  const count = rows.filter((row) => row.included).length;
  if (count === 0) return "No rows selected";
  const groups = groupProposalRows(rows, defaultAccountId).filter((group) => group.rows.some((row) => row.included));
  if (groups.length !== 1) return `${count} across ${groups.length} accounts`;
  const [single] = groups;
  const account = accounts.find((item) => item.id === single.accountId);
  return [
    `${count} to ${account?.labelText ?? "account"}`,
    account && `net ${formatBalance(single.net, account.currency)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
