import { type InAppLinkKind, useInAppLinkKind } from "@productivity/core/data/in-app-links";
import { type InAppLink, parseInAppLink } from "@productivity/core/in-app-links";
import { useMemo, useState } from "react";
import { Image } from "react-native";
import type { EnrichedMarkdownTextProps, MarkdownStyle } from "react-native-enriched-markdown";
import { API_URL } from "./config";

const assetUri = (asset: number) => Image.resolveAssetSource(asset)?.uri;

// Lucide icons in black; pills tint them.
const ICON_URIS: Record<InAppLinkKind, string | undefined> = {
  note: assetUri(require("../../assets/link-icons/note.png")),
  task: assetUri(require("../../assets/link-icons/task.png")),
  account: assetUri(require("../../assets/link-icons/account.png")),
  transaction: assetUri(require("../../assets/link-icons/transaction.png")),
  habit: assetUri(require("../../assets/link-icons/habit.png")),
};

/** A regex for in-app links of any kind, or with `table/` appended, of one. */
export const IN_APP_LINK_PATTERN = `^(${API_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})?/open/`;

/** Shows in-app links as pills with their kind's icon. Items get the note icon; `useTaskLinkPills` corrects tasks. */
export function linkPillVariants(color?: string, backgroundColor?: string): MarkdownStyle["linkVariants"] {
  const variant = (table: InAppLink["table"], kind: InAppLinkKind) => ({
    [`${IN_APP_LINK_PATTERN}${table}/`]: {
      color,
      backgroundColor,
      underline: false,
      pill: {
        iconUri: ICON_URIS[kind],
        iconTintColor: color,
        borderRadius: 6,
        paddingHorizontal: 6,
        paddingVertical: 1,
      },
    },
  });
  return {
    ...variant("item", "note"),
    ...variant("account", "account"),
    ...variant("transaction_entry", "transaction"),
    ...variant("habit", "habit"),
  };
}

type ItemLink = { url: string; link: InAppLink };

/** Notes and tasks share a URL format, so a task's icon is set per link, from what its row is now. */
export function useTaskLinkPills(color?: string): Pick<EnrichedMarkdownTextProps, "onLinksChange" | "linkPillContent"> {
  const [itemLinks, setItemLinks] = useState<ItemLink[]>([]);
  const kindOf = useInAppLinkKind(itemLinks.map(({ link }) => link));
  const linkPillContent = useMemo(
    () =>
      Object.fromEntries(
        itemLinks
          .filter(({ link }) => kindOf(link) === "task")
          .map(({ url }) => [url, { iconUri: ICON_URIS.task, iconTintColor: color }]),
      ),
    [itemLinks, kindOf, color],
  );
  return {
    linkPillContent,
    onLinksChange: (links) => {
      const next = links.flatMap(({ url }) => {
        const link = parseInAppLink(url, API_URL);
        return link?.table === "item" ? [{ url, link }] : [];
      });
      setItemLinks((current) => (current.length === 0 && next.length === 0 ? current : next));
    },
  };
}
