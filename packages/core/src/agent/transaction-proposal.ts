import { z } from "zod";
import { IMPORTANCE_TIERS, type ImportanceTier } from "../transactions";

// Transactions the assistant proposes for the user to review, for example from a bank statement.
// proposeTransactions validates them into a TransactionProposal stored with the tool call; the chat
// card renders it and keeps the user's edits on the device. When the card changes, the next message
// carries a snapshot of its current rows. The agent proposes again to change rows, and writes the
// approved rows itself.

export const MAX_PROPOSAL_ROWS = 30;

export const PROPOSAL_TRANSACTION_TYPES = ["expense", "income", "transfer"] as const;
export type ProposalTransactionType = (typeof PROPOSAL_TRANSACTION_TYPES)[number];

export const ProposalRowFieldsSchema = z.object({
  type: z.enum(PROPOSAL_TRANSACTION_TYPES),
  amount: z.number().positive(),
  accountId: z.string().min(1),
  counterpartyAccountId: z.string(),
  counterpartyAmount: z.number().positive().nullable(),
  title: z.string(),
  category: z.string(),
  importance: z.enum(IMPORTANCE_TIERS).nullable(),
  notes: z.string(),
  effectiveAt: z.number().int(),
});
export type ProposalRowFields = z.infer<typeof ProposalRowFieldsSchema>;

export const ProposalRowChangesSchema = ProposalRowFieldsSchema.partial();
export type ProposalRowChanges = z.infer<typeof ProposalRowChangesSchema>;

const FlagOptionSchema = z.object({
  label: z.string().min(1).max(60),
  changes: ProposalRowChangesSchema,
});

export const ProposalFlagSchema = z.object({
  note: z.string().min(1).max(300),
  options: z.array(FlagOptionSchema).max(4).default([]),
});
export type ProposalFlag = z.infer<typeof ProposalFlagSchema>;
export type ProposalFlagOption = ProposalFlag["options"][number];

export const ProposalRowSchema = ProposalRowFieldsSchema.extend({
  id: z.string().min(1),
  included: z.boolean(),
  flag: ProposalFlagSchema.nullable(),
  duplicateOf: z.string().nullable(),
  newCategory: z.boolean(),
});
export type ProposalRow = z.infer<typeof ProposalRowSchema>;

export const TransactionProposalSchema = z.object({
  proposalId: z.string().min(1),
  title: z.string(),
  accountId: z.string(),
  rows: z.array(ProposalRowSchema),
});
export type TransactionProposal = z.infer<typeof TransactionProposalSchema>;

export const ProposalRowEditSchema = z.object({
  id: z.string().min(1),
  included: z.boolean().optional(),
  changes: ProposalRowChangesSchema.optional(),
  answer: z.string().max(60).optional(),
});
export type ProposalRowEdit = z.infer<typeof ProposalRowEditSchema>;

