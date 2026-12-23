export const IN_APP_LINK_TABLES = ["item", "account", "transaction_entry", "habit"] as const;

/** A link to a row, written as `/open/<table>/<id>` in markdown and as a page on the web. */
export type InAppLink = { table: (typeof IN_APP_LINK_TABLES)[number]; id: string };

export function isInAppLinkTable(table: string): table is InAppLink["table"] {
  return (IN_APP_LINK_TABLES as readonly string[]).includes(table);
}

export function inAppLinkPath({ table, id }: InAppLink): string {
  return `/open/${table}/${encodeURIComponent(id)}`;
}

/** Reads an in-app link from an href: a path, or a full URL on `appOrigin`. Null for any other link. */
export function parseInAppLink(href: string, appOrigin: string): InAppLink | null {
  try {
    const origin = new URL(appOrigin).origin;
    const url = new URL(href, origin);
    if (url.origin !== origin) return null;
    const match = /^\/open\/([^/]+)\/([^/]+)\/?$/.exec(url.pathname);
    if (!match) return null;
    const [, table, id] = match;
    return isInAppLinkTable(table) ? { table, id: decodeURIComponent(id) } : null;
  } catch {
    return null;
  }
}
