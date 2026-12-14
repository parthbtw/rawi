import { RealtimeClient } from "@supabase/realtime-js";
import {
  EVENT_LINES,
  EVENT_QUESTION,
  EVENT_STATE,
  type LinesEvent,
  type QuestionEvent,
  type StateEvent,
} from "@/lib/majlis/types";

// A page's live connection to its room: the room's private Realtime topic,
// joined with the publishable key. Only the server sends on it.
//
// The client is set up the way supabase-js 2.120.0 sets it up for a visitor
// who has not signed in: the key goes in the connection's apikey parameter
// and is also the access token of the channel join.

export type LiveStatus = "connecting" | "live" | "down";

export type RoomHandlers = {
  onLines: (event: LinesEvent) => void;
  onQuestion?: (event: QuestionEvent) => void;
  onState?: (event: StateEvent) => void;
  onStatus: (status: LiveStatus) => void;
};

export type RoomConnection = { close: () => Promise<void> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isLinesEvent(value: unknown): value is LinesEvent {
  return isRecord(value) && value.v === 1 && Array.isArray(value.lines);
}

export function isQuestionEvent(value: unknown): value is QuestionEvent {
  return isRecord(value) && value.v === 1 && isRecord(value.question);
}

export function isStateEvent(value: unknown): value is StateEvent {
  return (
    isRecord(value) &&
    value.v === 1 &&
    (value.status === "open" || value.status === "ended" || value.status === "deleted")
  );
}

export function realtimeEndpoint(url: string): string {
  return `${url.replace(/\/+$/, "").replace(/^http/, "ws")}/realtime/v1`;
}

export function connectRoom(
  realtime: { url: string; key: string },
  topic: string,
  handlers: RoomHandlers,
): RoomConnection {
  const key = realtime.key;
  const client = new RealtimeClient(realtimeEndpoint(realtime.url), {
    params: { apikey: key },
    accessToken: async () => key,
  });
  const channel = client.channel(topic, { config: { private: true } });
  channel.on("broadcast", { event: EVENT_LINES }, (message) => {
    if (isLinesEvent(message.payload)) handlers.onLines(message.payload);
  });
  channel.on("broadcast", { event: EVENT_QUESTION }, (message) => {
    if (isQuestionEvent(message.payload)) handlers.onQuestion?.(message.payload);
  });
  channel.on("broadcast", { event: EVENT_STATE }, (message) => {
    if (isStateEvent(message.payload)) handlers.onState?.(message.payload);
  });
  handlers.onStatus("connecting");
  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") handlers.onStatus("live");
    else handlers.onStatus("down");
  });
  return {
    async close() {
      await client.removeChannel(channel);
      client.disconnect();
    },
  };
}
