import { majlisHandlers } from "@/lib/majlis/server";

export const maxDuration = 60;

// Earlier lines in a language no phone in the room read before.
export async function POST(
  request: Request,
  context: RouteContext<"/api/majlis/rooms/[roomId]/backfill">,
): Promise<Response> {
  const { roomId } = await context.params;
  return majlisHandlers().backfill(request, roomId);
}
