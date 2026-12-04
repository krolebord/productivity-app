import { APP_CURRENCIES } from "@productivity/core/currency/currencies";
import { formatBalance } from "@productivity/core/currency/format";
import {
  archiveAccount,
  createAccount,
  deleteAccount,
  hasOpenBalance,
  restoreAccount,
  updateAccount,
  useAccount,
  useAccountHasTransactions,
  useLinkedMonobankAccountCount,
} from "@productivity/core/data/accounts";
import { useDashboardSettings } from "@productivity/core/data/dashboard-settings";
import type { AccountRow } from "@productivity/core/transactions";
import { useDb } from "@productivity/core/user-db/db-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Platform, Pressable, Text, View } from "react-native";
import { ActionButton } from "../../../components/action-button";
import { CurrencyField } from "../../../components/currency-field";
import { SheetHeader } from "../../../components/screen-header";
import { EmptyState } from "../../../components/ui/empty-state";
import { FieldError, FormRow, FormSection, FormSwitch } from "../../../components/ui/form";
import { Icon } from "../../../components/ui/icon";
import { Input } from "../../../components/ui/input";
import { KeyboardScreen } from "../../../components/ui/keyboard-screen";
import { parseAmountInput } from "../../../lib/finance";

const LABEL_COLORS = [
  "#8b5cf6",
  "#3b82f6",
  "#06b6d4",
  "#10b981",
  "#f59e0b",
  "#f97316",
  "#ef4444",
  "#ec4899",
  "#09090b",
];

export default function AccountScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isNew = id === "new";
  const account = useAccount(isNew ? null : id);

  if (!isNew && !account) {
    return (
      <View className="flex-1 bg-background">
        <SheetHeader title="Account" onDone={() => router.back()} />
        <EmptyState icon="slash" title="This account no longer exists" />
      </View>
    );
  }
  return <AccountForm account={account} />;
}

