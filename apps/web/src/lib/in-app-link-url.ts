import { type InAppLink, inAppLinkPath } from "@productivity/core/in-app-links";
import { getContext } from "./context";

/** The full URL of an in-app link, for agents outside the app. */
export function inAppLinkUrl(link: InAppLink): string {
  return new URL(inAppLinkPath(link), getContext().VITE_APP_URL).href;
}
