import { type InAppLinkTarget, waitForInAppLinkTarget } from "@productivity/core/data/in-app-links";
import { parseInAppLink } from "@productivity/core/in-app-links";
import { useDb } from "@productivity/core/user-db/db-context";
import { type Href, useRouter } from "expo-router";
import { Alert, Linking } from "react-native";
import { API_URL } from "./config";

export function editorHref({ kind, id }: InAppLinkTarget): Href {
  return { pathname: `/${kind}/[id]`, params: { id } };
}

/** Opens a markdown link: an in-app one in its row's editor, any other in the system browser. */
export function useOpenLink() {
  const db = useDb();
  const router = useRouter();
  return async (url: string) => {
    const link = parseInAppLink(url, API_URL);
    if (!link) {
      Linking.openURL(url).catch(() => {});
      return;
    }
    const target = await waitForInAppLinkTarget(db.db, link);
    if (target) router.push(editorHref(target));
    else Alert.alert("This item no longer exists");
  };
}
