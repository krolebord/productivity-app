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
    "Importing transactions into an account from a source the user provides - a bank statement, CSV/PDF export, screenshot, or pasted list.",
  description: "Add transactions from a bank statement, CSV, PDF or screenshot.",
  instructions: [
    "Import transactions from a source the user provides into one of their accounts, reusing their categories and never creating duplicates. The user reviews everything in a proposal card before anything is written, unless they ask you to import without reviewing. Call getDbSchema first.",
    "",
    "## 1. Read the source and pick the account",
    "For each transaction take the date, the original description, the amount and the direction (in or out); note the closing balance if the source shows one. Match the account in `account` (`id`, `labelText`, `currency`) from names, card digits or currency in the source. If it is not certain, list the options and ask; never guess. Accounts with `archivedAt` set are closed: pick one only for transactions from before it was closed, or when the user names it. If the account is some `monobank_account.linkedAccountId`, its transactions already import automatically: say so before going on. For purchases in another currency, use the amount charged in the account's currency; if the source does not show it, ask.",
    "",
    "## 2. Learn the user's vocabulary",
    '`SELECT type, category, COUNT(*) AS n FROM transaction_entry WHERE category != \'\' GROUP BY type, category ORDER BY n DESC`. Reuse the exact strings used for the same type; no near-duplicates ("Grocery" vs "Groceries"). Add a category only when nothing fits. Leave importance out unless you know better: the proposal fills in the level each category usually has.',
    "",
    "## 3. Find duplicates",
    "Look for existing rows that could be the same transaction: on the account (`accountId`) and transfers into it (`counterpartyAccountId`). Dates, amounts and titles can all differ between sources (posting delays, holds, fees, conversion), so use judgement rather than exact matches, and match each existing row to at most one source row. Pass the match as the row's `duplicateOf`; such rows start unticked.",
    "",
    "## 4. Propose",
    "Call proposeTransactions with the rows, at most 30 per card. With more, say how many batches there will be and propose the next batch after you write the approved one; earlier batches are then existing rows for the duplicate check. `type` is `expense` for money out and `income` for money in; a refund is `income` in the original category. Use `transfer` only for money moving between the user's own accounts in the app; it belongs to the sending account, even when importing the receiving one. Dates are epoch ms in the user's time zone, 12:00 for date-only rows. Flag a row only when it needs the user's eye (is this a transfer to their own card? which category?): a short note, with quick answers that apply the changes when there are obvious choices. Flags don't block approval, so keep the row as your best guess. Then reply in one short sentence that doesn't repeat what the card shows (counts, dates, transactions, flags); mention only what it can't, such as new categories you added. Call them transactions, not rows, when talking to the user.",
    "",
    "## 5. Follow the user's lead",
    "When the card changes, their next message carries its rows as they are now, with their edits, skips and answers applied. To change rows, call proposeTransactions again with the full list, starting from those values so their edits stay; keep rows they skipped, with `included: false`. When they approve the card, write exactly the approved rows in one execute call with mutateDb, then re-query the account and check the count and total. After writing, if the source had a closing balance, compare it with `initialBalance` plus the account's `amount`s and incoming `counterpartyAmount`s up to the statement's end, and point out any gap. If they changed how rows are categorized, offer to remember it for next time.",
    "",
    "## Large imports",
    "Decide this right after reading the source. When it has far more rows than a few batches (the full history of a new account, a first import), skip the cards. Pick the approach that suits the source, such as a per-month and per-category summary for the user to check before you write the rows with execute and mutateDb, and agree on it with the user before writing anything.",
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
