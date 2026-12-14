import { majlisHandlers } from "@/lib/majlis/server";

export const maxDuration = 30;

// A phone joins a room by its code and gets the lines said so far.
export async function POST(request: Request): Promise<Response> {
  return majlisHandlers().join(request);
}
