"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type MajlisApi, MajlisApiError } from "@/lib/majlis/client";
import type { HostAction, HostViewResponse } from "@/lib/majlis/types";

// The host page's view of its room: spending, phones, languages and the
// questions waiting for a decision. Pending questions are not broadcast,
// so the page asks every few seconds.
export const HOST_REFRESH_MS = 4_000;

export type HostGone = "forbidden" | "not_found" | "deleted";

export function useHostRoom(
  api: Pick<MajlisApi, "hostView" | "hostAction" | "decide">,
  roomId: string,
  token: string,
): {
  view: HostViewResponse | null;
  gone: HostGone | null;
  refresh: () => Promise<void>;
  act: (action: HostAction) => Promise<boolean>;
  decide: (questionId: string, decision: "approved" | "rejected") => Promise<boolean>;
} {
  const [view, setView] = useState<HostViewResponse | null>(null);
  const [gone, setGone] = useState<HostGone | null>(null);
  const stopped = useRef(false);

  const noteFailure = useCallback((error: unknown) => {
    if (!(error instanceof MajlisApiError)) return;
    if (error.status === 401 || error.status === 403) setGone("forbidden");
    else if (error.code === "room_not_found" || error.code === "not_found") setGone("not_found");
  }, []);

  const refresh = useCallback(async () => {
    try {
      const answer = await api.hostView(roomId, token);
      if (!stopped.current) setView(answer);
    } catch (error) {
      if (!stopped.current) noteFailure(error);
    }
  }, [api, roomId, token, noteFailure]);

  useEffect(() => {
    stopped.current = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const loop = async () => {
      await refresh();
      if (!stopped.current) timer = setTimeout(loop, HOST_REFRESH_MS);
    };
    timer = setTimeout(loop, 0);
    return () => {
      stopped.current = true;
      if (timer !== null) clearTimeout(timer);
    };
  }, [refresh]);

  const act = useCallback(
    async (action: HostAction) => {
      try {
        const answer = await api.hostAction(roomId, token, action);
        if (answer.deleted) {
          setGone("deleted");
          return true;
        }
        await refresh();
        return true;
      } catch (error) {
        noteFailure(error);
        return false;
      }
    },
    [api, roomId, token, refresh, noteFailure],
  );

  const decide = useCallback(
    async (questionId: string, decision: "approved" | "rejected") => {
      try {
        const answer = await api.decide(roomId, token, questionId, decision);
        setView((current) =>
          current === null
            ? current
            : {
                ...current,
                questions: current.questions.map((question) =>
                  question.id === questionId ? { ...question, status: answer.question.status } : question,
                ),
              },
        );
        return true;
      } catch (error) {
        noteFailure(error);
        return false;
      }
    },
    [api, roomId, token, noteFailure],
  );

  return { view, gone, refresh, act, decide };
}
