// Built-in skills ship with the app. Unlike user/assistant skills they are not
// stored in the synced `skill` table — they live here as code, are always active,
// and cannot be edited or deleted. The assistant loads them via a dedicated
// SkillSource (see assistant-agent.ts); the Skills UI renders them read-only.
// Keep this module client-safe: constants only, no server-only imports.

export type BuiltinSkill = {
  /** Stable id used in the skill catalog and activate_skill. */
  id: string;
  name: string;
  /** For the model: when to activate it. */
  whenToUse: string;
  /** For people: a short line shown on the new-chat skill starters. */
  description: string;
  /** Markdown playbook, same shape as a user skill's instructions. */
  instructions: string;
};

// Ids double as Agent Skills names, which allow only lowercase letters, digits and hyphens.
// The "builtin-" prefix never collides with user skill ids, which are UUIDs (hex digits only).
export function isBuiltinSkillId(id: string): boolean {
  return id.startsWith("builtin-");
}

const importTransactions: BuiltinSkill = {
  id: "builtin-import-transactions",
  name: "Import transactions",
  whenToUse:
    "Importing transactions into an account from a source the user provides — a bank statement, CSV/PDF export, screenshot, or pasted list.",
  description: "Add transactions from a bank statement, CSV, PDF or screenshot.",
  instructions: [
    "Import transactions from a source the user provides into one of their accounts, reusing their categories and importance levels and never creating duplicates. Call getDbSchema first. For long sources, use execute: parse and check duplicates in one call and save the mapped rows to a workspace file, then write them in another call once the user confirms.",
    "",
    "## 1. Read the source and pick the account",
    "For each transaction take the date, the original description, the amount and the direction (in or out); note the closing balance if the source shows one. Match the account in `account` (`id`, `labelText`, `currency`) from names, card digits or currency in the source. If it is not certain, list the options and ask; never guess. Accounts with `archivedAt` set are closed: pick one only for transactions from before it was closed, or when the user names it. If the account is some `monobank_account.linkedAccountId`, its transactions already import automatically: say so before going on. For purchases in another currency, use the amount charged in the account's currency; if the source does not show it, ask.",
    "",
    "## 2. Learn the user's vocabulary",
    "- Categories: `SELECT type, category, COUNT(*) AS n FROM transaction_entry WHERE category != '' GROUP BY type, category ORDER BY n DESC`",
    "- Importance: `SELECT category, importance, COUNT(*) AS n FROM transaction_entry WHERE type = 'expense' AND importance IS NOT NULL GROUP BY category, importance`",
    'Reuse the exact strings used for the same type; no near-duplicates ("Grocery" vs "Groceries"). Add a category only when nothing fits, and flag it in the preview.',
    "",
    "## 3. Map each transaction",
    "- `type`: `expense` for money out, `income` for money in; a refund is `income` in the original category. Use `transfer` only for money moving to or from another of the user's accounts in the app, once the user confirms which.",
    "- `accountId`, `accountCurrency`, `amount`: the row's own account, its currency, and the amount in it; negative for expenses and transfers, positive for income.",
    "- Transfers: the row belongs to the sending account, even when importing the receiving one. Set `counterpartyAccountId`, its `counterpartyCurrency`, a positive `counterpartyAmount` received, and an empty `category`. If the sent amount is not known, ask.",
    "- `importance`: for expenses, the level their category usually has; `null` for everything else.",
    "- `title`: a short clean name; keep the raw description in `notes` when it adds information.",
    "- `effectiveAt`, `createdAt`, `updatedAt`: epoch ms. Read source dates in the user's time zone; use 12:00 for date-only rows.",
    "",
    "## 4. Find duplicates",
    "Look for existing rows that could be the same transaction: on the account (`accountId`) and transfers into it (`counterpartyAccountId`). Dates, amounts and titles can all differ between sources (posting delays, holds, fees, conversion), so use judgement rather than exact matches, and match each existing row to at most one source row. Never import over a likely duplicate; let the user decide per row.",
    "",
    "## 5. Preview and confirm",
    "Summarize the count, date range, totals per category, new categories and suspected duplicates, and show the rows with renderTransactions as `inline` items (at most 50, so a sample of longer imports). Write only after the user confirms.",
    "",
    "## 6. Write, check, report",
    "Create the rows with mutateDb `item-created` events on `transaction_entry` (omit ids). Never write `account.balance`; it updates itself. If the source has a closing balance, compare it with `initialBalance` plus the account's `amount`s and incoming `counterpartyAmount`s up to the statement's end, and point out any gap. Report what was imported and skipped, showing up to 50 new rows as renderTransactions `ref` items from `createdIds`.",
  ].join("\n"),
};

export const BUILTIN_SKILLS: readonly BuiltinSkill[] = [importTransactions];

export function findBuiltinSkill(id: string): BuiltinSkill | undefined {
  // Chats from before the rename stored ids like "builtin:import-transactions".
  const current = id.replace(/^builtin:/, "builtin-");
  return BUILTIN_SKILLS.find((skill) => skill.id === current);
}

/** `whenToUse` is the line shown under the name: a user skill's own trigger text, a built-in's `description`. */
export type SkillStarter = { id: string; name: string; whenToUse: string };

/** Skills offered on an empty chat: the user's active ones (most recently used first), then built-ins. */
export function skillStarters(userSkills: readonly SkillStarter[]): SkillStarter[] {
  return [
    ...userSkills,
    ...BUILTIN_SKILLS.map((skill) => ({ id: skill.id, name: skill.name, whenToUse: skill.description })),
  ];
}

/** The composer text a skill starter inserts. */
export function skillStarterPrompt(skill: Pick<SkillStarter, "name">) {
  return `Use the "${skill.name || "Untitled"}" skill.`;
}
