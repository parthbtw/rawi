import { cardHandlers } from "@/lib/voicecard/server";

// Checks the uploaded recording, weaves its pattern, adds English lines and
// makes the card public. Needs the owner's private token.
export async function POST(
  request: Request,
  context: RouteContext<"/api/cards/[id]/publish">,
): Promise<Response> {
  const { id } = await context.params;
  return cardHandlers().publish(request, id);
}
