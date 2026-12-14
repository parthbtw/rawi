"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MajlisApi } from "@/lib/majlis/client";
import { hostRoom, updateHostRoom } from "@/lib/majlis/device";
import { type FinishedLine, HostSender, type SenderState } from "@/lib/majlis/hostSender";
import type { MajlisLine, MajlisRoomStatus, SendLinesResponse } from "@/lib/majlis/types";

// The host page shows the latest lines it sent, at most this many.
export const SENT_SHOWN = 40;

export function mergeSent(current: readonly MajlisLine[], incoming: readonly MajlisLine[]): MajlisLine[] {
  const bySeq = new Map(current.map((line) => [line.seq, line]));
  for (const line of incoming) bySeq.set(line.seq, line);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq).slice(-SENT_SHOWN);
}

/**
 * The host page's sender: lines go to the room in order, at the pace the
 * server asks for. The next line number is kept with the host token, so a
 * reload goes on from it.
 *
 * A sender stops for good once the server refuses a line because the room
 * has ended. When the host opens the room again, a new sender takes its
 * place, and the old one's state goes with it, so one stop starts one new
 * sender.
 */
export function useHostSender(
  api: Pick<MajlisApi, "sendLines">,
  roomId: string,
  token: string,
  roomStatus: MajlisRoomStatus | null,
) {
  const sender = useRef<HostSender | null>(null);
  const [senderState, setSenderState] = useState<SenderState | null>(null);
  const [sent, setSent] = useState<MajlisLine[]>([]);
  const [run, setRun] = useState(0);

  useEffect(() => {
    let lastAnswer: SendLinesResponse | null = null;
    let lastSeq = -1;
    const instance = new HostSender({
      api,
      roomId,
      token,
      nextSeq: hostRoom(roomId)?.nextSeq ?? 0,
      onChange: (state) => {
        setSenderState(state);
        if (state.nextSeq !== lastSeq) {
          lastSeq = state.nextSeq;
          updateHostRoom(roomId, { nextSeq: state.nextSeq });
        }
        if (state.last !== null && state.last !== lastAnswer) {
          lastAnswer = state.last;
          const lines = state.last.lines;
          setSent((current) => mergeSent(current, lines));
        }
      },
    });
    sender.current = instance;
    return () => {
      instance.close();
      if (sender.current === instance) sender.current = null;
    };
  }, [api, roomId, token, run]);

  if (roomStatus === "open" && senderState?.stopped?.code === "ended") {
    setSenderState(null);
    setRun((value) => value + 1);
  }

  const push = useCallback((line: FinishedLine) => {
    sender.current?.push(line);
  }, []);

  return { senderState, sent, push };
}
