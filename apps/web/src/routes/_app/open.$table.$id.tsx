import { type InAppLinkTarget, waitForInAppLinkTarget } from "@productivity/core/data/in-app-links";
import { isInAppLinkTable } from "@productivity/core/in-app-links";
import { useDb } from "@productivity/core/user-db/db-context";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { openInAppLinkTarget } from "@/lib/use-open-in-app-link";

export const Route = createFileRoute("/_app/open/$table/$id")({
  component: OpenLinkPage,
});

// A browser opening the app for the first time has to sync the row in.
const FIRST_SYNC_TIMEOUT_MS = 10_000;

const PAGE_BY_KIND = {
  note: "/notes",
  task: "/today",
  account: "/finances",
  transaction: "/finances/transactions",
  habit: "/habits",
} as const satisfies Record<InAppLinkTarget["kind"], string>;

/** Where in-app links lead from outside the app or in a new tab: the row's dialog over its page. */
function OpenLinkPage() {
  const { table, id } = Route.useParams();
  const db = useDb();
  const navigate = useNavigate();
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    setMissing(false);
    if (!isInAppLinkTable(table)) {
      setMissing(true);
      return;
    }
    const controller = new AbortController();
    void waitForInAppLinkTarget(
      db.db,
      { table, id },
      { timeoutMs: FIRST_SYNC_TIMEOUT_MS, signal: controller.signal },
    ).then(async (target) => {
      if (controller.signal.aborted) return;
      if (!target) return setMissing(true);
      await navigate({ to: PAGE_BY_KIND[target.kind], replace: true });
      openInAppLinkTarget(target);
    });
    return () => controller.abort();
  }, [db, table, id, navigate]);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      {missing ? (
        <>
          <h1 className="font-medium">This item no longer exists</h1>
          <Link to="/" className="text-primary text-sm underline underline-offset-4">
            Go to the dashboard
          </Link>
        </>
      ) : (
        <Loader2 aria-label="Opening" className="size-5 animate-spin text-muted-foreground" />
      )}
    </div>
  );
}
