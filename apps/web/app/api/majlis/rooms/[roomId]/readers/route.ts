import { majlisHandlers } from "@/lib/majlis/server";

export const maxDuration = 30;

// A phone says it is still reading, or changes its language.
export async function POST(
  request: Request,
  context: RouteContext<"/api/majlis/rooms/[roomId]/readers">,
): Promise<Response> {
  const { roomId } = await context.params;
  return majlisHandlers().touch(request, roomId);
}
