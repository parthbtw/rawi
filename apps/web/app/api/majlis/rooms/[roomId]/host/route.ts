import { majlisHandlers } from "@/lib/majlis/server";

export const maxDuration = 30;

// The host's view of the room: spending and questions.
export async function GET(
  request: Request,
  context: RouteContext<"/api/majlis/rooms/[roomId]/host">,
): Promise<Response> {
  const { roomId } = await context.params;
  return majlisHandlers().hostView(request, roomId);
}

// The host ends, reopens, saves, unsaves or deletes the room.
export async function POST(
  request: Request,
  context: RouteContext<"/api/majlis/rooms/[roomId]/host">,
): Promise<Response> {
  const { roomId } = await context.params;
  return majlisHandlers().hostAction(request, roomId);
}
