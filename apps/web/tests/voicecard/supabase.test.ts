// @vitest-environment node
import { describe, expect, it } from "vitest";
import { type CardLine } from "@/lib/voicecard/types";
import { CARDS_FULL_CODE, type NewCardRow, createCardStore } from "@/lib/voicecard/store";
import { parseWav } from "@/lib/voicecard/wav";
import { SupabaseError, createSupabase, type Params, type Supabase } from "@/lib/voicecard/supabase";
import { prerenderEnded } from "./prerender";

const BASE = "https://project.supabase.test";
const SECRET = "sb_secret_test_only_not_a_real_key";

type Call = { url: string; init: RequestInit };

// A stand-in for fetch that records each call and answers from a queue.
function fakeFetch(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    const answer = answers.shift();
    if (answer === undefined) throw new Error("no answer left");
    if (answer instanceof Error) throw answer;
    return answer;
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function client(...answers: (Response | Error)[]) {
  const fake = fakeFetch(...answers);
  // A trailing slash on the project URL is fine.
  const supabase = createSupabase({ url: `${BASE}/`, secretKey: SECRET, fetchImpl: fake.fetchImpl });
  return { supabase, calls: fake.calls };
}

function headersOf(call: Call): Record<string, string> {
  return Object.fromEntries(new Headers(call.init.headers).entries());
}

async function failureOf(promise: Promise<unknown>): Promise<SupabaseError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(SupabaseError);
    return error as SupabaseError;
  }
  throw new Error("expected a failure");
}

