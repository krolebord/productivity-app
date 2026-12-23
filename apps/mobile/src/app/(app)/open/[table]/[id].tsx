import { type InAppLinkTarget, waitForInAppLinkTarget } from "@productivity/core/data/in-app-links";
import { isInAppLinkTable } from "@productivity/core/in-app-links";
import { useDb } from "@productivity/core/user-db/db-context";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { Button } from "../../../../components/ui/button";
import { editorHref } from "../../../../lib/use-open-link";

// The row may have been created elsewhere while the app was closed.
const SYNC_TIMEOUT_MS = 10_000;

/** Where the website's in-app links land when the system opens them here: on to the row's editor. */
export default function OpenLinkScreen() {
  const { table, id } = useLocalSearchParams<{ table: string; id: string }>();
  const db = useDb();
  const router = useRouter();
  const [target, setTarget] = useState<InAppLinkTarget | "missing" | null>(null);

  useEffect(() => {
    setTarget(null);
    if (!isInAppLinkTable(table)) {
      setTarget("missing");
      return;
    }
    const controller = new AbortController();
    void waitForInAppLinkTarget(db.db, { table, id }, { timeoutMs: SYNC_TIMEOUT_MS, signal: controller.signal }).then(
      (found) => {
        if (!controller.signal.aborted) setTarget(found ?? "missing");
      },
    );
    return () => controller.abort();
  }, [db, table, id]);

  if (target === "missing") {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-background px-6">
        <Text className="font-medium text-foreground text-lg">This item no longer exists</Text>
        <Button label="Go to Today" onPress={() => router.dismissTo("/")} />
      </View>
    );
  }
  if (target) return <Redirect href={editorHref(target)} />;
  return (
    <View className="flex-1 items-center justify-center bg-background">
      <ActivityIndicator accessibilityLabel="Opening" colorClassName="accent-muted-foreground" />
    </View>
  );
}
