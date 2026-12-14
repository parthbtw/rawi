import { cardHandlers } from "@/lib/voicecard/server";

// Reads a published card. Never wakes the speech model.
export async function GET(
  request: Request,
  context: RouteContext<"/api/cards/[id]">,
): Promise<Response> {
  const { id } = await context.params;
  return cardHandlers().read(request, id);
}

// Deletes a card and its recording. Needs the owner's private token.
export async function DELETE(
  request: Request,
  context: RouteContext<"/api/cards/[id]">,
): Promise<Response> {
  const { id } = await context.params;
  return cardHandlers().remove(request, id);
}
