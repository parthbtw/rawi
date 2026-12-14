import { majlisHandlers } from "@/lib/majlis/server";

export const maxDuration = 30;

// A visitor sends a question for the host to approve.
export async function POST(
  request: Request,
  context: RouteContext<"/api/majlis/rooms/[roomId]/questions">,
): Promise<Response> {
  const { roomId } = await context.params;
  return majlisHandlers().ask(request, roomId);
}
