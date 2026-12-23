import { describe, expect, it } from "vitest";
import { inAppLinkPath, parseInAppLink } from "./in-app-links";

const ORIGIN = "https://app.example.com";

describe("parseInAppLink", () => {
  it("reads paths and full URLs on the app's origin", () => {
    expect(parseInAppLink("/open/item/abc", ORIGIN)).toEqual({ table: "item", id: "abc" });
    expect(parseInAppLink(`${ORIGIN}/open/transaction_entry/abc/`, `${ORIGIN}/`)).toEqual({
      table: "transaction_entry",
      id: "abc",
    });
  });

  it("round-trips ids that need escaping", () => {
    const link = { table: "habit", id: "a/b c%" } as const;
    expect(parseInAppLink(inAppLinkPath(link), ORIGIN)).toEqual(link);
  });

  it("leaves every other link alone", () => {
    for (const href of [
      "https://evil.example.com/open/item/abc",
      "//evil.example.com/open/item/abc",
      "/open/memory/abc",
      "/open/item",
      "/open/item/abc/edit",
      "/open/item/%E0%A4%A",
      "/notes",
      "#open/item/abc",
      "mailto:someone@example.com",
      "streamdown:incomplete-link",
    ]) {
      expect(parseInAppLink(href, ORIGIN), href).toBeNull();
    }
  });
});
