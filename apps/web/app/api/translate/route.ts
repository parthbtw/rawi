import { translateHandler } from "@/lib/translate/server";

// Translates finished caption lines to English. Only text passes through
// here. Audio goes from the browser straight to the speech service.
export async function POST(request: Request): Promise<Response> {
  return translateHandler()(request);
}
