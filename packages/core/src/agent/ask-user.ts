import { z } from "zod";
import { parseToolData } from "./tool-messages";

// Questions the assistant asks with askUser. The chat docks them on the composer one at a time; the
// user's picks go back as an ordinary user message, so typing a reply instead works the same way.

export const ASK_USER_TOOL_NAME = "askUser";
export const MAX_ASK_USER_QUESTIONS = 5;
const MAX_CHOICE_OPTIONS = 8;

const header = z
  .string()
  .min(1)
  .max(24)
  .describe('A short label for the question, e.g. "Account". It prefixes the answer in the user\'s reply.');
const question = z.string().min(1).describe("The question, as you would ask it in chat.");

const ChoiceQuestionSchema = z.object({
  type: z.literal("choice"),
  header,
  question,
  options: z
    .array(
      z.object({
        label: z.string().min(1).describe("The answer as the user would say it."),
        description: z.string().optional().describe("A short hint under the label."),
      }),
    )
    .min(2)
    .max(MAX_CHOICE_OPTIONS),
  multiSelect: z.boolean().optional().describe("Let the user pick several options."),
  allowOther: z
    .boolean()
    .optional()
    .describe("Offer a free-text answer besides the options. Defaults to true; turn it off for yes/no confirmations."),
});

const AccountQuestionSchema = z.object({
  type: z.literal("account").describe("The user picks one of their open accounts."),
  header,
  question,
});

const CategoryQuestionSchema = z.object({
  type: z.literal("category").describe("The user picks a transaction category or types a new one."),
  header,
  question,
});

const AskUserQuestionSchema = z.discriminatedUnion("type", [
  ChoiceQuestionSchema,
  AccountQuestionSchema,
  CategoryQuestionSchema,
]);
export type AskUserQuestion = z.infer<typeof AskUserQuestionSchema>;
export type ChoiceQuestion = z.infer<typeof ChoiceQuestionSchema>;

export const AskUserInputSchema = z.object({
  questions: z.array(AskUserQuestionSchema).min(1).max(MAX_ASK_USER_QUESTIONS),
});
export type AskUserInput = z.infer<typeof AskUserInputSchema>;

export function parseAskUser(data: string): AskUserInput | null {
  const parsed = AskUserInputSchema.safeParse(parseToolData(data));
  return parsed.success ? parsed.data : null;
}

export function allowsOther(question: AskUserQuestion) {
  return question.type === "choice" && question.allowOther !== false;
}

/** Each question's answer as display labels; an empty list is unanswered. */
export type AskUserAnswers = readonly (readonly string[])[];

export function isFullyAnswered(input: AskUserInput, answers: AskUserAnswers) {
  return input.questions.every((_, index) => (answers[index] ?? []).some((value) => value.trim() !== ""));
}

/** The user message the answers are sent as: the bare answer for one question, "Header: answer" lines otherwise. */
export function formatAskUserAnswers(input: AskUserInput, answers: AskUserAnswers): string {
  const values = input.questions.map((_, index) =>
    (answers[index] ?? [])
      .map((value) => value.trim())
      .filter(Boolean)
      .join(", "),
  );
  if (input.questions.length === 1) return values[0];
  return input.questions.map((q, index) => `${q.header}: ${values[index]}`).join("\n");
}

export type PendingAskUser = { id: string; input: AskUserInput };

/** The latest askUser call no user message has followed yet, oldest-first `messages`. */
export function pendingAskUser(
  messages: readonly { id: string; role: string; kind: string; toolName: string; toolState: string; data: string }[],
): PendingAskUser | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.role === "user") return null;
    if (message.kind === "tool" && message.toolName === ASK_USER_TOOL_NAME && message.toolState === "done") {
      const input = parseAskUser(message.data);
      return input ? { id: message.id, input } : null;
    }
  }
  return null;
}

/** What the transcript shows next to "Asked": the question, or how many and their headers. */
export function askUserLabel(input: AskUserInput) {
  if (input.questions.length === 1) return input.questions[0].question;
  return `${input.questions.length} questions · ${input.questions.map((question) => question.header).join(", ")}`;
}

/** What the user has picked and typed so far, per question. */
export type AskUserDraft = { picks: readonly (readonly string[])[]; others: readonly string[] };

export function emptyAskUserDraft(input: AskUserInput): AskUserDraft {
  return { picks: input.questions.map(() => []), others: input.questions.map(() => "") };
}

function isMultiSelect(question: AskUserQuestion) {
  return question.type === "choice" && question.multiSelect === true;
}

/** Picks an answer: a single-pick question replaces its answer (and drops typed text), a multi-select one toggles it. */
export function withAskUserPick(input: AskUserInput, draft: AskUserDraft, index: number, value: string): AskUserDraft {
  const current = draft.picks[index] ?? [];
  const multi = isMultiSelect(input.questions[index]);
  const next = multi
    ? current.includes(value)
      ? current.filter((pick) => pick !== value)
      : [...current, value]
    : [value];
  return {
    picks: draft.picks.map((picks, i) => (i === index ? next : picks)),
    others: multi ? draft.others : draft.others.map((other, i) => (i === index ? "" : other)),
  };
}

/** Types a free-text answer; on a single-pick question it replaces the picked option. */
export function withAskUserOther(input: AskUserInput, draft: AskUserDraft, index: number, text: string): AskUserDraft {
  const clearsPick = !isMultiSelect(input.questions[index]) && text.trim() !== "";
  return {
    picks: draft.picks.map((picks, i) => (i === index && clearsPick ? [] : picks)),
    others: draft.others.map((other, i) => (i === index ? text : other)),
  };
}

export function askUserDraftAnswers(draft: AskUserDraft): AskUserAnswers {
  return draft.picks.map((picks, index) => {
    const other = (draft.others[index] ?? "").trim();
    return other ? [...picks, other] : picks;
  });
}

export function isAskUserQuestionAnswered(draft: AskUserDraft, index: number) {
  return (askUserDraftAnswers(draft)[index] ?? []).some((value) => value.trim() !== "");
}

/**
 * Where to go once question `from` is answered: the next unanswered question (wrapping around), or
 * `questions.length`, the review step, when all are answered.
 */
export function nextAskUserStep(input: AskUserInput, draft: AskUserDraft, from: number) {
  const count = input.questions.length;
  for (let offset = 1; offset <= count; offset++) {
    const index = (from + offset) % count;
    if (!isAskUserQuestionAnswered(draft, index)) return index;
  }
  return count;
}
