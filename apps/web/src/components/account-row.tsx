import { formatBalance } from "@productivity/core/currency/format";
import { setAccountExcludedFromDashboard } from "@productivity/core/data/accounts";
import { useDb } from "@productivity/core/user-db/db-context";
import type { AccountItem } from "@productivity/core/user-db/migrations";
import { Link } from "@tanstack/react-router";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type AccountSummary = Pick<
  AccountItem,
  "id" | "archivedAt" | "balance" | "currency" | "excludeFromDashboard" | "labelColor" | "labelText"
>;

export function AccountDot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-2.5 shrink-0 rounded-full", className)}
      style={{ backgroundColor: color }}
    />
  );
}

/** The dashboard include/exclude switch, shared by the account card and the overview list. */
export function AccountVisibilityToggle({
  account,
  className,
  iconClassName,
}: {
  account: Pick<AccountSummary, "id" | "excludeFromDashboard">;
  className?: string;
  iconClassName?: string;
}) {
  const db = useDb();
  const excluded = !!account.excludeFromDashboard;
  const label = excluded ? "Show on dashboard" : "Hide from dashboard";
  const Icon = excluded ? EyeIcon : EyeOffIcon;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            className={cn(
              "shrink-0 rounded-md p-1.5 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground",
              className,
            )}
            onClick={(event) => {
              event.stopPropagation();
              setAccountExcludedFromDashboard(db.db, account.id, !excluded);
            }}
          />
        }
      >
        <Icon className={cn("size-4", iconClassName)} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Compact "name + balance" account line used in list contexts. One link covers
 * the whole row so screen readers hear a single destination, with the
 * visibility toggle as a sibling rather than nested inside it. Archived rows
 * are dimmed and have no toggle.
 */
export function AccountBalanceRow({
  account,
  convertedBalance,
  /** Sits before the link, for chrome that must not be nested inside it (drag handle). */
  leading,
}: {
  account: AccountSummary;
  convertedBalance?: { amount: number; currency: string } | null;
  leading?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "group flex items-center transition-colors hover:bg-muted/40",
        (account.excludeFromDashboard || account.archivedAt != null) && "opacity-50",
      )}
    >
      {leading}
      <Link
        to="/finances/transactions"
        search={{ accountId: account.id }}
        className={cn("flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-2", leading ? "pl-1" : "pl-4")}
      >
        <AccountDot color={account.labelColor} />
        <span className="min-w-0 flex-1 truncate text-sm">{account.labelText || "Untitled"}</span>
        <span className="shrink-0 text-right">
          <span className="block font-medium font-mono text-sm tabular-nums">
            {formatBalance(Number(account.balance), account.currency)}
          </span>
          {convertedBalance ? (
            <span className="block font-mono text-muted-foreground text-xs tabular-nums">
              ≈ {formatBalance(convertedBalance.amount, convertedBalance.currency)}
            </span>
          ) : null}
        </span>
      </Link>
      {account.archivedAt == null ? (
        <AccountVisibilityToggle
          account={account}
          className="mr-2 ml-1 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
        />
      ) : (
        <span className="mr-2 ml-1 w-7 shrink-0" />
      )}
    </div>
  );
}
