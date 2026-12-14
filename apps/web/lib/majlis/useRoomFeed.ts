"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MajlisApi } from "@/lib/majlis/client";
import { type ArrivalSource, type FeedState, RoomFeed } from "@/lib/majlis/feed";
import { connectRoom } from "@/lib/majlis/realtime";
import type { MajlisLine, MajlisRealtime, MajlisRoomStatus, PublicQuestion } from "@/lib/majlis/types";

export type RoomFeedSetup = {
  api: Pick<MajlisApi, "linesAfter" | "touch" | "backfill" | "room">;
  roomId: string;
  topic: string;
  // Null for the big screen, which is not counted as a phone.
  readerId: string | null;
  lang: string;
  realtime: MajlisRealtime;
  lines: MajlisLine[];
  questions?: PublicQuestion[];
  phones?: number;
  roomStatus?: MajlisRoomStatus;
  onArrival?: (seq: number, source: ArrivalSource, line: MajlisLine) => void;
};

// Keeps a page's view of a room up to date (lib/majlis/feed.ts), questions
// the host chose included, and checks at once when the page comes back to
// the front or the network returns, because a phone's browser pauses pages
// it does not show.
export function useRoomFeed(setup: RoomFeedSetup): {
  state: FeedState;
  setLang: (lang: string) => void;
} {
  const first = useRef(setup);
  const arrival = useRef(setup.onArrival);
  useEffect(() => {
    arrival.current = setup.onArrival;
  });
  const [state, setState] = useState<FeedState>(() => ({
    lines: [...setup.lines].sort((a, b) => a.seq - b.seq),
    live: "connecting",
    roomStatus: setup.roomStatus ?? "open",
    phones: setup.phones ?? 0,
    questions: setup.questions ?? [],
    lang: setup.lang,
    catchingUp: false,
  }));
  // The language picked last, so a feed made again starts in it.
  const lang = useRef(setup.lang);
  const feed = useRef<RoomFeed | null>(null);

  const { roomId, readerId, topic } = setup;
  useEffect(() => {
    const options = first.current;
    const realtime = options.realtime;
    const instance = new RoomFeed({
      api: options.api,
      roomId,
      readerId,
      lang: lang.current,
      lines: options.lines,
      questions: options.questions,
      phones: options.phones,
      roomStatus: options.roomStatus,
      connect: realtime === null ? null : (handlers) => connectRoom(realtime, topic, handlers),
      onChange: setState,
      onArrival: (seq, source, line) => arrival.current?.(seq, source, line),
    });
    feed.current = instance;
    instance.start();
    const wake = () => {
      if (document.visibilityState === "visible") instance.resume();
    };
    const online = () => instance.resume();
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) instance.resume();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", online);
    window.addEventListener("pageshow", shown);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", online);
      window.removeEventListener("pageshow", shown);
      instance.stop();
      if (feed.current === instance) feed.current = null;
    };
  }, [roomId, readerId, topic]);

  const setLang = useCallback((next: string) => {
    lang.current = next;
    void feed.current?.setLang(next);
  }, []);

  return { state, setLang };
}
