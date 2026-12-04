import { type AskUserQuestion, askUserDraftAnswers } from "@productivity/core/agent/ask-user";
import type { AskUserFlow } from "@productivity/core/agent/use-ask-user-flow";
import { useAccountChoices } from "@productivity/core/data/accounts";
import { useRecentTransactionCategories } from "@productivity/core/data/transactions";
import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { cn } from "../../lib/utils";
import { PickerChip } from "../ui/chip";
import { Icon } from "../ui/icon";
import { IconButton } from "../ui/icon-button";
import { ColorDot, SelectSheet } from "../ui/select-sheet";

const RECENT_CATEGORY_COUNT = 6;
const OPTIONS_MAX_HEIGHT = 220;

/** The pending askUser questions, docked on the composer one at a time. */
export function AskUserPanel({ flow, busy }: { flow: AskUserFlow; busy: boolean }) {
  const count = flow.input.questions.length;
  const enabled = !busy && !flow.sending;
  const question = flow.question;
  const picks = flow.draft.picks[flow.step] ?? [];

  return (
    <View className="mx-4 gap-2 border-border border-b pt-2 pb-2.5">
      <View className="flex-row items-center gap-1.5">
        <Icon name="help-circle" size={14} colorClassName="accent-muted-foreground" />
        <Text numberOfLines={1} className="shrink font-medium text-foreground text-xs">
          {question === null ? "Your answers" : question.header}
        </Text>
        {count > 1 && question !== null && (
          <Text className="shrink-0 text-muted-foreground text-xs tabular-nums">
            {flow.step + 1} of {count}
          </Text>
        )}
        <View className="ml-auto flex-row items-center">
          {count > 1 && (
            <>
              <IconButton
                icon="chevron-left"
                label="Previous question"
                size={18}
                className="size-9"
                iconClassName="accent-muted-foreground"
                disabled={flow.step === 0}
                onPress={() => flow.goTo(flow.step - 1)}
              />
              <IconButton
                icon="chevron-right"
                label="Next question"
                size={18}
                className="size-9"
                iconClassName="accent-muted-foreground"
                disabled={question === null || (flow.step === count - 1 && !flow.complete)}
                onPress={() => flow.goTo(flow.step + 1)}
              />
            </>
          )}
          <IconButton
            icon="x"
            label="Dismiss questions"
            size={18}
            className="size-9"
            iconClassName="accent-muted-foreground"
            onPress={flow.dismiss}
          />
        </View>
      </View>

      {question === null ? (
        <ReviewList flow={flow} enabled={enabled} />
      ) : (
        <>
          <Text className="font-medium text-[15px] text-foreground">{question.question}</Text>
          <ScrollView style={{ maxHeight: OPTIONS_MAX_HEIGHT }} keyboardShouldPersistTaps="handled">
            <QuestionOptions question={question} picks={picks} enabled={enabled} onPick={flow.pick} />
          </ScrollView>
        </>
      )}
    </View>
  );
}

