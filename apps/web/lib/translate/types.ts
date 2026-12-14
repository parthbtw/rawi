// The shapes of POST /api/translate, shared by the page and the route.

export type TranslateLine = { id: number; text: string };

export type TranslateRequest = { lines: TranslateLine[] };

export type TranslatedLine = { id: number; text_en: string };

export type TranslateResponse = {
  model: string;
  lines: TranslatedLine[];
};

export type TranslateErrorCode =
  | "invalid_request"
  | "request_too_large"
  | "rate_limited"
  // Today's spending cap for everyone is used up, until midnight in the UAE.
  | "daily_limit"
  | "translation_unavailable"
  | "translation_failed";

export type TranslateErrorBody = {
  error: { code: TranslateErrorCode; message: string };
};
