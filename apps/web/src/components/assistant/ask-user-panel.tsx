import { type AskUserQuestion, askUserDraftAnswers } from "@productivity/core/agent/ask-user";
import type { AskUserFlow } from "@productivity/core/agent/use-ask-user-flow";
import { useAccountChoices } from "@productivity/core/data/accounts";
import { useRecentTransactionCategories } from "@productivity/core/data/transactions";
import { Check, ChevronLeft, ChevronRight, MessageCircleQuestion, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { InputGroupAddon } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";
import { AccountPicker, CategoryPicker } from "../transaction-dialog-pickers";

const RECENT_CATEGORY_COUNT = 6;

/** The pending askUser questions, docked on the composer one at a time. */
export function AskUserPanel({ flow, busy }: { flow: AskUserFlow; busy: boolean }) {
  const count = flow.input.questions.length;
  const review = flow.question === null;
  const enabled = !busy && !flow.sending;
  const picks = flow.draft.picks[flow.step] ?? [];

  return (
    <InputGroupAddon align="block-start" className="cursor-default px-3 pt-2.5">
      <div className="flex w-full min-w-0 flex-col gap-2 border-b pb-2.5 text-left text-foreground">
        <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
          <MessageCircleQuestion className="size-3.5 shrink-0" />
          <span className="truncate font-medium text-foreground">
            {flow.question === null ? "Your answers" : flow.question.header}
          </span>
          {count > 1 && !review && (
            <span className="shrink-0 tabular-nums">
              {flow.step + 1} of {count}
            </span>
          )}
          <div className="-my-1 ml-auto flex shrink-0 items-center">
            {count > 1 && (
              <>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Previous question"
                  disabled={flow.step === 0}
                  onClick={() => flow.goTo(flow.step - 1)}
                >
                  <ChevronLeft />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Next question"
                  disabled={review || (flow.step === count - 1 && !flow.complete)}
                  onClick={() => flow.goTo(flow.step + 1)}
                >
                  <ChevronRight />
                </Button>
              </>
            )}
            <Button variant="ghost" size="icon-xs" aria-label="Dismiss questions" onClick={flow.dismiss}>
              <X />
            </Button>
          </div>
        </div>

        {flow.question === null ? (
          <ReviewList flow={flow} enabled={enabled} />
        ) : (
          <>
            <p className="font-medium text-foreground text-sm">{flow.question.question}</p>
            <div className="max-h-48 overflow-y-auto">
              <QuestionOptions question={flow.question} picks={picks} enabled={enabled} onPick={flow.pick} />
            </div>
          </>
        )}
      </div>
    </InputGroupAddon>
  );
}

function ReviewList({ flow, enabled }: { flow: AskUserFlow; enabled: boolean }) {
  const answers = askUserDraftAnswers(flow.draft);
  return (
    <div className="flex flex-col">
      {flow.input.questions.map((question, index) => (
        <button
          key={index}
          type="button"
          disabled={!enabled}
          onClick={() => flow.goTo(index)}
          className="flex items-baseline gap-2 rounded-md px-1.5 py-1 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring enabled:hover:bg-accent"
        >
          <span className="shrink-0 text-muted-foreground">{question.header}</span>
          <span className="min-w-0 truncate">{(answers[index] ?? []).join(", ")}</span>
        </button>
      ))}
    </div>
  );
}

function QuestionOptions({
  question,
  picks,
  enabled,
  onPick,
}: {
  question: AskUserQuestion;
  picks: readonly string[];
  enabled: boolean;
  onPick: (value: string) => void;
}) {
  if (question.type === "account") return <AccountOptions picks={picks} enabled={enabled} onPick={onPick} />;
  if (question.type === "category") return <CategoryOptions picks={picks} enabled={enabled} onPick={onPick} />;
  return <ChoiceOptions question={question} picks={picks} enabled={enabled} onPick={onPick} />;
}

function Pill({ selected, className, children, ...props }: ComponentProps<"button"> & { selected: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60",
        selected ? "border-primary bg-primary text-primary-foreground" : "bg-background enabled:hover:bg-accent",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

function PillRow({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-1.5">{children}</div>;
}

function ChoiceOptions({
  question,
  picks,
  enabled,
  onPick,
}: {
  question: Extract<AskUserQuestion, { type: "choice" }>;
  picks: readonly string[];
  enabled: boolean;
  onPick: (value: string) => void;
}) {
  const multi = question.multiSelect === true;
  if (question.options.some((option) => option.description)) {
    return (
      <div className="flex flex-col gap-1">
        {question.options.map((option) => {
          const selected = picks.includes(option.label);
          return (
            <button
              key={option.label}
              type="button"
              disabled={!enabled}
              aria-pressed={selected}
              onClick={() => onPick(option.label)}
              className={cn(
                "flex w-full items-start gap-2 rounded-md border bg-background px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60",
                selected ? "border-primary" : "enabled:hover:bg-accent",
              )}
            >
              <SelectionMark selected={selected} multi={multi} />
              <span className="flex min-w-0 flex-col">
                <span className="text-sm">{option.label}</span>
                {option.description && <span className="text-muted-foreground text-xs">{option.description}</span>}
              </span>
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <PillRow>
      {question.options.map((option) => {
        const selected = picks.includes(option.label);
        return (
          <Pill key={option.label} selected={selected} disabled={!enabled} onClick={() => onPick(option.label)}>
            {multi && selected && <Check className="size-3.5" />}
            <span className="truncate">{option.label}</span>
          </Pill>
        );
      })}
    </PillRow>
  );
}

function SelectionMark({ selected, multi }: { selected: boolean; multi: boolean }) {
  return (
    <span
      className={cn(
        "mt-0.5 flex size-4 shrink-0 items-center justify-center border",
        multi ? "rounded-[4px]" : "rounded-full",
        selected ? "border-primary bg-primary text-primary-foreground" : "border-input",
      )}
    >
      {selected && (multi ? <Check className="size-3" /> : <span className="size-1.5 rounded-full bg-current" />)}
    </span>
  );
}

function AccountOptions({
  picks,
  enabled,
  onPick,
}: {
  picks: readonly string[];
  enabled: boolean;
  onPick: (value: string) => void;
}) {
  const accounts = useAccountChoices();
  const picked = accounts.find((account) => accountName(account) === picks[0]);
  return (
    <AccountPicker
      accounts={accounts}
      value={picked?.id ?? ""}
      title="Account"
      onChange={(accountId) => {
        const account = accounts.find((item) => item.id === accountId);
        if (account && enabled) onPick(accountName(account));
      }}
    />
  );
}

const accountName = (account: { labelText: string }) => account.labelText || "Untitled";

function CategoryOptions({
  picks,
  enabled,
  onPick,
}: {
  picks: readonly string[];
  enabled: boolean;
  onPick: (value: string) => void;
}) {
  const categories = useRecentTransactionCategories();
  const recent = categories.slice(0, RECENT_CATEGORY_COUNT);
  const picked = picks[0] ?? "";
  return (
    <PillRow>
      {recent.map((category) => (
        <Pill key={category} selected={picked === category} disabled={!enabled} onClick={() => onPick(category)}>
          <span className="truncate">{category}</span>
        </Pill>
      ))}
      <CategoryPicker
        categories={[...categories].sort((a, b) => a.localeCompare(b))}
        value={recent.includes(picked) ? "" : picked}
        onChange={(category) => {
          if (category && enabled) onPick(category);
        }}
      />
    </PillRow>
  );
}
