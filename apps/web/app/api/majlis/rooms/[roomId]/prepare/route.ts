import { majlisHandlers } from "@/lib/majlis/server";

export const maxDuration = 60;

// The host translates the lines of a recorded clip before playing it.
export async function POST(
  request: Request,
  context: RouteContext<"/api/majlis/rooms/[roomId]/prepare">,
): Promise<Response> {
  const { roomId } = await context.params;
  return majlisHandlers().prepare(request, roomId);
}
