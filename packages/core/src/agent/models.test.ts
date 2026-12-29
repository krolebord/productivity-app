import { describe, expect, it } from "vitest";
import {
  ASSISTANT_MODELS,
  assistantModelProviderRouting,
  DEFAULT_ASSISTANT_MODEL,
  displayedReasoningEffort,
  getAssistantModel,
  isAssistantModelId,
  modelSupportsSelectableReasoning,
  preferredConversationReasoningEffort,
  resolveAssistantModelId,
  resolveSelectableAssistantModelId,
  SELECTABLE_ASSISTANT_MODELS,
  savedAssistantModelChoice,
} from "./models";

describe("default model", () => {
  it("is Muse Ember 1.1 at medium effort", () => {
    expect(DEFAULT_ASSISTANT_MODEL).toBe("meta/muse-ember-1.1");
    expect(displayedReasoningEffort(DEFAULT_ASSISTANT_MODEL, null, null)).toBe("medium");
  });

  it("takes over conversations from the retired Muse Spark 1.3 contributor model", () => {
    expect(resolveAssistantModelId("meta/muse-spark-1.3-contributor")).toBe("meta/muse-ember-1.1");
  });

  it("prefers Google for Muse Ember, with Meta as the backup", () => {
    for (const id of ["meta/muse-ember-1.1", "meta/muse-ember"] as const) {
      expect(assistantModelProviderRouting(id)).toEqual({
        provider: { order: ["google-vertex/global", "meta"], allow_fallbacks: false },
      });
    }
  });

  it("offers DeepSeek V4.1 Flash pinned to its providers", () => {
    const deepseek = SELECTABLE_ASSISTANT_MODELS.find((model) => model.id === "deepseek/deepseek-v4.1-flash-1214");
    expect(deepseek?.providers).toEqual(["fireworks", "crusoe/fp8", "cohere/fp8"]);
    expect(deepseek?.supportedReasoningEfforts).not.toContain("none");
    expect(assistantModelProviderRouting("deepseek/deepseek-v4.1-flash-1214")).toEqual({
      provider: { order: ["fireworks", "crusoe/fp8", "cohere/fp8"], allow_fallbacks: false },
    });
    expect(assistantModelProviderRouting("anthropic/claude-haiku-5.5")).toEqual({});
  });
});

describe("resolveAssistantModelId", () => {
  it("keeps catalog ids", () => {
    expect(resolveAssistantModelId("z-ai/glm-5.3-flash")).toBe("z-ai/glm-5.3-flash");
  });

  it("maps retired aliases onto their catalog model", () => {
    expect(resolveAssistantModelId("stealth/ox-alpha")).toBe("z-ai/glm-5.3-flash");
    expect(getAssistantModel("stealth/ox-alpha")?.label).toBe("GLM 5.3 Flash");
  });

  it("falls back to the default for unknown ids", () => {
    expect(resolveAssistantModelId("nope")).toBe(DEFAULT_ASSISTANT_MODEL);
    expect(resolveAssistantModelId(null)).toBe(DEFAULT_ASSISTANT_MODEL);
  });
});

describe("resolveSelectableAssistantModelId", () => {
  it("keeps selectable ids and replaces hidden ones with the default", () => {
    expect(resolveSelectableAssistantModelId("openai/gpt-6.1-terra")).toBe("openai/gpt-6.1-terra");
    expect(resolveSelectableAssistantModelId("deepseek/deepseek-v4.1-flash")).toBe(DEFAULT_ASSISTANT_MODEL);
    expect(resolveSelectableAssistantModelId("stealth/ox-alpha")).toBe(DEFAULT_ASSISTANT_MODEL);
  });
});

describe("savedAssistantModelChoice", () => {
  it("keeps explicit selectable choices and drops hidden or unknown ids", () => {
    expect(savedAssistantModelChoice("openai/gpt-6.1-terra")).toBe("openai/gpt-6.1-terra");
    expect(savedAssistantModelChoice("meta/muse-ember-1.1")).toBe("meta/muse-ember-1.1");
    expect(savedAssistantModelChoice("deepseek/deepseek-v4.1-flash")).toBeNull();
    expect(savedAssistantModelChoice("nope")).toBeNull();
    expect(savedAssistantModelChoice(null)).toBeNull();
  });

  it("treats a legacy save of the old default as no choice", () => {
    expect(savedAssistantModelChoice("meta/muse-spark-1.3-contributor", true)).toBeNull();
    expect(savedAssistantModelChoice("openai/gpt-6.1-terra", true)).toBe("openai/gpt-6.1-terra");
  });
});

describe("isAssistantModelId", () => {
  it("accepts catalog ids and rejects aliases", () => {
    expect(isAssistantModelId("z-ai/glm-5.3-flash")).toBe(true);
    expect(isAssistantModelId("stealth/ox-alpha")).toBe(false);
  });
});

describe("reasoning effort", () => {
  // GPT-5.6 Luna has a selectable effort with a catalog default of "high".
  const selectable = "openai/gpt-5.6-luna";

  it("sends the preference only for models with a toggle", () => {
    expect(modelSupportsSelectableReasoning(selectable)).toBe(true);
    expect(preferredConversationReasoningEffort(selectable, "low")).toBe("low");
    expect(preferredConversationReasoningEffort(selectable, "bogus")).toBe("high");
    const fixed = ASSISTANT_MODELS.find((model) => !modelSupportsSelectableReasoning(model.id));
    if (fixed) expect(preferredConversationReasoningEffort(fixed.id, "low")).toBeNull();
  });

  it("shows the conversation's own effort over the preference", () => {
    expect(displayedReasoningEffort(selectable, { reasoningEffort: "low" }, "medium")).toBe("low");
    expect(displayedReasoningEffort(selectable, null, "medium")).toBe("medium");
    expect(displayedReasoningEffort(selectable, null, null)).toBe("high");
  });

  it("shows the catalog default for a started conversation without its own effort", () => {
    expect(displayedReasoningEffort(selectable, { reasoningEffort: null }, "low")).toBe("high");
  });
});
