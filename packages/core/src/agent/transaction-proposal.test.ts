import { describe, expect, it } from "vitest";
import {
  type AgentProposalRow,
  applyProposalEdits,
  buildProposal,
  describeProposalSnapshot,
  type ProposalContext,
  proposalModelOutput,
  proposalSnapshot,
  rowIsFlagged,
  type TransactionProposal,
} from "./transaction-proposal";

function context(overrides: Partial<ProposalContext> = {}): ProposalContext {
  let next = 0;
  return {
    accounts: new Map([
      ["uah", { currency: "UAH", labelText: "Mono" }],
      ["sav", { currency: "UAH", labelText: "Savings" }],
      ["eur", { currency: "EUR", labelText: "Wise" }],
    ]),
    categories: new Set(["Groceries", "Salary"]),
    importanceByCategory: new Map([["Groceries", "flexible"]]),
    transactionIds: new Set(["existing-1"]),
    generateId: () => `id-${++next}`,
    ...overrides,
  };
}

const coffee: AgentProposalRow = { type: "expense", amount: 4, title: "Coffee", category: "Cafe", effectiveAt: 1000 };

function build(rows: AgentProposalRow[], ctx = context()): TransactionProposal {
  const result = buildProposal({ title: "Nov", accountId: "uah", rows }, ctx);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.proposal;
}

describe("buildProposal", () => {
  it("fills defaults, infers importance and flags new categories", () => {
    const proposal = build([
      { type: "expense", amount: 10, title: " Silpo ", category: "Groceries", effectiveAt: 1 },
      coffee,
      { type: "income", amount: 100, title: "Pay", category: "Salary", importance: "fixed", effectiveAt: 2 },
    ]);
    expect(proposal.proposalId).toBe("id-1");
    expect(proposal.rows.map((row) => [row.id, row.accountId, row.title, row.importance, row.newCategory])).toEqual([
      ["id-2", "uah", "Silpo", "flexible", false],
      ["id-3", "uah", "Coffee", null, true],
      ["id-4", "uah", "Pay", null, false],
    ]);
  });

  it("starts duplicates and rows sent as skipped unticked", () => {
    const [duplicate, skipped] = build([
      { ...coffee, duplicateOf: "existing-1" },
      { ...coffee, included: false },
    ]).rows;
    expect(duplicate).toMatchObject({ included: false, duplicateOf: "existing-1" });
    expect(skipped.included).toBe(false);
  });

  it("completes same-currency transfers and clears their category", () => {
    const [row] = build([
      {
        type: "transfer",
        amount: 50,
        title: "To savings",
        category: "X",
        counterpartyAccountId: "sav",
        effectiveAt: 1,
      },
    ]).rows;
    expect(row).toMatchObject({ counterpartyAmount: 50, category: "", importance: null });
  });

  it("checks quick answers by the row they lead to and keeps only what they change", () => {
    const flag = {
      note: "What is this?",
      options: [
        { label: "Groceries", changes: { category: "Groceries" } },
        {
          label: "From savings",
          changes: { type: "transfer" as const, accountId: "sav", counterpartyAccountId: "uah" },
        },
        { label: "From Wise", changes: { type: "transfer" as const, accountId: "eur", counterpartyAccountId: "uah" } },
      ],
    };
    const result = buildProposal({ title: "Nov", accountId: "uah", rows: [{ ...coffee, flag }] }, context());
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual([
      'Row 1 ("Coffee"), answer "From Wise": counterpartyAmount is required between EUR and UAH.',
    ]);

    const [row] = build([{ ...coffee, flag: { ...flag, options: flag.options.slice(0, 2) } }]).rows;
    expect(row.flag?.options.map((option) => option.changes)).toEqual([
      { category: "Groceries", importance: "flexible" },
      { type: "transfer", accountId: "sav", counterpartyAccountId: "uah", counterpartyAmount: 4, category: "" },
    ]);
  });

  it("reports every problem at once", () => {
    const result = buildProposal(
      {
        title: "Nov",
        accountId: "uah",
        rows: [
          { ...coffee, accountId: "nope" },
          { type: "transfer", amount: 50, title: "FX", counterpartyAccountId: "eur", effectiveAt: 1 },
          { ...coffee, duplicateOf: "missing" },
        ],
      },
      context(),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual([
      'Row 1 ("Coffee"): no account with id "nope".',
      'Row 2 ("FX"): counterpartyAmount is required between UAH and EUR.',
      'Row 3 ("Coffee"): duplicateOf "missing" is not an existing transaction.',
    ]);
  });
});

describe("edits", () => {
  const flag = { note: "Transfer or payment?", options: [{ label: "Payment", changes: { category: "Gifts" } }] };

  it("clears a flag on an answer or an edit, and keeps skips", () => {
    const proposal = build([
      { ...coffee, flag },
      { ...coffee, flag },
      { ...coffee, flag },
    ]);
    const rows = applyProposalEdits(proposal, [
      { id: "id-2", answer: "Payment", changes: { category: "Gifts" } },
      { id: "id-3", included: false },
    ]);
    expect(rows.map((row) => [row.category, row.flag === null, row.included])).toEqual([
      ["Gifts", true, true],
      ["Cafe", false, false],
      ["Cafe", false, true],
    ]);
    expect(rows.filter(rowIsFlagged).map((row) => row.id)).toEqual(["id-4"]);
  });
});

describe("what the model reads", () => {
  it("returns the validated rows without empty fields", () => {
    const proposal = build([{ ...coffee, duplicateOf: "existing-1" }]);
    expect(proposalModelOutput(proposal)).toEqual({
      proposalId: "id-1",
      shownToUser: true,
      rows: [
        {
          type: "expense",
          amount: 4,
          accountId: "uah",
          title: "Coffee",
          category: "Cafe",
          effectiveAt: 1000,
          included: false,
          duplicateOf: "existing-1",
        },
      ],
    });
  });

  it("describes the card as the user left it", () => {
    const flag = { note: "Which category?", options: [{ label: "Drinks", changes: { category: "Drinks" } }] };
    const proposal = build([
      { ...coffee, flag },
      { ...coffee, title: "Tea", flag },
    ]);
    const rows = applyProposalEdits(proposal, [{ id: "id-2", answer: "Drinks", changes: { category: "Drinks" } }]);

    const [heading, json] = describeProposalSnapshot(proposalSnapshot(proposal, rows, "open")).split("\n");
    expect(heading).toContain("call proposeTransactions again with the full list");
    expect(JSON.parse(json)).toEqual([
      expect.objectContaining({ title: "Coffee", category: "Drinks", answer: "Drinks", included: true }),
      expect.objectContaining({ title: "Tea", category: "Cafe", flag: "Which category?" }),
    ]);
    expect(describeProposalSnapshot(proposalSnapshot(proposal, rows, "approved"))).toContain("Write exactly the rows");
    expect(describeProposalSnapshot(proposalSnapshot(proposal, rows, "dismissed")).split("\n")).toHaveLength(1);
  });
});