export const PROPOSAL_STATUSES = ["open", "approved", "dismissed"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** A card row as the agent reads it: current values, without the card's bookkeeping. */
export const ProposalSnapshotRowSchema = ProposalRowFieldsSchema.extend({
  included: z.boolean(),
  duplicateOf: z.string().nullable(),
  flag: z.string().nullable().describe("Your flag on the row, while the user hasn't acted on it."),
  answer: z.string().nullable(),
});
export type ProposalSnapshotRow = z.infer<typeof ProposalSnapshotRowSchema>;

/** The card as the user left it, sent with their next message when it changed. */
export const ProposalSnapshotSchema = z.object({
  proposalId: z.string().min(1),
  status: z.enum(PROPOSAL_STATUSES),
  rows: z.array(ProposalSnapshotRowSchema).max(MAX_PROPOSAL_ROWS),
  /** The card version the rows come from; omitted by clients from before cards were synced. */
  updatedAt: z.number().int().optional(),
});
export type ProposalSnapshot = z.infer<typeof ProposalSnapshotSchema>;

// --- Agent tool inputs ---

const agentFlagSchema = ProposalFlagSchema.describe(
  "Only when the row needs the user's eye: a short note (what you're unsure about), optionally with up to 4 quick answers, each with the fields it changes. An answer turning money in into a transfer sets accountId to the sending account and counterpartyAccountId to the receiving one. The row is highlighted and imports as proposed unless the user changes it.",
);

const agentRowShape = {
  type: z
    .enum(PROPOSAL_TRANSACTION_TYPES)
    .describe("expense = money out, income = money in (refunds too), transfer = between the user's own accounts."),
  amount: z
    .number()
    .positive()
    .describe("Positive amount in the row account's currency; for transfers the amount sent."),
  accountId: z
    .string()
    .optional()
    .describe("The row's account (a transfer's sending account). Defaults to the proposal's account."),
  counterpartyAccountId: z.string().optional().describe("Transfers only: the receiving account."),
  counterpartyAmount: z
    .number()
    .positive()
    .optional()
    .describe("Transfers only: positive amount received. Required when the two accounts' currencies differ."),
  title: z.string().describe("Short clean name."),
  category: z.string().optional().describe("An existing category string where one fits. Ignored for transfers."),
  importance: z
    .enum(IMPORTANCE_TIERS)
    .optional()
    .describe("Expenses only. Omit to use the level the category usually has."),
  notes: z.string().optional().describe("The raw source description, when it adds information."),
  effectiveAt: z.number().int().describe("Unix epoch ms in the user's time zone; 12:00 local for date-only rows."),
  flag: agentFlagSchema.optional(),
  included: z
    .boolean()
    .optional()
    .describe("false shows the row unticked, e.g. one the user skipped. Defaults to true, or false with duplicateOf."),
  duplicateOf: z
    .string()
    .optional()
    .describe("Id of an existing transaction_entry this row probably duplicates. The row starts unticked."),
};

export const AgentProposalRowSchema = z.object(agentRowShape);
export type AgentProposalRow = z.infer<typeof AgentProposalRowSchema>;

export const ProposeTransactionsInputSchema = z.object({
  title: z
    .string()
    .describe(
      'Short card heading, e.g. "November statement". Leave out counts, accounts and dates; the card shows them.',
    ),
  accountId: z.string().min(1).describe("The account the source belongs to; the default for every row."),
  rows: z
    .array(AgentProposalRowSchema)
    .min(1)
    .max(MAX_PROPOSAL_ROWS)
    .describe(`At most ${MAX_PROPOSAL_ROWS}; propose a longer source in batches.`),
});
export type ProposeTransactionsInput = z.infer<typeof ProposeTransactionsInputSchema>;

// --- Validation ---

export type ProposalContext = {
  accounts: ReadonlyMap<string, { currency: string; labelText: string }>;
  categories: ReadonlySet<string>;
  importanceByCategory: ReadonlyMap<string, ImportanceTier>;
  transactionIds: ReadonlySet<string>;
  generateId: () => string;
};

type DraftRow = Omit<ProposalRow, "newCategory"> & { counterpartyAmount: number | null };

/** Normalizes a row against the user's data; returns the problems the agent has to fix. */
function finishRow(draft: DraftRow, label: string, context: ProposalContext): { row: ProposalRow; errors: string[] } {
  const errors: string[] = [];
  const row: DraftRow = { ...draft, title: draft.title.trim(), category: draft.category.trim() };

  const account = context.accounts.get(row.accountId);
  if (!account) errors.push(`${label}: no account with id "${row.accountId}".`);
  if (!Number.isFinite(row.amount) || row.amount <= 0) errors.push(`${label}: amount must be greater than 0.`);
  if (!Number.isFinite(row.effectiveAt)) errors.push(`${label}: effectiveAt must be epoch ms.`);

  if (row.type === "transfer") {
    const counterparty = context.accounts.get(row.counterpartyAccountId);
    if (!counterparty) {
      errors.push(`${label}: a transfer needs counterpartyAccountId of another account.`);
    } else if (row.counterpartyAccountId === row.accountId) {
      errors.push(`${label}: a transfer's two accounts must differ.`);
    } else if (row.counterpartyAmount === null) {
      if (account && account.currency === counterparty.currency) row.counterpartyAmount = row.amount;
      else
        errors.push(
          `${label}: counterpartyAmount is required between ${account?.currency} and ${counterparty.currency}.`,
        );
    }
    row.category = "";
    row.importance = null;
  } else {
    row.counterpartyAccountId = "";
    row.counterpartyAmount = null;
    if (row.type === "expense") {
      row.importance ??= context.importanceByCategory.get(row.category) ?? null;
    } else {
      row.importance = null;
    }
  }

  if (row.duplicateOf !== null && !context.transactionIds.has(row.duplicateOf)) {
    errors.push(`${label}: duplicateOf "${row.duplicateOf}" is not an existing transaction.`);
  }

  const finished = { ...row, newCategory: row.category !== "" && !context.categories.has(row.category) };
  if (finished.flag) finished.flag = finishFlag(finished, finished.flag, label, context, errors);
  return { row: finished, errors };
}

const FIELD_KEYS = Object.keys(ProposalRowFieldsSchema.shape) as (keyof ProposalRowFields)[];

/** Checks each quick answer by the row it leads to, and keeps just the fields that answer changes. */
function finishFlag(
  row: ProposalRow,
  flag: ProposalFlag,
  label: string,
  context: ProposalContext,
  errors: string[],
): ProposalFlag {
  const options = flag.options.map((option) => {
    const answered = finishRow(
      {
        ...row,
        importance: option.changes.category === undefined ? row.importance : null,
        ...option.changes,
        flag: null,
      },
      `${label}, answer "${option.label}"`,
      context,
    );
    errors.push(...answered.errors);
    const changes = Object.fromEntries(
      FIELD_KEYS.filter((key) => answered.row[key] !== row[key]).map((key) => [key, answered.row[key]]),
    );
    return { label: option.label, changes };
  });
  return { ...flag, options };
}

function rowLabel(index: number, title: string) {
  return `Row ${index + 1}${title ? ` ("${title}")` : ""}`;
}

function draftFromAgentRow(input: AgentProposalRow, defaultAccountId: string, id: string): DraftRow {
  return {
    id,
    type: input.type,
    amount: input.amount,
    accountId: input.accountId || defaultAccountId,
    counterpartyAccountId: input.counterpartyAccountId ?? "",
    counterpartyAmount: input.counterpartyAmount ?? null,
    title: input.title,
    category: input.category ?? "",
    importance: input.importance ?? null,
    notes: input.notes ?? "",
    effectiveAt: input.effectiveAt,
    flag: input.flag ?? null,
    duplicateOf: input.duplicateOf ?? null,
    included: input.included ?? !input.duplicateOf,
  };
}

export type ProposalBuildResult = { ok: true; proposal: TransactionProposal } | { ok: false; errors: string[] };

function finishProposal(
  base: Omit<TransactionProposal, "rows">,
  drafts: { draft: DraftRow; label: string }[],
  context: ProposalContext,
): ProposalBuildResult {
  if (!context.accounts.has(base.accountId)) {
    return { ok: false, errors: [`No account with id "${base.accountId}".`] };
  }
  if (drafts.length === 0) return { ok: false, errors: ["A proposal needs at least one row."] };
  if (drafts.length > MAX_PROPOSAL_ROWS)
    return {
      ok: false,
      errors: [`At most ${MAX_PROPOSAL_ROWS} rows per proposal; propose the rest as the next batch.`],
    };

  const rows: ProposalRow[] = [];
  const errors: string[] = [];
  for (const { draft, label } of drafts) {
    const result = finishRow(draft, label, context);
    rows.push(result.row);
    errors.push(...result.errors);
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, proposal: { ...base, rows } };
}

export function buildProposal(input: ProposeTransactionsInput, context: ProposalContext): ProposalBuildResult {
  return finishProposal(
    { proposalId: context.generateId(), title: input.title.trim(), accountId: input.accountId },
    input.rows.map((row, index) => ({
      draft: draftFromAgentRow(row, input.accountId, context.generateId()),
      label: rowLabel(index, row.title),
    })),
    context,
  );
}

// --- Edits ---

export type EffectiveProposalRow = ProposalRow & {
  /** The quick answer the user picked for the row's flag, if any. */
  answer: string | null;
  /** The user changed fields of this row. */
  edited: boolean;
};

export function applyRowEdit(row: ProposalRow, edit: ProposalRowEdit | undefined): EffectiveProposalRow {
  if (!edit) return { ...row, answer: null, edited: false };
  const changes = edit.changes ?? {};
  const edited = Object.keys(changes).length > 0;
  const answered = edit.answer !== undefined || edited;
  return {
    ...row,
    ...changes,
    included: edit.included ?? row.included,
    flag: answered ? null : row.flag,
    answer: edit.answer ?? null,
    edited,
  };
}

export function applyProposalEdits(
  proposal: TransactionProposal,
  edits: readonly ProposalRowEdit[],
): EffectiveProposalRow[] {
  const byId = new Map(edits.map((edit) => [edit.id, edit]));
  return proposal.rows.map((row) => applyRowEdit(row, byId.get(row.id)));
}

/** The answer for keeping a flagged row as proposed. */
export const KEEP_ANSWER: ProposalFlagOption = { label: "Kept as proposed", changes: {} };

export function rowIsFlagged(row: EffectiveProposalRow) {
  return row.included && row.flag !== null;
}

export function isMeaningfulEdit(edit: ProposalRowEdit) {
  return edit.included !== undefined || edit.answer !== undefined || Object.keys(edit.changes ?? {}).length > 0;
}

// --- What the agent reads ---

function snapshotRow(row: ProposalRow & { answer?: string | null }): ProposalSnapshotRow {
  return {
    type: row.type,
    amount: row.amount,
    accountId: row.accountId,
    counterpartyAccountId: row.counterpartyAccountId,
    counterpartyAmount: row.counterpartyAmount,
    title: row.title,
    category: row.category,
    importance: row.importance,
    notes: row.notes,
    effectiveAt: row.effectiveAt,
    included: row.included,
    duplicateOf: row.duplicateOf,
    flag: row.flag?.note ?? null,
    answer: row.answer ?? null,
  };
}

export function proposalSnapshot(
  proposal: TransactionProposal,
  rows: readonly EffectiveProposalRow[],
  status: ProposalStatus,
  updatedAt?: number,
): ProposalSnapshot {
  return { proposalId: proposal.proposalId, status, rows: rows.map(snapshotRow), updatedAt };
}

/** Drops empty fields so each row costs the model only what it says. */
function compactRow(row: ProposalSnapshotRow) {
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null && value !== ""));
}

