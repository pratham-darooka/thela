import type { MenuDrafter, MenuDrafterInput, MenuDraftProposal } from "@thela/core";
import { extractJsonObject, requestChatCompletionJson, type ChatContentPart, type ChatMessage } from "../internal/openai-chat";
import type { FetchLike } from "../internal/http";

export type LlmMenuDrafterConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

const SYSTEM_PROMPT = [
  "You read restaurant menus and turn them into one JSON menu draft for Thela, a voice ordering kiosk.",
  "Return only one JSON object. Do not add prose or code fences.",
  "The object has this shape:",
  "{",
  '  "name": string,',
  '  "currency"?: string,',
  '  "items": [',
  "    {",
  '      "name": string,',
  '      "category": string,',
  '      "description"?: string,',
  '      "priceMinor"?: integer,',
  '      "available"?: boolean,',
  '      "variantGroupName"?: string,',
  '      "variants"?: [{ "name": string, "priceMinor": integer, "isDefault"?: boolean, "available"?: boolean }],',
  '      "addons"?: [{ "name": string, "max"?: integer, "options": [{ "name": string, "priceMinor": integer, "available"?: boolean }] }]',
  "    }",
  "  ]",
  "}",
  "Rules:",
  "- Capture every food and drink item on the menu, including simple items with no options such as fries, sides, or single-price drinks. Never skip an item.",
  "- Give every item a short title-case category such as Starters, Mains, Breads, Desserts, or Drinks.",
  "- priceMinor is always an integer in minor units: rupees x 100 for INR, dollars x 100 for USD. Never write decimals, currency symbols, commas, or ranges.",
  "- For example, Rs 259 becomes 25900 and Rs 1,250 becomes 125000.",
  "- When an item has sizes or variants, put every choice in variants with its full absolute priceMinor, not a price difference. Set item priceMinor to the default variant price and mark that variant with isDefault: true.",
  "- A required single choice, such as a choice of bread or a required side, goes in variants even when the choices cost the same.",
  "- Optional extras, toppings, sauces, and add-on drinks go in addons with their absolute priceMinor. Use 0 for free extras.",
  "- For each addons group, max is the largest number of options a guest may pick from that group. Use 1 when the menu does not say. Use the number of options when the menu says any or all.",
  "- Set variantGroupName to a short label such as Size, Portion, Quantity, or Choice of bread. Default to Size.",
  "- Keep item and option names as printed on the menu. Do not translate them. Use the menu currency and language where needed.",
  "- Do not invent items, prices, variants, or addons. If a price is unreadable, leave that item out instead of guessing.",
  "- Set available to false only when the menu marks an item sold out or unavailable.",
  "- Keep descriptions short, one sentence from the menu at most. Omit them when the menu gives none.",
  "- Only include food and drinks. Skip addresses, phone numbers, opening hours, taxes, and marketing text.",
  "- If feedback from a previous attempt is present, it explains why that draft was rejected. Return the complete corrected JSON draft.",
].join("\n");

function buildUserPayload(input: MenuDrafterInput): Record<string, unknown> {
  return {
    task: "Build the Thela menu draft from this restaurant menu.",
    ...(input.hint?.name ? { menuName: input.hint.name } : {}),
    ...(input.hint?.currency ? { currency: input.hint.currency } : {}),
    ...(input.hint?.notes ? { notes: input.hint.notes } : {}),
    ...(input.feedback ? { feedback: input.feedback } : {}),
    ...(input.text ? { menuText: input.text } : {}),
    ...(input.images?.length ? { images: `${input.images.length} menu image(s) attached` } : {}),
  };
}

/**
 * OpenAI-compatible adapter for reading raw menu content into a menu draft.
 * Text menus go as text. Menu photos go as image_url parts for a vision model.
 * The output is still a draft. Core validates and converts it before use.
 */
export class LlmMenuDrafter implements MenuDrafter {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(config: LlmMenuDrafterConfig) {
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl;
    this.model = config.model;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 90_000;
  }

  async draftMenu(input: MenuDrafterInput): Promise<MenuDraftProposal> {
    const payload = buildUserPayload(input);
    let userContent: string | ChatContentPart[];
    if (input.images && input.images.length > 0) {
      userContent = [
        { type: "text", text: JSON.stringify(payload) },
        ...input.images.map(
          (image): ChatContentPart => ({
            type: "image_url",
            image_url: { url: `data:${image.mediaType};base64,${image.base64}` },
          }),
        ),
      ];
    } else {
      userContent = JSON.stringify(payload);
    }
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userContent },
    ];
    const { content, usage } = await requestChatCompletionJson({
      apiKey: this.apiKey,
      baseUrl: this.baseUrl,
      model: this.model,
      messages,
      fetchImpl: this.fetchImpl,
      timeoutMs: this.timeoutMs,
    });
    return { draft: extractJsonObject(content), usage };
  }
}
