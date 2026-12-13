// @vitest-environment node
import { describe, expect, it } from "vitest";
import { type CardLine } from "@/lib/voicecard/types";
import { createCardStore } from "@/lib/voicecard/store";
import { SupabaseError, createSupabase, type Params, type Supabase } from "@/lib/voicecard/supabase";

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
    expect(error.message).toContain("23505");
    expect(error.message).not.toContain("deadbeef");
    expect(error.message).not.toContain(SECRET);
  });

  it("reports a network failure without the address or the key", async () => {
    const { supabase } = client(new TypeError(`fetch failed for ${BASE} with ${SECRET}`));
    const error = await failureOf(supabase.select("voice_cards", {}));
    expect(error.status).toBe(0);
    expect(error.message).not.toContain(SECRET);
    expect(error.message).not.toContain(BASE);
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

  it("deletes a card only with its owner's token hash", async () => {
    const { supabase, calls } = recordingSupabase([{ id }]);
    const store = createCardStore(supabase);
    expect(await store.deleteRow(id, hash)).toBe(true);
    expect(calls[0].args[1]).toMatchObject({ id: `eq.${id}`, owner_token_hash: `eq.${hash}` });
  });

  it("cleans up only old cards that never finished uploading", async () => {
    const { supabase, calls } = recordingSupabase();
    const store = createCardStore(supabase);
    const before = "2026-12-14T07:00:00.000Z";
    await store.staleUploads(before, 20);
    await store.deleteStale([id, "1b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b"], before);
    await store.deleteStale([], before);
    expect(calls).toHaveLength(2);
    expect(calls[0].args[1]).toMatchObject({
      status: "eq.uploading",
      created_at: `lt.${before}`,
      limit: "20",
    });
    expect(calls[1].args[1]).toMatchObject({
      id: `in.(${id},1b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b)`,
      status: "eq.uploading",
      created_at: `lt.${before}`,
    });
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
