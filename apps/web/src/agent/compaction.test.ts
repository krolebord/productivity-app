import { createCompactFunction } from "agents/sessions";
import type { UIMessage } from "ai";
import { describe, expect, it, vi } from "vitest";

const SCREENSHOT_BYTES = 800 * 1024;

function text(id: string, role: "user" | "assistant", value: string): UIMessage {
  return { id, role, parts: [{ type: "text", text: value }] };
}

function readResult(output: unknown): UIMessage {
  return {
    id: "read",
    role: "assistant",
    parts: [
      {
        type: "tool-read",
        toolCallId: "call-1",
        state: "output-available",
        input: { path: "/uploads/t/00-a" },
        output,
      },
    ],
  };
}

function chatWith(read: UIMessage): UIMessage[] {
  return [
    text("u1", "user", "Import my statement"),
    text("a1", "assistant", "Reading the screenshot."),
    text("u2", "user", "Go ahead"),
    read,
    text("u3", "user", "Does that look right?"),
    text("a3", "assistant", "Yes, 12 transactions."),
    text("u4", "user", "Import them"),
  ];
}

async function summarizedIds(messages: UIMessage[]) {
  const summarize = vi.fn(async () => "summary");
  const result = await createCompactFunction({ summarize, keepRecentTokens: 20_000 })(messages);
  return result ? [result.fromMessageId, result.toMessageId] : null;
}

// The compaction trigger and the recent-tail cut share one token estimate; patches/agents@0.34.0.patch
// weights inline media in tool results as an attachment instead of by its base64 length.
describe("context compaction token estimate", () => {
  it("counts a screenshot read result as an image, keeping it in the recent tail", async () => {
    const screenshot = readResult({
      kind: "image",
      path: "/uploads/t/00-a.png",
      name: "00-a.png",
      mediaType: "image/png",
      sizeBytes: SCREENSHOT_BYTES,
      data: Buffer.alloc(SCREENSHOT_BYTES, 7).toString("base64"),
    });

    expect(await summarizedIds(chatWith(screenshot))).toBeNull();
  });

  it("still summarizes a tool result that is genuinely large", async () => {
    const largeText = readResult({ kind: "text", content: "x ".repeat(SCREENSHOT_BYTES / 2) });

    expect(await summarizedIds(chatWith(largeText))).toEqual(["read", "read"]);
  });
});
