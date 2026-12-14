import { majlisHandlers } from "@/lib/majlis/server";

export const maxDuration = 30;

// What phones and the stage may know about a room, and its approved
// questions.
export async function GET(
  request: Request,
  context: RouteContext<"/api/majlis/rooms/[roomId]">,
): Promise<Response> {
  const { roomId } = await context.params;
  return majlisHandlers().room(request, roomId);
}
