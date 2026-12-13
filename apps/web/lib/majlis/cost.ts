// What a translation call costs, in millionths of a US dollar.
//
// OpenAI prices text in US dollars per million tokens, so one dollar per
// million tokens is one millionth of a dollar per token. Prices are
// Standard processing from OpenAI's pricing page, checked 13 December 2026.
// A model not listed here is priced like a much dearer one, so a changed
// model can only make the caps stricter.

type Price = { input: number; output: number };

const PRICES: Record<string, Price> = {
  "gpt-6-luna": { input: 0.1, output: 0.5 },
};

const UNKNOWN_MODEL: Price = { input: 2, output: 10 };

// Regional processing adds 10 percent where it applies; keep a margin.
const MARGIN = 1.1;

export function priceOf(model: string): Price {
  return PRICES[model] ?? UNKNOWN_MODEL;
}

export function costMicroUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = priceOf(model);
  const raw = Math.max(0, inputTokens) * price.input + Math.max(0, outputTokens) * price.output;
  return Math.ceil(raw * MARGIN);
}

// Tokens are counted only after a call, so the server reserves the most a
// call can cost before it starts: the prompt, the lines at one token per
// character (Arabic takes fewer), and the output cap of the call.
export const PROMPT_TOKENS = 400;

export function reserveMicroUsd(model: string, inputChars: number, maxOutputTokens: number): number {
  return costMicroUsd(model, PROMPT_TOKENS + inputChars, maxOutputTokens);
}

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
