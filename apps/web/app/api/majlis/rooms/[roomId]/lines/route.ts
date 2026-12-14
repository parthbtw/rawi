import { majlisHandlers } from "@/lib/majlis/server";

export const maxDuration = 30;

// Lines after a position, for phones whose live connection dropped.
export async function GET(
  request: Request,
  context: RouteContext<"/api/majlis/rooms/[roomId]/lines">,
): Promise<Response> {
  const { roomId } = await context.params;
  return majlisHandlers().linesAfter(request, roomId);
}

// The host sends finished lines. The server translates them once into the
// languages in use, stores them and sends them to every phone.
export async function POST(
  request: Request,
  context: RouteContext<"/api/majlis/rooms/[roomId]/lines">,
): Promise<Response> {
  const { roomId } = await context.params;
  return majlisHandlers().sendLines(request, roomId);
}
