import { majlisHandlers } from "@/lib/majlis/server";

export const maxDuration = 30;

// The host approves or rejects a question. An approved question goes to the
// stage in standard Arabic.
export async function POST(
  request: Request,
  context: RouteContext<"/api/majlis/rooms/[roomId]/questions/[questionId]">,
): Promise<Response> {
  const { roomId, questionId } = await context.params;
  return majlisHandlers().decide(request, roomId, questionId);
}
