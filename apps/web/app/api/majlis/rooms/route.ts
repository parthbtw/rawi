import { majlisHandlers } from "@/lib/majlis/server";

export const maxDuration = 30;

// Starts a Majlis room: a 6 digit code for visitors and a token for the host.
export async function POST(request: Request): Promise<Response> {
  return majlisHandlers().createRoom(request);
}