function AccountForm({ account }: { account: AccountRow | undefined }) {
  const db = useDb();
  const router = useRouter();
  const { baseCurrency } = useDashboardSettings();
  const hasTransactions = useAccountHasTransactions(account?.id);
  const linkedMonobankCount = useLinkedMonobankAccountCount(account?.id);
  const archived = account?.archivedAt != null;
  const [form, setForm] = useState({
    labelText: account?.labelText ?? "",
    currency: (account?.currency ?? baseCurrency) as string,
    balance: account ? String(account.balance) : "0",
    labelColor: account?.labelColor ?? LABEL_COLORS[0],
    description: account?.description ?? "",
    includeInTotals: !account?.excludeFromDashboard,
  });
  const [opened] = useState(form);
  const [error, setError] = useState<string | null>(null);
  const update = (patch: Partial<typeof form>) => {
    setError(null);
    setForm((current) => ({ ...current, ...patch }));
  };

  const save = () => {
    const balance = parseAmountInput(form.balance);
    if (!form.labelText.trim()) return setError("Name is required.");
    if (!Number.isFinite(balance)) return setError("Balance must be a number.");

    const fields = {
      labelText: form.labelText.trim(),
      currency: form.currency,
      // An untouched field keeps the live balance, so transactions that landed while the editor
      // was open (or synced in) aren't undone by an adjustment back to the stale value.
      balance: account && form.balance === opened.balance ? Number(account.balance) : balance,
      labelColor: form.labelColor,
      description: form.description.trim(),
    };
    // Same for the switch: an untouched one doesn't overwrite a visibility change synced in meanwhile.
    const visibility =
      form.includeInTotals === opened.includeInTotals ? {} : { excludeFromDashboard: !form.includeInTotals };
    if (account) updateAccount(db.db, account, { ...fields, ...visibility });
    else createAccount(db.db, fields);
    router.back();
  };

  const confirmDelete = () => {
    if (!account) return;
    if (hasTransactions) {
      Alert.alert("Account has transactions", "Delete or move its transactions before removing this account.");
      return;
    }
    Alert.alert("Delete account?", undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          deleteAccount(db.db, account.id);
          router.back();
        },
      },
    ]);
  };

  const archive = (options: { zeroBalance?: boolean } = {}) => {
    if (!account) return;
    archiveAccount(db.db, account.id, options);
    router.back();
  };

  const confirmArchive = () => {
    if (!account) return;
    const openBalance = hasOpenBalance(account);
    if (!openBalance && linkedMonobankCount === 0) return archive();

    const message = [
      openBalance
        ? `It still holds ${formatBalance(Number(account.balance), account.currency)}, which keeps counting toward net worth while it is archived. To move the money, record a transfer first, or zero the balance with an adjustment.`
        : null,
      linkedMonobankCount > 0
        ? `${linkedMonobankCount === 1 ? "Its Monobank account" : `Its ${linkedMonobankCount} Monobank accounts`} will be unlinked, so new transactions stop importing into it.`
        : null,
    ]
      .filter(Boolean)
      .join("\n\n");

    Alert.alert(
      "Archive account?",
      message,
      openBalance
        ? [
            { text: "Cancel", style: "cancel" },
            { text: "Archive anyway", onPress: () => archive() },
            { text: "Zero balance and archive", onPress: () => archive({ zeroBalance: true }) },
          ]
        : [
            { text: "Cancel", style: "cancel" },
            { text: "Archive", onPress: () => archive() },
          ],
    );
  };

  return (
    <KeyboardScreen
      header={
        <SheetHeader
          title={account ? "Edit account" : "New account"}
          onCancel={() => router.back()}
          onDone={save}
          doneLabel="Save"
        />
      }
    >
      <FormSection>
        <FormRow label="Name">
          <Input
            value={form.labelText}
            onChangeText={(labelText) => update({ labelText })}
            placeholder="e.g. Checking"
            className="h-10 min-w-40 text-right"
            autoFocus={!account}
          />
        </FormRow>
        <CurrencyField
          value={form.currency}
          currencies={APP_CURRENCIES}
          onChange={(currency) => update({ currency })}
        />
        <FormRow label="Balance" last>
          <Input
            value={form.balance}
            onChangeText={(balance) => update({ balance })}
            // Balances can be negative. iOS's decimal pad has no minus key; Android has no
            // numbers-and-punctuation keyboard (falls back to QWERTY), but its numeric one is signed.
            keyboardType={Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric"}
            className="h-10 min-w-32 text-right"
          />
        </FormRow>
      </FormSection>
      {account && (
        <Text className="-mt-3 px-1 text-muted-foreground text-xs">
          Changing the balance records an adjustment transaction.
        </Text>
      )}
      {account && hasTransactions && form.currency !== account.currency && (
        <Text className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800 text-sm dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          Changing the account currency only affects future transactions. Existing transaction amounts keep their
          original currency.
        </Text>
      )}

      <View className="gap-2">
        <Text className="px-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">Color</Text>
        <View className="flex-row flex-wrap gap-3">
          {LABEL_COLORS.map((color) => (
            <Pressable
              key={color}
              accessibilityRole="radio"
              accessibilityLabel={color}
              accessibilityState={{ checked: form.labelColor === color }}
              onPress={() => update({ labelColor: color })}
              className="size-9 items-center justify-center rounded-full"
              style={{ backgroundColor: color }}
            >
              {form.labelColor === color && <Icon name="check" size={16} colorClassName="accent-white" />}
            </Pressable>
          ))}
        </View>
      </View>

      <FormSection title="Description">
        <Input
          value={form.description}
          onChangeText={(description) => update({ description })}
          placeholder="Optional"
          className="min-h-16 px-4 py-3"
          multiline
        />
      </FormSection>

      {account && (
        <FormSection footer="Hidden accounts are left out of net worth and the period totals.">
          <FormSwitch
            label="Include in totals"
            value={form.includeInTotals}
            onValueChange={(includeInTotals) => update({ includeInTotals })}
            last
          />
        </FormSection>
      )}

      <FieldError message={error} />

      {account && (
        <View className="flex-row gap-3">
          <ActionButton
            icon="archive"
            label={archived ? "Restore" : "Archive"}
            onPress={() => {
              if (!archived) return confirmArchive();
              restoreAccount(db.db, account.id);
              router.back();
            }}
          />
          <ActionButton icon="trash-2" label="Delete" destructive onPress={confirmDelete} />
        </View>
      )}
    </KeyboardScreen>
  );
}
