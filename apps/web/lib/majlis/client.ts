import type {
  AskResponse,
  BackfillResponse,
  CreateRoomResponse,
  DecideResponse,
  HostAction,
  HostActionResponse,
  HostViewResponse,
  JoinResponse,
  LinesAfterResponse,
  MajlisErrorBody,
  MajlisRoom,
  PrepareResponse,
  RoomResponse,
  SendLinesResponse,
} from "@/lib/majlis/types";

// Calls to the Majlis routes, for the pages and the load test.

export class MajlisApiError extends Error {
  constructor(
    message: string,
    // 0 when the server could not be reached.
    readonly status: number,
    readonly code: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "MajlisApiError";
  }
}

export type OutgoingLine = {
  seq: number;
  ar: string;
  src?: "mic" | "clip";
  start?: number | null;
  end?: number | null;
};

type CallOptions = { body?: unknown; token?: string; signal?: AbortSignal };

export function createMajlisApi(options: { baseUrl?: string; fetchImpl?: typeof fetch } = {}) {
  const base = `${(options.baseUrl ?? "").replace(/\/+$/, "")}/api/majlis`;
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));

  async function call<T>(path: string, { body, token, signal }: CallOptions = {}): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token !== undefined) headers.Authorization = `Bearer ${token}`;
    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        signal,
      });
    } catch {
      throw new MajlisApiError("The server could not be reached.", 0, "network");
    }
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const error = (data as MajlisErrorBody | null)?.error;
      throw new MajlisApiError(
        error?.message ?? `The server answered ${response.status}.`,
        response.status,
        error?.code ?? "unknown",
        error?.retry_after_ms,
      );
    }
    return data as T;
  }

  return {
    createRoom: (body: { title?: string; stage_langs?: string[] } = {}) =>
      call<CreateRoomResponse>("/rooms", { body }),
    join: (body: { code: string; lang: string; reader_id?: string }) =>
      call<JoinResponse>("/join", { body }),
    room: (roomId: string) => call<RoomResponse>(`/rooms/${roomId}`),
    linesAfter: (roomId: string, after: number, limit?: number) =>
      call<LinesAfterResponse>(
        `/rooms/${roomId}/lines?after=${after}${limit === undefined ? "" : `&limit=${limit}`}`,
      ),
    sendLines: (roomId: string, token: string, lines: OutgoingLine[], signal?: AbortSignal) =>
      call<SendLinesResponse>(`/rooms/${roomId}/lines`, { body: { lines }, token, signal }),
    touch: (roomId: string, readerId: string, lang: string) =>
      call<{ room: MajlisRoom }>(`/rooms/${roomId}/readers`, {
        body: { reader_id: readerId, lang },
      }),
    backfill: (roomId: string, readerId: string, lang: string) =>
      call<BackfillResponse>(`/rooms/${roomId}/backfill`, { body: { reader_id: readerId, lang } }),
    prepare: (roomId: string, token: string, lines: string[], langs?: string[]) =>
      call<PrepareResponse>(`/rooms/${roomId}/prepare`, { body: { lines, langs }, token }),
    ask: (roomId: string, readerId: string, lang: string, text: string) =>
      call<AskResponse>(`/rooms/${roomId}/questions`, {
        body: { reader_id: readerId, lang, text },
      }),
    decide: (
      roomId: string,
      token: string,
      questionId: string,
      decision: "approved" | "rejected",
    ) =>
      call<DecideResponse>(`/rooms/${roomId}/questions/${questionId}`, {
        body: { decision },
        token,
      }),
    hostView: (roomId: string, token: string) =>
      call<HostViewResponse>(`/rooms/${roomId}/host`, { token }),
    hostAction: (roomId: string, token: string, action: HostAction) =>
      call<HostActionResponse>(`/rooms/${roomId}/host`, { body: { action }, token }),
  };
}

export type MajlisApi = ReturnType<typeof createMajlisApi>;
