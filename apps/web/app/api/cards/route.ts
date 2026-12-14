import { cardHandlers } from "@/lib/voicecard/server";

// Stores a new Voice card once the person has agreed to the consent text,
// and answers with a link for uploading its recording straight to storage.
// See lib/voicecard/README.md.
export async function POST(request: Request): Promise<Response> {
  return cardHandlers().create(request);
}
