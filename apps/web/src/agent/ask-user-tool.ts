import { ASK_USER_TOOL_NAME, AskUserInputSchema, MAX_ASK_USER_QUESTIONS } from "@productivity/core/agent/ask-user";
import { tool } from "ai";
import type { UserDbServer } from "../user-db/user-db-server";

type UserDbStub = DurableObjectStub<UserDbServer>;

const DESCRIPTION = [
  "Ask the user questions with tappable answers. Their picks arrive as their next message.",
  "Ask only when the answer changes what you do and you can't work it out from their data, memories or the conversation; otherwise pick a sensible default and say which.",
  "Do confirm before deleting or rewriting many rows.",
  `Ask everything you need in one call (up to ${MAX_ASK_USER_QUESTIONS} questions) and don't repeat them in your text: the app shows them one at a time above the user's message box. Wait for the reply before acting on the answers.`,
  "Question types:",
  "- choice: your options, single or multi-select, with a free-text answer unless allowOther is false.",
  "- account: one of the user's open accounts. The result lists them with ids, so you can match the name they pick.",
  "- category: a transaction category. Use it rarely: infer the category from the title, similar past transactions and memories, and ask only when that leaves it genuinely unclear.",
].join("\n");

export function createAskUserTools(getStub: () => Promise<UserDbStub>) {
  return {
    [ASK_USER_TOOL_NAME]: tool({
      description: DESCRIPTION,
      inputSchema: AskUserInputSchema,
      execute: async ({ questions }) => {
        const asksAccount = questions.some((question) => question.type === "account");
        const accounts = asksAccount ? await (await getStub()).getOpenAccounts() : undefined;
        return {
          shown: true,
          note: "The user answers in their next message.",
          accounts: accounts?.map((account) => ({
            id: account.id,
            name: account.labelText || "Untitled",
            currency: account.currency,
          })),
        };
      },
    }),
  };
}