function ReviewList({ flow, enabled }: { flow: AskUserFlow; enabled: boolean }) {
  const answers = askUserDraftAnswers(flow.draft);
  return (
    <View>
      {flow.input.questions.map((question, index) => (
        <Pressable
          key={index}
          accessibilityRole="button"
          disabled={!enabled}
          onPress={() => flow.goTo(index)}
          className="flex-row items-baseline gap-2 rounded-md px-1.5 py-1.5 active:bg-muted"
        >
          <Text className="shrink-0 text-muted-foreground text-sm">{question.header}</Text>
          <Text numberOfLines={1} className="min-w-0 shrink text-foreground text-sm">
            {(answers[index] ?? []).join(", ")}
          </Text>
        </Pressable>
      ))}
    </View>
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

function Pill({
  label,
  selected,
  enabled,
  leading,
  onPress,
}: {
  label: string;
  selected: boolean;
  enabled: boolean;
  leading?: ReactNode;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      className={cn(
        "h-10 max-w-full flex-row items-center gap-1.5 rounded-full border px-3.5 active:opacity-70 disabled:opacity-60",
        selected ? "border-primary bg-primary" : "border-border bg-background",
      )}
    >
      {leading}
      <Text
        numberOfLines={1}
        className={cn("shrink text-[15px]", selected ? "text-primary-foreground" : "text-foreground")}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function PillRow({ children }: { children: ReactNode }) {
  return <View className="flex-row flex-wrap gap-2">{children}</View>;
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
      <View className="gap-1.5">
        {question.options.map((option) => {
          const selected = picks.includes(option.label);
          return (
            <Pressable
              key={option.label}
              accessibilityRole={multi ? "checkbox" : "radio"}
              accessibilityState={{ checked: selected, disabled: !enabled }}
              disabled={!enabled}
              onPress={() => onPick(option.label)}
              className={cn(
                "flex-row items-start gap-2.5 rounded-lg border bg-background px-3 py-2.5 active:opacity-70 disabled:opacity-60",
                selected ? "border-primary" : "border-border",
              )}
            >
              <SelectionMark selected={selected} multi={multi} />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-[15px] text-foreground">{option.label}</Text>
                {option.description ? (
                  <Text className="text-muted-foreground text-xs">{option.description}</Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    );
  }
  return (
    <PillRow>
      {question.options.map((option) => {
        const selected = picks.includes(option.label);
        return (
          <Pill
            key={option.label}
            label={option.label}
            selected={selected}
            enabled={enabled}
            leading={
              multi && selected ? <Icon name="check" size={14} colorClassName="accent-primary-foreground" /> : undefined
            }
            onPress={() => onPick(option.label)}
          />
        );
      })}
    </PillRow>
  );
}

function SelectionMark({ selected, multi }: { selected: boolean; multi: boolean }) {
  return (
    <View
      className={cn(
        "mt-0.5 size-[18px] items-center justify-center border",
        multi ? "rounded-[5px]" : "rounded-full",
        selected ? "border-primary bg-primary" : "border-border",
      )}
    >
      {selected &&
        (multi ? (
          <Icon name="check" size={12} colorClassName="accent-primary-foreground" />
        ) : (
          <View className="size-2 rounded-full bg-primary-foreground" />
        ))}
    </View>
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
  const [pickerOpen, setPickerOpen] = useState(false);
  const picked = accounts.find((account) => accountName(account) === picks[0]);
  return (
    <View className="flex-row">
      <PickerChip
        label={picked ? accountName(picked) : "Account"}
        leading={picked && <ColorDot color={picked.labelColor} />}
        chevron={picked != null}
        empty={!picked}
        onPress={() => setPickerOpen(true)}
      />
      <SelectSheet
        visible={pickerOpen}
        title="Account"
        value={picked?.id ?? ""}
        options={accounts.map((account) => ({
          value: account.id,
          label: accountName(account),
          description: account.currency,
          leading: <ColorDot color={account.labelColor} />,
        }))}
        onClose={() => setPickerOpen(false)}
        onSelect={(accountId) => {
          setPickerOpen(false);
          const account = accounts.find((item) => item.id === accountId);
          if (account && enabled) onPick(accountName(account));
        }}
      />
    </View>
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
  const [pickerOpen, setPickerOpen] = useState(false);
  const recent = categories.slice(0, RECENT_CATEGORY_COUNT);
  const picked = picks[0] ?? "";
  return (
    <PillRow>
      {recent.map((category) => (
        <Pill
          key={category}
          label={category}
          selected={picked === category}
          enabled={enabled}
          onPress={() => onPick(category)}
        />
      ))}
      {picked !== "" && !recent.includes(picked) && (
        <Pill label={picked} selected enabled={enabled} onPress={() => setPickerOpen(true)} />
      )}
      <PickerChip label="Other category" empty onPress={() => setPickerOpen(true)} />
      <SelectSheet
        visible={pickerOpen}
        title="Category"
        value={picked}
        options={[...categories]
          .sort((a, b) => a.localeCompare(b))
          .map((category) => ({ value: category, label: category }))}
        allowCustom
        onClose={() => setPickerOpen(false)}
        onSelect={(category) => {
          setPickerOpen(false);
          if (category && enabled) onPick(category);
        }}
      />
    </PillRow>
  );
}
