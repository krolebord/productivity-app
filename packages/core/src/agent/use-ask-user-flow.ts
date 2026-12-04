import { useState } from "react";
import {
  type AskUserDraft,
  allowsOther,
  askUserDraftAnswers,
  emptyAskUserDraft,
  formatAskUserAnswers,
  isAskUserQuestionAnswered,
  isFullyAnswered,
  nextAskUserStep,
  type PendingAskUser,
  withAskUserOther,
  withAskUserPick,
} from "./ask-user";

type FlowState = { id: string; draft: AskUserDraft; step: number; sending: boolean; dismissed: boolean };

const initialState = (pending: PendingAskUser): FlowState => ({
  id: pending.id,
  draft: emptyAskUserDraft(pending.input),
  step: 0,
  sending: false,
  dismissed: false,
});

/**
 * The composer-docked questions of the chat's pending askUser call, one at a time. A single pick
 * moves on to the next unanswered question; several questions end on a review step (`step` equal to
 * the question count) with Send. Returns null when nothing is pending or the user dismissed it.
 */
export function useAskUserFlow(pending: PendingAskUser | null, answer: (text: string) => Promise<boolean>) {
  const [stored, setStored] = useState<FlowState | null>(null);
  if (!pending) return null;
  const state = stored?.id === pending.id ? stored : initialState(pending);
  if (state.dismissed) return null;

  const { input } = pending;
  const update = (change: (current: FlowState) => FlowState) =>
    setStored((previous) => change(previous?.id === pending.id ? previous : initialState(pending)));

  const send = (draft: AskUserDraft) => {
    const answers = askUserDraftAnswers(draft);
    if (!isFullyAnswered(input, answers)) return;
    update((current) => ({ ...current, draft, sending: true }));
    void answer(formatAskUserAnswers(input, answers)).then((sent) => {
      if (!sent) update((current) => ({ ...current, sending: false }));
    });
  };

  const answered = (draft: AskUserDraft) => {
    if (input.questions.length === 1) {
      send(draft);
      return;
    }
    update((current) => ({ ...current, draft, step: nextAskUserStep(input, draft, current.step) }));
  };

  const question = input.questions[state.step] ?? null;
  const sends = question === null || input.questions.length === 1;
  const complete = isFullyAnswered(input, askUserDraftAnswers(state.draft));
  const canAdvance = question !== null && isAskUserQuestionAnswered(state.draft, state.step);
  const multi = question?.type === "choice" && question.multiSelect === true;

  return {
    id: pending.id,
    input,
    step: state.step,
    question,
    draft: state.draft,
    sending: state.sending,
    /** The composer edits this question's typed answer; elsewhere (review, no free text) it's read-only. */
    acceptsTyped: question !== null && allowsOther(question),
    typedText: state.draft.others[state.step] ?? "",
    complete,
    /** Whether `next` sends the answers rather than moving to another question. */
    sends,
    canNext: !state.sending && (sends ? complete : canAdvance),
    pick(value: string) {
      if (!question) return;
      if (multi)
        update((current) => ({ ...current, draft: withAskUserPick(input, current.draft, current.step, value) }));
      else answered(withAskUserPick(input, state.draft, state.step, value));
    },
    setTyped(text: string) {
      if (!question) return;
      update((current) => ({ ...current, draft: withAskUserOther(input, current.draft, current.step, text) }));
    },
    /** The single submit action: the next unanswered question, or sending once everything is answered. */
    next() {
      if (sends) send(state.draft);
      else if (canAdvance)
        update((current) => ({ ...current, step: nextAskUserStep(input, current.draft, current.step) }));
    },
    goTo(step: number) {
      update((current) => ({ ...current, step }));
    },
    dismiss() {
      update((current) => ({ ...current, dismissed: true }));
    },
  };
}

export type AskUserFlow = NonNullable<ReturnType<typeof useAskUserFlow>>;
