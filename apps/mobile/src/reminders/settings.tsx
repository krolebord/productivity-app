import * as Notifications from "expo-notifications";
import { useEffect, useState } from "react";
import { Alert, AppState, Linking, Platform } from "react-native";
import { FormRow, FormSection, FormSwitch } from "../components/ui/form";
import { allowed, type ReminderSettings, reminderSettings, saveReminderSettings, setupReminders } from "./schedule";

export function NotificationSettings({ userId }: { userId: string }) {
  const [settings, setSettings] = useState(() => reminderSettings(userId));
  const [blocked, setBlocked] = useState(false);
  const [approximate, setApproximate] = useState(false);

  useEffect(() => {
    async function check() {
      const permission = await Notifications.getPermissionsAsync();
      setBlocked(!allowed(permission));
      if (permission.status === "undetermined") setSettings((current) => ({ ...current, enabled: false }));
      setApproximate(!(await Notifications.getExactAlarmPermissionsAsync()).granted);
    }
    void check();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => sub.remove();
  }, []);

  async function change(key: keyof ReminderSettings, value: boolean) {
    try {
      if (key === "enabled" && value) {
        await setupReminders();
        const permission = await Notifications.requestPermissionsAsync();
        setBlocked(!allowed(permission));
        if (!allowed(permission)) {
          Alert.alert("Notifications are off", "Allow notifications in your device settings to receive reminders.", [
            { text: "Cancel", style: "cancel" },
            { text: "Open settings", onPress: () => void Linking.openSettings() },
          ]);
          return;
        }
      }
      const next = { ...settings, [key]: value };
      saveReminderSettings(userId, next);
      setSettings(next);
    } catch {
      Alert.alert("Couldn’t update reminders", "Please try again.");
    }
  }

  return (
    <FormSection
      title="Notifications"
      footer={
        settings.enabled
          ? blocked
            ? "Notifications are blocked on this device."
            : "The morning summary includes all-day tasks. Habits appear once at the end of their scheduled day, week or month. Calendar events stay silent."
          : "Get local task and habit reminders on this device."
      }
    >
      <FormSwitch
        label="Allow reminders"
        value={settings.enabled}
        onValueChange={(v) => void change("enabled", v)}
        last={!settings.enabled}
      />
      {settings.enabled && (
        <>
          {blocked && <FormRow label="Open notification settings" onPress={() => void Linking.openSettings()} />}
          <FormSwitch label="Timed tasks" value={settings.tasks} onValueChange={(v) => void change("tasks", v)} />
          {Platform.OS === "android" && !blocked && settings.tasks && approximate && (
            <FormRow
              label="Allow exact timing"
              onPress={() => void Notifications.requestExactAlarmPermissionsAsync()}
            />
          )}
          <FormSwitch
            label="Morning summary · 08:00"
            value={settings.morning}
            onValueChange={(v) => void change("morning", v)}
          />
          <FormSwitch
            label="Unfinished habits · 20:00"
            value={settings.habits}
            onValueChange={(v) => void change("habits", v)}
            last
          />
        </>
      )}
    </FormSection>
  );
}