describe("Supabase client", () => {
  it("sends the secret key on apikey only, names itself and never caches", async () => {
    const { supabase, calls } = client(json([{ id: "a" }]));
    const rows = await supabase.select<{ id: string }>("voice_cards", {
      select: "id,status",
      id: "eq.a",
    });
    expect(rows).toEqual([{ id: "a" }]);
    expect(calls[0].url).toBe(`${BASE}/rest/v1/voice_cards?select=id%2Cstatus&id=eq.a`);
    const headers = headersOf(calls[0]);
    expect(headers.apikey).toBe(SECRET);
    expect(headers.authorization).toBeUndefined();
    expect(headers["user-agent"]).toBe("rawi-web-server");
    expect(calls[0].init.cache).toBe("no-store");
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it("counts rows from the Content-Range header", async () => {
    const { supabase, calls } = client(
      json([], 200, { "content-range": "*/42" }),
      json([], 206, { "content-range": "0-0/7" }),
      json([], 200),
    );
    expect(await supabase.count("voice_cards", { select: "id" })).toBe(42);
    expect(calls[0].url).toBe(`${BASE}/rest/v1/voice_cards?select=id&limit=0`);
    expect(headersOf(calls[0]).prefer).toBe("count=exact");
    expect(await supabase.count("voice_cards", { select: "id" })).toBe(7);
    expect((await failureOf(supabase.count("voice_cards", {}))).status).toBe(502);
  });

  it("adds, changes and deletes rows with the right methods and Prefer headers", async () => {
    const { supabase, calls } = client(
      new Response(null, { status: 201 }),
      json([{ id: "a", status: "published" }]),
      json([{ id: "a" }]),
    );
    await supabase.insert("voice_cards", { id: "a" });
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].url).toBe(`${BASE}/rest/v1/voice_cards?`);
    expect(headersOf(calls[0]).prefer).toBe("return=minimal");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ id: "a" });

    const changed = await supabase.update("voice_cards", { id: "eq.a" }, { status: "published" });
    expect(changed).toEqual([{ id: "a", status: "published" }]);
    expect(calls[1].init.method).toBe("PATCH");
    expect(headersOf(calls[1]).prefer).toBe("return=representation");

    expect(await supabase.remove("voice_cards", { id: "eq.a" })).toEqual([{ id: "a" }]);
    expect(calls[2].init.method).toBe("DELETE");
  });

  it("keeps only the error code of a failure, never the values in its message", async () => {
    const { supabase } = client(
      json(
        {
          code: "23505",
          message: "duplicate key value violates unique constraint",
          details: "Key (owner_token_hash)=(deadbeef) already exists.",
        },
        409,
      ),
    );
    const error = await failureOf(supabase.insert("voice_cards", { id: "a" }));
    expect(error.status).toBe(409);
    expect(error.code).toBe("23505");
    expect(error.message).toContain("23505");
    expect(error.message).not.toContain("deadbeef");
    expect(error.message).not.toContain(SECRET);
  });

  it("reports a network failure without the address or the key", async () => {
    const { supabase } = client(new TypeError(`fetch failed for ${BASE} with ${SECRET}`));
    const error = await failureOf(supabase.select("voice_cards", {}));
    expect(error.status).toBe(0);
    expect(error.code).toBeNull();
    expect(error.message).not.toContain(SECRET);
    expect(error.message).not.toContain(BASE);
  });

  it("gives Next.js back its own error when it ends a prerender, as it is", async () => {
    const ended = await prerenderEnded();
    const { supabase } = client(ended);
    await expect(supabase.select("voice_cards", {})).rejects.toBe(ended);
  });

  it("refuses table names and storage paths that could leave their place", async () => {
    const { supabase, calls } = client();
    await failureOf(supabase.select("voice_cards?select=*", {}));
    await failureOf(supabase.signUpload("voice-cards", "../other/file.wav"));
    await failureOf(supabase.signUpload("voice-cards", "cards/../../audio/x.wav"));
    await failureOf(supabase.signUpload("voice-cards", "cards/./a.wav"));
    await failureOf(supabase.signUpload("voice-cards", ""));
    await failureOf(supabase.signUpload("voice-cards/..", "cards/a.wav"));
    await failureOf(supabase.signDownload("voice-cards", "cards//a.wav", 60));
    await failureOf(supabase.download("voice-cards", "/cards/a.wav", 10));
    await failureOf(supabase.removeObjects("voice-cards", ["cards/a.wav", "cards/b.wav?x"]));
    expect(calls).toHaveLength(0);
  });

  it("makes signed upload and download links on the project's storage address", async () => {
    const { supabase, calls } = client(
      json({ url: "/object/upload/sign/voice-cards/cards/a.wav?token=up" }),
      json({ signedURL: "/object/sign/voice-cards/cards/a.wav?token=down" }),
      json({ url: "/object/upload/sign/voice-cards/cards/a.wav" }),
    );
    expect(await supabase.signUpload("voice-cards", "cards/a.wav")).toBe(
      `${BASE}/storage/v1/object/upload/sign/voice-cards/cards/a.wav?token=up`,
    );
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].url).toBe(`${BASE}/storage/v1/object/upload/sign/voice-cards/cards/a.wav`);

    expect(await supabase.signDownload("voice-cards", "cards/a.wav", 3600)).toBe(
      `${BASE}/storage/v1/object/sign/voice-cards/cards/a.wav?token=down`,
    );
    expect(calls[1].url).toBe(`${BASE}/storage/v1/object/sign/voice-cards/cards/a.wav`);
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ expiresIn: 3600 });

    expect((await failureOf(supabase.signUpload("voice-cards", "cards/a.wav"))).status).toBe(502);
  });

  it("downloads a file, reads a missing one as null and stops at the size limit", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const streamed = (size: number) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(size));
            controller.enqueue(new Uint8Array(size));
            controller.close();
          },
        }),
        { status: 200 },
      );
    const { supabase, calls } = client(
      new Response(bytes, { status: 200 }),
      json({ statusCode: "404", error: "not_found", message: "Object not found" }, 400),
      json({ statusCode: "404", error: "not_found", message: "Object not found" }, 404),
      json({ statusCode: "403", error: "Unauthorized", message: "invalid signature" }, 400),
      new Response(new Uint8Array(20), { status: 200, headers: { "content-length": "20" } }),
      streamed(6),
    );
    expect(await supabase.download("voice-cards", "cards/a.wav", 10)).toEqual(bytes);
    expect(calls[0].url).toBe(`${BASE}/storage/v1/object/authenticated/voice-cards/cards/a.wav`);
    expect(await supabase.download("voice-cards", "cards/a.wav", 10)).toBeNull();
    expect(await supabase.download("voice-cards", "cards/a.wav", 10)).toBeNull();
    expect((await failureOf(supabase.download("voice-cards", "cards/a.wav", 10))).status).toBe(400);
    expect((await failureOf(supabase.download("voice-cards", "cards/a.wav", 10))).status).toBe(413);
    expect((await failureOf(supabase.download("voice-cards", "cards/a.wav", 10))).status).toBe(413);
  });

  it("deletes files by their paths and skips the call when there are none", async () => {
    const { supabase, calls } = client(json([{ name: "cards/a.wav" }]));
    await supabase.removeObjects("voice-cards", []);
    expect(calls).toHaveLength(0);
    await supabase.removeObjects("voice-cards", ["cards/a.wav", "cards/b.wav"]);
    expect(calls[0].init.method).toBe("DELETE");
    expect(calls[0].url).toBe(`${BASE}/storage/v1/object/voice-cards`);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      prefixes: ["cards/a.wav", "cards/b.wav"],
    });
  });

  it("stores a file from the server over any file at the path", async () => {
    const { supabase, calls } = client(json({ Key: "voice-cards/cards/a.wav" }));
    const body = new Uint8Array([1, 2, 3]);
    await supabase.put("voice-cards", "cards/a.wav", body, "audio/wav");
    expect(calls[0].url).toBe(`${BASE}/storage/v1/object/voice-cards/cards/a.wav`);
    expect(calls[0].init.method).toBe("POST");
    expect(headersOf(calls[0])).toMatchObject({
      apikey: SECRET,
      "content-type": "audio/wav",
      "x-upsert": "true",
    });
    expect(calls[0].init.body).toBe(body);
    const refused = client(json({ statusCode: "403", error: "Unauthorized" }, 400));
    const error = await failureOf(
      refused.supabase.put("voice-cards", "cards/a.wav", body, "audio/wav"),
    );
    expect(error.message).toBe("Storing a file failed with status 400 (Unauthorized).");
    await expect(
      supabase.put("voice-cards", "cards/../x.wav", body, "audio/wav"),
    ).rejects.toBeInstanceOf(SupabaseError);
  });

  it("lists the files of one folder, oldest first, without folders", async () => {
    const { supabase, calls } = client(
      json([
        {
          name: "a.wav",
          id: "1",
          created_at: "2026-12-14T08:00:00.000Z",
          metadata: { size: 44 },
        },
        { name: "inner", id: null, created_at: null, metadata: null },
        { name: "b.wav", id: "2", created_at: "2026-12-14T09:00:00.000Z" },
      ]),
    );
    expect(await supabase.list("voice-cards", "cards", 1000)).toEqual([
      { name: "a.wav", created_at: "2026-12-14T08:00:00.000Z", size: 44 },
      { name: "b.wav", created_at: "2026-12-14T09:00:00.000Z", size: null },
    ]);
    expect(calls[0].url).toBe(`${BASE}/storage/v1/object/list/voice-cards`);
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      prefix: "cards/",
      limit: 1000,
      offset: 0,
      sortBy: { column: "created_at", order: "asc" },
    });
    const broken = client(json({ not: "a list" }));
    expect((await failureOf(broken.supabase.list("voice-cards", "cards", 10))).message).toBe(
      "Listing files answered without rows.",
    );
  });

  it("asks for at least one whole file, because Storage refuses a limit of 0", async () => {
    for (const [asked, sent] of [
      [0, 1],
      [-5, 1],
      [2.7, 2],
    ]) {
      const { supabase, calls } = client(json([]));
      await supabase.list("voice-cards", "cards", asked);
      expect(JSON.parse(String(calls[0].init.body)).limit, String(asked)).toBe(sent);
    }
  });
});

