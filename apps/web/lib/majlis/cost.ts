// What a translation call costs, in millionths of a US dollar.
//
// OpenAI prices text in US dollars per million tokens, so one dollar per
// million tokens is one millionth of a dollar per token. Prices are
// Standard processing from OpenAI's pricing page, checked 13 December 2026.
// A model not listed here is priced like a much dearer one, so a changed
// model can only make the caps stricter.

type Price = { input: number; output: number };

// US dollars per million tokens, as OpenAI lists them.
const PRICES: Record<string, Price> = {
  "gpt-6-luna": { input: 0.1, output: 0.5 },
};

const UNKNOWN_MODEL: Price = { input: 2, output: 10 };

// Regional processing adds 10 percent where it applies; keep a margin of
// 10 percent, written in tenths.
const MARGIN_TENTHS = 11;

export function priceOf(model: string): Price {
  return PRICES[model] ?? UNKNOWN_MODEL;
}

// One US dollar per million tokens is one millionth of a dollar per token.
// Worked in whole numbers, so a price is never rounded up by a stray digit.
export function costMicroUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = priceOf(model);
  const perMillionIn = Math.round(price.input * 1_000_000);
  const perMillionOut = Math.round(price.output * 1_000_000);
  const units =
    (Math.max(0, inputTokens) * perMillionIn + Math.max(0, outputTokens) * perMillionOut) *
    MARGIN_TENTHS;
  return Math.ceil(units / 10_000_000);
}

// Tokens are counted only after a call, so the server reserves the most a
// call can cost before it starts (budget.ts). This allowance covers what
// OpenAI adds around the text a call sends: the message framing and the
// answer format as OpenAI renders it.
export const PROMPT_TOKENS = 400;

// The output cap of a call translating `chars` characters into `languages`
// languages. Generous, because a cut answer cannot be used at all.
export function maxOutputTokens(chars: number, languages: number): number {
  return Math.min(16_000, 300 + Math.ceil(chars * Math.max(1, languages) * 2.5));
}

export function microUsdToUsd(micro: number): number {
  return micro / 1_000_000;
}

export function usdToMicroUsd(usd: number): number {
  return Math.round(usd * 1_000_000);
}