/** What the model reads back from proposeTransactions: the rows exactly as the card shows them. */
export function proposalModelOutput(proposal: TransactionProposal) {
  return { proposalId: proposal.proposalId, shownToUser: true, rows: proposal.rows.map(snapshotRow).map(compactRow) };
}

/** The note the model reads next to each message sent while the chat's latest proposal is open. */
export function openProposalReminder(proposalId: string): string {
  return `Transaction proposal ${proposalId} is still open on its card. If this message tells you to import it, write its rows and then call closeProposal with outcome "imported"; if it tells you to drop it, call closeProposal with outcome "discarded".`;
}

/** The note the model reads next to the user's message when the card changed. */
export function describeProposalSnapshot(snapshot: ProposalSnapshot): string {
  const id = snapshot.proposalId;
  switch (snapshot.status) {
    case "dismissed":
      return `The user dismissed transaction proposal ${id}: don't write it or propose its next batch unless they ask.`;
    case "approved":
      return [
        `The user approved transaction proposal ${id}. Write exactly the rows with "included": true using mutateDb, then confirm what you wrote. The rows:`,
        JSON.stringify(snapshot.rows.map(compactRow)),
      ].join("\n");
    case "open":
      return [
        `Transaction proposal ${id} as the user has left it in the card, with their edits applied. To change rows, call proposeTransactions again with the full list, starting from these values. The rows:`,
        JSON.stringify(snapshot.rows.map(compactRow)),
      ].join("\n");
  }
}
