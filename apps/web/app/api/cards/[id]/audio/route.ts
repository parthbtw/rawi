import { cardHandlers } from "@/lib/voicecard/server";

// Sends the browser on to a short lived link to the card's recording.
export async function GET(
  request: Request,
  context: RouteContext<"/api/cards/[id]/audio">,
): Promise<Response> {
  const { id } = await context.params;
  return cardHandlers().audio(request, id);
}
