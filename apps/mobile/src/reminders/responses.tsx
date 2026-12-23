import { currentReminderTask } from "@productivity/core/data/reminders";
import { setTaskCompleted } from "@productivity/core/data/tasks";
import { useDb } from "@productivity/core/user-db/db-context";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { markLaunchedForToday } from "../lib/launch-link";
import { COMPLETE, PREFIX, refreshReminders, reminderSettings, SNOOZE } from "./schedule";

export function ReminderResponses({ userId }: { userId: string }) {
  const { db } = useDb();
  const router = useRouter();
  useEffect(() => {
    function respond({ notification, actionIdentifier }: Notifications.NotificationResponse) {
      const { identifier, content } = notification.request;
      if (!identifier.startsWith(PREFIX)) return;
      Notifications.clearLastNotificationResponse();
      const data = content.data;
      if (data?.userId !== userId) return;
      if (actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
        markLaunchedForToday();
        router.navigate({ pathname: "/", params: { reminder: String(Date.now()) } });
        return;
      }
      void Notifications.dismissNotificationAsync(identifier);
      const settings = reminderSettings(userId);
      if (!settings.enabled || !settings.tasks || typeof data.taskId !== "string" || typeof data.dueAt !== "number")
        return;
      const task = { id: data.taskId, dueAt: data.dueAt };
      if (!currentReminderTask(db, task)) return;
      if (actionIdentifier === COMPLETE) setTaskCompleted(db, task.id, true);
      if (actionIdentifier === SNOOZE) refreshReminders(db, userId, { ...task, at: Date.now() + 15 * 60_000 });
    }
    const sub = Notifications.addNotificationResponseReceivedListener(respond);
    const last = Notifications.getLastNotificationResponse();
    if (last) respond(last);
    return () => sub.remove();
  }, [db, router, userId]);
  return null;
}
