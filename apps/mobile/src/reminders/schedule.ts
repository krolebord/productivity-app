import {
  planReminders,
  type ReminderOptions,
  readReminderInputs,
  type Snooze,
} from "@productivity/core/data/reminders";
import type { UserDbDatabase } from "@productivity/core/user-db/db-context";
import { recordWidgetQueries } from "@productivity/core/widgets/reader";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { readStoredSession } from "../lib/session";

export const PREFIX = "agenda.";
const CHANNEL = "reminders";
const CATEGORY = "taskReminder";
export const COMPLETE = "completeTask";
export const SNOOZE = "snoozeTask";
export type ReminderSettings = ReminderOptions & { enabled: boolean };

export function reminderSettings(userId: string): ReminderSettings {
  const value = SecureStore.getItem(`reminders.${userId}`);
  return value ? JSON.parse(value) : { enabled: false, tasks: true, morning: true, habits: false };
}

const listeners = new Set<() => void>();
export function onReminderSettingsChanged(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function saveReminderSettings(userId: string, value: ReminderSettings) {
  SecureStore.setItem(`reminders.${userId}`, JSON.stringify(value), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  });
  if (!value.enabled) void clearReminders();
  for (const listener of listeners) listener();
}

export function allowed(status: Notifications.NotificationPermissionsStatus) {
  return status.granted || status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

export async function setupReminders() {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: "Reminders",
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  await Notifications.setNotificationCategoryAsync(CATEGORY, [
    { identifier: COMPLETE, buttonTitle: "Complete" },
    { identifier: SNOOZE, buttonTitle: "Snooze 15 min" },
  ]);
}

let pending = Promise.resolve();
function enqueue(run: () => Promise<void>) {
  pending = pending.then(run).catch((error: unknown) => console.warn("Couldn't update reminders", error));
  return pending;
}

export function clearReminders() {
  return enqueue(async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
    await Notifications.dismissAllNotificationsAsync();
    Notifications.clearLastNotificationResponse();
  });
}

export function refreshReminders(db: UserDbDatabase, userId: string, snooze?: Snooze) {
  const settings = reminderSettings(userId);
  const { reader, queries } = recordWidgetQueries(db);
  if (!settings.enabled) return { queries: [], settled: pending };
  const inputs = readReminderInputs(reader, Date.now(), settings);
  const settled = enqueue(async () => {
    if ((await readStoredSession())?.user.userId !== userId) return;
    if (!allowed(await Notifications.getPermissionsAsync())) {
      await Notifications.cancelAllScheduledNotificationsAsync();
      return;
    }
    const exact = (await Notifications.getExactAlarmPermissionsAsync()).granted;
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const previous = new Map(
      scheduled.filter((item) => item.identifier.startsWith(PREFIX)).map((item) => [item.identifier, item]),
    );
    // A snooze lives only in the pending notification. Rebuild it from the task so edits still apply.
    const snoozes = snooze ? [snooze] : [];
    for (const { content } of previous.values()) {
      if (content.data?.userId === userId && Array.isArray(content.data.snoozes)) snoozes.push(...content.data.snoozes);
    }
    const plan = planReminders(inputs, Date.now(), settings, snoozes);
    const wanted = new Set(plan.map(({ at }) => PREFIX + at));
    for (const id of previous.keys()) {
      if (!wanted.has(id)) await Notifications.cancelScheduledNotificationAsync(id);
    }
    for (const { at, title, body, task, snoozes } of plan) {
      const identifier = PREFIX + at;
      const old = previous.get(identifier)?.content;
      const data = { userId, exact, snoozes, taskId: task?.id ?? "", dueAt: task?.dueAt ?? 0 };
      if (
        old?.title === title &&
        old.body === body &&
        old.data?.userId === userId &&
        old.data.exact === exact &&
        old.data.taskId === data.taskId &&
        old.data.dueAt === data.dueAt &&
        JSON.stringify(old.data.snoozes) === JSON.stringify(snoozes)
      )
        continue;
      if (at <= Date.now()) continue;
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: { title, body, data, categoryIdentifier: task ? CATEGORY : undefined, sound: "default" },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
      });
    }
  });
  return { queries: [...queries.values()], settled };
}