// A stand-in for the Supabase client that records what the card store asks
// for, to check the filters that keep cards private.
function recordingSupabase(answer: unknown[] = []) {
  const calls: { method: string; args: unknown[] }[] = [];
  const record =
    (method: string, result: unknown) =>
    async (...args: unknown[]) => {
      calls.push({ method, args });
      return result;
    };
  const supabase: Supabase = {
    select: record("select", answer) as Supabase["select"],
    count: record("count", 3) as Supabase["count"],
    insert: record("insert", undefined) as Supabase["insert"],
    update: record("update", answer) as Supabase["update"],
    remove: record("remove", answer) as Supabase["remove"],
    signUpload: record("signUpload", "https://upload") as Supabase["signUpload"],
    signDownload: record("signDownload", "https://download") as Supabase["signDownload"],
    download: record("download", null) as Supabase["download"],
    removeObjects: record("removeObjects", undefined) as Supabase["removeObjects"],
    put: record("put", undefined) as Supabase["put"],
    list: record("list", answer) as Supabase["list"],
  };
  return { supabase, calls };
}

describe("card store", () => {
  const id = "0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b";
  const hash = "a".repeat(64);

  it("finds a card for its owner only by id and token hash", async () => {
    const { supabase, calls } = recordingSupabase();
    const store = createCardStore(supabase);
    expect(await store.findForOwner(id, hash)).toBeNull();
    expect(calls[0]).toEqual({
      method: "select",
      args: [
        "voice_cards",
        { select: "id,status,audio_path,lines", id: `eq.${id}`, owner_token_hash: `eq.${hash}` },
      ],
    });
  });

  it("publishes only an uploading card of the same owner, and reads back public columns", async () => {
    const { supabase, calls } = recordingSupabase();
    const store = createCardStore(supabase);
    const lines: CardLine[] = [];
    await store.publish(id, hash, {
      published_at: "2026-12-14T10:00:00.000Z",
      audio_bytes: 100,
      duration: 3,
      pattern: { version: 1, columns: [] },
      lines,
      terms: [],
    });
    const [table, params, values] = calls[0].args as [string, Params, Record<string, unknown>];
    expect(calls[0].method).toBe("update");
    expect(table).toBe("voice_cards");
    expect(params).toMatchObject({
      id: `eq.${id}`,
      owner_token_hash: `eq.${hash}`,
      status: "eq.uploading",
    });
    expect(params.select.split(",")).not.toContain("owner_token_hash");
    expect(params.select.split(",")).not.toContain("audio_path");
    expect(values.status).toBe("published");
  });

  it("reads only published cards for visitors, without private columns", async () => {
    const { supabase, calls } = recordingSupabase();
    const store = createCardStore(supabase);
    await store.findPublished(id);
    await store.publishedAudioPath(id);
    for (const call of calls) {
      const params = call.args[1] as Params;
      expect(params.status).toBe("eq.published");
      expect(params.id).toBe(`eq.${id}`);
    }
    const columns = (calls[0].args[1] as Params).select.split(",");
    for (const secret of ["owner_token_hash", "audio_path", "consent_at", "status"]) {
      expect(columns).not.toContain(secret);
    }
  });

  it("adds English only to a published card of the same owner", async () => {
    const { supabase, calls } = recordingSupabase();
    const store = createCardStore(supabase);
    expect(await store.addTranslations(id, hash, [])).toBeNull();
    const [table, params, values] = calls[0].args as [string, Params, Record<string, unknown>];
    expect(calls[0].method).toBe("update");
    expect(table).toBe("voice_cards");
    expect(params).toMatchObject({
      id: `eq.${id}`,
      owner_token_hash: `eq.${hash}`,
      status: "eq.published",
    });
    expect(params.select.split(",")).not.toContain("owner_token_hash");
    expect(Object.keys(values)).toEqual(["lines"]);
  });

  it("blocks a deleted card's upload link with an empty WAV", async () => {
    const { supabase, calls } = recordingSupabase();
    const store = createCardStore(supabase);
    await store.blockUpload(`cards/${id}.wav`);
    expect(calls[0].method).toBe("put");
    expect(calls[0].args.slice(0, 2)).toEqual(["voice-cards", `cards/${id}.wav`]);
    expect(calls[0].args[3]).toBe("audio/wav");
    const bytes = calls[0].args[2] as Uint8Array;
    expect(bytes).toHaveLength(44);
    expect(parseWav(bytes)).toMatchObject({ sampleRate: 16000, channels: 1 });
    expect(parseWav(bytes).samples).toHaveLength(0);
  });

  it("lists recording files by card id and leaves out names it does not know", async () => {
    const other = "1b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b";
    const { supabase, calls } = recordingSupabase([
      { name: `${id}.wav`, created_at: "2026-12-14T08:00:00.000Z", size: 44 },
      { name: `${other}.wav`, created_at: "2026-12-14T09:00:00+00:00", size: 64044 },
      { name: "notes.txt", created_at: "2026-12-14T09:00:00.000Z", size: 3 },
      { name: `${id}.mp3`, created_at: "2026-12-14T09:00:00.000Z", size: 3 },
      { name: `${other.toUpperCase()}.wav`, created_at: "2026-12-14T09:00:00.000Z", size: 3 },
      { name: `${other}.wav`, created_at: null, size: 3 },
      { name: `${other}.wav`, created_at: "yesterday", size: 3 },
    ]);
    const store = createCardStore(supabase);
    expect(await store.audioFiles(1000)).toEqual([
      { id, path: `cards/${id}.wav`, createdAt: Date.parse("2026-12-14T08:00:00.000Z") },
      { id: other, path: `cards/${other}.wav`, createdAt: Date.parse("2026-12-14T09:00:00.000Z") },
    ]);
    expect(calls[0].args).toEqual(["voice-cards", "cards", 1000]);
  });

  it("checks which files still have a card, 100 ids per query", async () => {
    const ids = Array.from(
      { length: 150 },
      (_, i) => `0b6f3a2e-1c4d-4e5f-8a9b-${String(i).padStart(12, "0")}`,
    );
    const { supabase, calls } = recordingSupabase([{ id: ids[3] }]);
    const store = createCardStore(supabase);
    expect(await store.existingIds(ids)).toEqual(new Set([ids[3]]));
    expect(calls).toHaveLength(2);
    expect(calls[0].args[1]).toEqual({ select: "id", id: `in.(${ids.slice(0, 100).join(",")})` });
    expect(calls[1].args[1]).toEqual({ select: "id", id: `in.(${ids.slice(100).join(",")})` });
    expect(await store.existingIds([])).toEqual(new Set());
    expect(calls).toHaveLength(2);
  });

  it("removes files 100 at a time", async () => {
    const { supabase, calls } = recordingSupabase();
    const store = createCardStore(supabase);
    const paths = Array.from({ length: 230 }, (_, i) => `cards/${i}.wav`);
    await store.removeAudio(paths);
    expect(calls.map((call) => (call.args[1] as string[]).length)).toEqual([100, 100, 30]);
    await store.removeAudio([]);
    expect(calls).toHaveLength(3);
  });

  it("deletes a card only with its owner's token hash", async () => {
    const { supabase, calls } = recordingSupabase([{ id }]);
    const store = createCardStore(supabase);
    expect(await store.deleteRow(id, hash)).toBe(true);
    expect(calls[0].args[1]).toMatchObject({ id: `eq.${id}`, owner_token_hash: `eq.${hash}` });
  });

  it("cleans up only old cards that never finished uploading, and says which went", async () => {
    const gone = [{ id, audio_path: `cards/${id}.wav` }];
    const { supabase, calls } = recordingSupabase(gone);
    const store = createCardStore(supabase);
    const before = "2026-12-14T07:00:00.000Z";
    await store.staleUploads(before, 20);
    expect(await store.deleteStale([id, "1b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b"], before)).toEqual(
      gone,
    );
    expect(await store.deleteStale([], before)).toEqual([]);
    expect(calls).toHaveLength(2);
    expect(calls[1].method).toBe("remove");
    expect(calls[0].args[1]).toMatchObject({
      status: "eq.uploading",
      created_at: `lt.${before}`,
      limit: "20",
    });
    expect(calls[1].args[1]).toMatchObject({
      id: `in.(${id},1b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b)`,
      status: "eq.uploading",
      created_at: `lt.${before}`,
      select: "id,audio_path",
    });
  });

  it("counts the cards made in a day by the times the database keeps, deleted cards included", async () => {
    const { supabase, calls } = recordingSupabase();
    const store = createCardStore(supabase);
    expect(await store.countSince("2026-12-13T10:00:00.000Z")).toBe(3);
    expect(await store.countAll()).toBe(3);
    expect(calls.map((call) => call.args)).toEqual([
      ["voice_card_creations", { select: "created_at", created_at: "gte.2026-12-13T10:00:00.000Z" }],
      ["voice_cards", { select: "id" }],
    ]);
  });

  it("tells a database at the caps on new cards apart from other failures", async () => {
    const row = { id } as NewCardRow;
    const { supabase } = client(
      new Response(null, { status: 201 }),
      json({ code: CARDS_FULL_CODE, message: "voice_cards_full" }, 429),
      json({ code: "23505", message: "duplicate key value" }, 409),
    );
    const store = createCardStore(supabase);
    expect(await store.insert(row)).toBe("inserted");
    expect(await store.insert(row)).toBe("full");
    expect((await failureOf(store.insert(row))).code).toBe("23505");
  });

  it("keeps card audio in the voice-cards bucket under cards/", async () => {
    const { supabase, calls } = recordingSupabase();
    const store = createCardStore(supabase);
    await store.uploadUrl(`cards/${id}.wav`);
    await store.audioLink(`cards/${id}.wav`);
    await store.downloadAudio(`cards/${id}.wav`);
    await store.removeAudio([`cards/${id}.wav`]);
    expect(calls.map((call) => call.args[0])).toEqual([
      "voice-cards",
      "voice-cards",
      "voice-cards",
      "voice-cards",
    ]);
    expect(calls[1].args[2]).toBe(3600);
    expect(calls[2].args[2]).toBe(2 * 1024 * 1024);
  });
});
