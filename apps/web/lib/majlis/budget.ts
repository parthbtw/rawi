import { costMicroUsd, maxOutputTokens, PROMPT_TOKENS } from "@/lib/majlis/cost";
import { type CallText, linesCallText, questionCallText } from "@/lib/majlis/openai";

// The most a translation call can cost, worked out from exactly the text it
// sends, before it is sent. The server reserves this much of the room's and
// the day's budget, and settles to what the call really cost afterwards.
//
// Input: OpenAI's tokenizers turn at least one byte of text into each
// token, so a text never has more tokens than it has UTF-8 bytes. The bound
// counts the instructions, the input and the answer format as sent, plus
// PROMPT_TOKENS for what OpenAI adds around them.
// Output: the call's max_output_tokens, which OpenAI never goes past.

export type CallBudget = {
  // The call's max_output_tokens.
  maxOutputTokens: number;
  // The most the call can cost, in millionths of a US dollar.
  reserve: number;
};

const encoder = new TextEncoder();

export function inputTokenBound(sent: CallText): number {
  const texts = [sent.instructions, sent.input, JSON.stringify(sent.format)];
  return PROMPT_TOKENS + texts.reduce((sum, text) => sum + encoder.encode(text).length, 0);
}

function codePoints(text: string): number {
  return [...text].length;
}

/** A call translating `lines` into `languages`. */
export function linesBudget(
  model: string,
  lines: readonly string[],
  languages: readonly string[],
): CallBudget {
  const chars = lines.reduce((sum, line) => sum + codePoints(line), 0);
  const output = maxOutputTokens(chars, languages.length);
  const input = inputTokenBound(linesCallText(lines, languages));
  return { maxOutputTokens: output, reserve: costMicroUsd(model, input, output) };
}

/** A call translating a visitor's question into standard Arabic. */
export function questionBudget(model: string, text: string, language: string): CallBudget {
  const output = maxOutputTokens(codePoints(text), 1);
  const input = inputTokenBound(questionCallText(text, language));
  return { maxOutputTokens: output, reserve: costMicroUsd(model, input, output) };
}
