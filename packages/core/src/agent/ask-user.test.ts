import { describe, expect, it } from "vitest";
import {
  ASK_USER_TOOL_NAME,
  type AskUserInput,
  askUserDraftAnswers,
  emptyAskUserDraft,
  formatAskUserAnswers,
  isFullyAnswered,
  nextAskUserStep,
  parseAskUser,
  pendingAskUser,
  withAskUserOther,
  withAskUserPick,
} from "./ask-user";

const account: AskUserInput = { questions: [{ type: "account", header: "Account", question: "Which card?" }] };
const two: AskUserInput = {
  questions: [
    { type: "account", header: "Account", question: "Which card?" },
    {
      type: "choice",
      header: "Split",
      question: "Split it?",
      multiSelect: true,
      options: [{ label: "Food" }, { label: "Drinks" }],
    },
  ],
};

describe("parseAskUser", () => {
  it("accepts valid input and rejects malformed or empty payloads", () => {
    expect(parseAskUser(JSON.stringify(account))).toEqual(account);
    expect(parseAskUser(JSON.stringify({ questions: [] }))).toBeNull();
    expect(parseAskUser(JSON.stringify({ questions: [{ type: "choice", header: "A", question: "?" }] }))).toBeNull();
    expect(parseAskUser("not json")).toBeNull();
  });
});

describe("formatAskUserAnswers", () => {
  it("sends a lone answer bare and several as header lines", () => {
    expect(formatAskUserAnswers(account, [["Monobank"]])).toBe("Monobank");
    expect(formatAskUserAnswers(two, [["Monobank"], ["Food", " Drinks "]])).toBe(
      "Account: Monobank\nSplit: Food, Drinks",
    );
  });
});

describe("isFullyAnswered", () => {
  it("needs a non-blank answer for every question", () => {
    expect(isFullyAnswered(two, [["Monobank"], ["Food"]])).toBe(true);
    expect(isFullyAnswered(two, [["Monobank"], [" "]])).toBe(false);
    expect(isFullyAnswered(two, [["Monobank"]])).toBe(false);
  });
});

describe("pendingAskUser", () => {
  const data = JSON.stringify(account);
  const tool = (id: string) => ({
    id,
    role: "assistant",
    kind: "tool",
    toolName: ASK_USER_TOOL_NAME,
    toolState: "done",
    data,
  });
  const user = (id: string) => ({ id, role: "user", kind: "text", toolName: "", toolState: "", data: "" });

  it("returns the latest call after the last user message", () => {
    expect(pendingAskUser([user("u1"), tool("a"), user("u2"), tool("b"), tool("c")])?.id).toBe("c");
    expect(pendingAskUser([tool("a"), user("u1")])).toBeNull();
    expect(pendingAskUser([user("u1"), { ...tool("a"), toolState: "error" }])).toBeNull();
  });
});

describe("nextAskUserStep", () => {
  it("moves to the next unanswered question, wrapping, then to the review step", () => {
    const three: AskUserInput = { questions: [...two.questions, account.questions[0]] };
    let draft = emptyAskUserDraft(three);
    draft = withAskUserPick(three, draft, 0, "Monobank");
    expect(nextAskUserStep(three, draft, 0)).toBe(1);
    draft = withAskUserPick(three, draft, 2, "Cash");
    expect(nextAskUserStep(three, draft, 2)).toBe(1);
    draft = withAskUserOther(three, draft, 1, "Tips");
    expect(nextAskUserStep(three, draft, 1)).toBe(3);
  });
});

describe("draft", () => {
  it("replaces single picks, toggles multi picks and treats typed text as an answer", () => {
    const input: AskUserInput = {
      questions: [
        { type: "choice", header: "Size", question: "Size?", options: [{ label: "S" }, { label: "M" }] },
        two.questions[1],
      ],
    };
    let draft = emptyAskUserDraft(input);
    draft = withAskUserPick(input, draft, 0, "S");
    draft = withAskUserPick(input, draft, 0, "M");
    draft = withAskUserPick(input, draft, 1, "Food");
    draft = withAskUserPick(input, draft, 1, "Drinks");
    draft = withAskUserPick(input, draft, 1, "Food");
    expect(askUserDraftAnswers(draft)).toEqual([["M"], ["Drinks"]]);

    draft = withAskUserOther(input, draft, 0, "XL");
    draft = withAskUserOther(input, draft, 1, "Tips");
    expect(askUserDraftAnswers(draft)).toEqual([["XL"], ["Drinks", "Tips"]]);

    draft = withAskUserPick(input, draft, 0, "S");
    expect(askUserDraftAnswers(draft)).toEqual([["S"], ["Drinks", "Tips"]]);
  });
});
