import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rememberReturnPath, takeReturnPath } from "./return-path";

describe("return path", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("returns the page once", () => {
    rememberReturnPath("/notes?q=trip");
    expect(takeReturnPath()).toBe("/notes?q=trip");
    expect(takeReturnPath()).toBeNull();
  });

  it("forgets it after a sign-in code would have expired", () => {
    rememberReturnPath("/open/item/a");
    vi.advanceTimersByTime(21 * 60 * 1000);
    expect(takeReturnPath()).toBeNull();
  });

  it("never leads to another site", () => {
    for (const path of ["//evil.example.com", "https://evil.example.com"]) {
      rememberReturnPath(path);
      expect(takeReturnPath(), path).toBeNull();
    }
  });
});
