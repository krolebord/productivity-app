import { type InAppLinkTarget, waitForInAppLinkTarget } from "@productivity/core/data/in-app-links";
import type { InAppLink } from "@productivity/core/in-app-links";
import { useDb } from "@productivity/core/user-db/db-context";
import { useCallback } from "react";
import { toast } from "sonner";
import { useAccountDialogStore } from "@/components/account-dialog";
import { useHabitDialogStore } from "@/components/habit-dialog";
import { useNoteDialogStore } from "@/components/note-dialog";
import { useTaskDialogStore } from "@/components/task-dialog";
import { useTransactionDialogStore } from "@/components/transaction-dialog";

export function openInAppLinkTarget({ kind, id }: InAppLinkTarget) {
  switch (kind) {
    case "note":
      return useNoteDialogStore.getState().open(id);
    case "task":
      return useTaskDialogStore.getState().open(id);
    case "account":
      return useAccountDialogStore.getState().openEdit(id);
    case "transaction":
      return useTransactionDialogStore.getState().openEdit(id);
    case "habit":
      return useHabitDialogStore.getState().openEdit(id);
  }
}

/** Opens a link's row in its dialog over the current page. */
export function useOpenInAppLink() {
  const db = useDb();
  return useCallback(
    async (link: InAppLink) => {
      // The dialogs treat an unknown id as a new draft, so a dead link must not reach them.
      const target = await waitForInAppLinkTarget(db.db, link);
      if (target) openInAppLinkTarget(target);
      else toast.error("This item no longer exists");
    },
    [db],
  );
}
