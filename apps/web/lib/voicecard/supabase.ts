import { unstable_rethrow } from "next/navigation";
import { SUPABASE_DOWNLOAD_TIMEOUT_MS, SUPABASE_TIMEOUT_MS } from "@/lib/voicecard/limits";

// A small client for the parts of Supabase that Voice cards use: the Data
// API (PostgREST) for one table and the Storage API for one bucket. Server
// code only: it sends the secret key.
//
// Checked against Supabase's docs and the storage-js 2.120.0 source on
// 13 December 2026:
// - Secret keys (sb_secret_...) go on the apikey header, not on
//   Authorization. Supabase refuses a secret key with 401 when the
//   User-Agent looks like a browser, so this client names itself.
// - POST /storage/v1/object/upload/sign/{bucket}/{path} answers
//   { url: "/object/upload/sign/{bucket}/{path}?token=..." }. The browser
//   then PUTs the file to that URL with its Content-Type. It works for 2
//   hours.
// - POST /storage/v1/object/sign/{bucket}/{path} with { expiresIn }
//   answers { signedURL: "/object/sign/{bucket}/{path}?token=..." }.
// - DELETE /storage/v1/object/{bucket} with { prefixes: [paths] } removes
//   objects.
// - POST /storage/v1/object/{bucket}/{path} with the header x-upsert: true
//   stores a file from the server, replacing any file at that path.
// - POST /storage/v1/object/list/{bucket} with { prefix, limit, offset,
//   sortBy } lists the files in one folder: names without the folder,
//   created_at and metadata.size. The limit must be 1 or more.

export type SupabaseConfig = {
  // The project URL, for example https://<ref>.supabase.co
  url: string;
  secretKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  downloadTimeoutMs?: number;
};

export class SupabaseError extends Error {
  constructor(
    message: string,
    readonly status: number,
    // The error code in the answer's body, for example a Postgres SQLSTATE
    // from the Data API. Null when there was none.
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = "SupabaseError";
  }
}

export type Params = Record<string, string>;

// A file in a bucket folder, as the Storage API lists it.
export type StoredObject = {
  // The file name inside the folder.
  name: string;
  created_at: string | null;
  size: number | null;
};

export type Supabase = {
  select<T>(table: string, params: Params): Promise<T[]>;
  count(table: string, params: Params): Promise<number>;
  insert(table: string, row: Record<string, unknown>): Promise<void>;
  update<T>(table: string, params: Params, values: Record<string, unknown>): Promise<T[]>;
  remove<T>(table: string, params: Params): Promise<T[]>;
  signUpload(bucket: string, path: string): Promise<string>;
  signDownload(bucket: string, path: string, expiresIn: number): Promise<string>;
  // Null when the object does not exist.
  download(bucket: string, path: string, maxBytes: number): Promise<Uint8Array | null>;
  removeObjects(bucket: string, paths: string[]): Promise<void>;
  // Stores a file from the server, replacing any file at the path.
  put(bucket: string, path: string, body: Uint8Array<ArrayBuffer>, contentType: string): Promise<void>;
  // The files in one folder, oldest first. Folders inside it are left out.
  list(bucket: string, folder: string, limit: number): Promise<StoredObject[]>;
};

// A path segment may hold dots but may not start with one, so "." and ".."
// can never move a URL out of its bucket.
const SAFE_SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const SAFE_NAME = /^[a-z0-9_-]+$/;

function checkPath(path: string): string {
  if (!path.split("/").every((segment) => SAFE_SEGMENT.test(segment))) {
    throw new SupabaseError("The storage path is not valid.", 400);
  }
  return path;
}

function checkName(name: string): string {
  if (!SAFE_NAME.test(name)) throw new SupabaseError("The name is not valid.", 400);
  return name;
}

async function failure(response: Response, what: string): Promise<SupabaseError> {
  // Keep only the error code from the body: messages can quote values.
  let code: string | null = null;
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null) {
      const record = body as Record<string, unknown>;
      const value = record.code ?? record.error;
      if (typeof value === "string") code = value.slice(0, 60);
    }
  } catch {
    // The body was not JSON.
  }
  const shown = code === null ? "" : ` (${code})`;
  return new SupabaseError(
    `${what} failed with status ${response.status}${shown}.`,
    response.status,
    code,
  );
}

export function createSupabase(config: SupabaseConfig): Supabase {
  const base = config.url.replace(/\/+$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;
  const timeoutMs = config.timeoutMs ?? SUPABASE_TIMEOUT_MS;
  const downloadTimeoutMs = config.downloadTimeoutMs ?? SUPABASE_DOWNLOAD_TIMEOUT_MS;

  const headers = (extra: Record<string, string> = {}): Record<string, string> => ({
    apikey: config.secretKey,
    "user-agent": "rawi-web-server",
    accept: "application/json",
    ...extra,
  });

  async function call(
    what: string,
    url: string,
    init: RequestInit,
    ms: number = timeoutMs,
  ): Promise<Response> {
    try {
      return await fetchImpl(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(ms) });
    } catch (error) {
      // Next.js prerenders a page that reads a card at request time too, and
      // ends that prerender by rejecting the requests it left waiting. That
      // rejection is Next.js's own and goes back to it as it is: it is not a
      // failed request.
      unstable_rethrow(error);
      throw new SupabaseError(`${what} did not complete.`, 0);
    }
  }

  const restUrl = (table: string, params: Params) =>
    `${base}/rest/v1/${checkName(table)}?${new URLSearchParams(params).toString()}`;

  async function rows<T>(response: Response, what: string): Promise<T[]> {
    if (!response.ok) throw await failure(response, what);
    const body: unknown = await response.json();
    if (!Array.isArray(body)) throw new SupabaseError(`${what} answered without rows.`, 502);
    return body as T[];
  }

  return {
    async select<T>(table: string, params: Params) {
      const what = `Reading ${table}`;
      return rows<T>(await call(what, restUrl(table, params), { headers: headers() }), what);
    },

    async count(table: string, params: Params) {
      const what = `Counting ${table}`;
      const response = await call(what, restUrl(table, { ...params, limit: "0" }), {
        headers: headers({ prefer: "count=exact" }),
      });
      if (!response.ok) throw await failure(response, what);
      const range = response.headers.get("content-range") ?? "";
      const total = Number(range.split("/")[1]);
      if (!Number.isInteger(total) || total < 0) {
        throw new SupabaseError(`${what} answered without a count.`, 502);
      }
      return total;
    },

    async insert(table: string, row: Record<string, unknown>) {
      const what = `Adding to ${table}`;
      const response = await call(what, restUrl(table, {}), {
        method: "POST",
        headers: headers({ "content-type": "application/json", prefer: "return=minimal" }),
        body: JSON.stringify(row),
      });
      if (!response.ok) throw await failure(response, what);
    },

    async update<T>(table: string, params: Params, values: Record<string, unknown>) {
      const what = `Changing ${table}`;
      const response = await call(what, restUrl(table, params), {
        method: "PATCH",
        headers: headers({
          "content-type": "application/json",
          prefer: "return=representation",
        }),
        body: JSON.stringify(values),
      });
      return rows<T>(response, what);
    },

    async remove<T>(table: string, params: Params) {
      const what = `Deleting from ${table}`;
      const response = await call(what, restUrl(table, params), {
        method: "DELETE",
        headers: headers({ prefer: "return=representation" }),
      });
      return rows<T>(response, what);
    },

    async signUpload(bucket: string, path: string) {
      const what = "Making an upload link";
      const response = await call(
        what,
        `${base}/storage/v1/object/upload/sign/${checkName(bucket)}/${checkPath(path)}`,
        { method: "POST", headers: headers() },
      );
      if (!response.ok) throw await failure(response, what);
      const body = (await response.json()) as { url?: unknown };
      if (typeof body.url !== "string" || !body.url.includes("token=")) {
        throw new SupabaseError(`${what} answered without a link.`, 502);
      }
      return `${base}/storage/v1${body.url}`;
    },

    async signDownload(bucket: string, path: string, expiresIn: number) {
      const what = "Making an audio link";
      const response = await call(
        what,
        `${base}/storage/v1/object/sign/${checkName(bucket)}/${checkPath(path)}`,
        {
          method: "POST",
          headers: headers({ "content-type": "application/json" }),
          body: JSON.stringify({ expiresIn }),
        },
      );
      if (!response.ok) throw await failure(response, what);
      const body = (await response.json()) as { signedURL?: unknown };
      if (typeof body.signedURL !== "string" || !body.signedURL.includes("token=")) {
        throw new SupabaseError(`${what} answered without a link.`, 502);
      }
      return `${base}/storage/v1${body.signedURL}`;
    },

    async download(bucket: string, path: string, maxBytes: number) {
      const what = "Reading the audio";
      const response = await call(
        what,
        `${base}/storage/v1/object/authenticated/${checkName(bucket)}/${checkPath(path)}`,
        { headers: headers({ accept: "*/*" }) },
        downloadTimeoutMs,
      );
      // Storage answers a missing object with 400 or 404 and the error
      // not_found in the body.
      if (response.status === 404) return null;
      if (response.status === 400) {
        const error = await failure(response, what);
        if (/not_?found|NoSuchKey/i.test(error.message)) return null;
        throw error;
      }
      if (!response.ok) throw await failure(response, what);
      const declared = Number(response.headers.get("content-length") ?? "0");
      if (declared > maxBytes) {
        await response.body?.cancel();
        throw new SupabaseError(`${what}: the file is larger than ${maxBytes} bytes.`, 413);
      }
      if (response.body === null) return new Uint8Array(0);
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new SupabaseError(`${what}: the file is larger than ${maxBytes} bytes.`, 413);
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return bytes;
    },

    async removeObjects(bucket: string, paths: string[]) {
      if (paths.length === 0) return;
      const what = "Deleting audio";
      const response = await call(what, `${base}/storage/v1/object/${checkName(bucket)}`, {
        method: "DELETE",
        headers: headers({ "content-type": "application/json" }),
        body: JSON.stringify({ prefixes: paths.map(checkPath) }),
      });
      if (!response.ok) throw await failure(response, what);
    },

    async put(bucket: string, path: string, body: Uint8Array<ArrayBuffer>, contentType: string) {
      const what = "Storing a file";
      const response = await call(
        what,
        `${base}/storage/v1/object/${checkName(bucket)}/${checkPath(path)}`,
        {
          method: "POST",
          headers: headers({ "content-type": contentType, "x-upsert": "true" }),
          body,
        },
      );
      if (!response.ok) throw await failure(response, what);
    },

    async list(bucket: string, folder: string, limit: number) {
      const what = "Listing files";
      const response = await call(what, `${base}/storage/v1/object/list/${checkName(bucket)}`, {
        method: "POST",
        headers: headers({ "content-type": "application/json" }),
        body: JSON.stringify({
          prefix: `${checkPath(folder)}/`,
          limit: Math.max(1, Math.floor(limit)),
          offset: 0,
          sortBy: { column: "created_at", order: "asc" },
        }),
      });
      const items = await rows<{
        name?: unknown;
        id?: unknown;
        created_at?: unknown;
        metadata?: { size?: unknown } | null;
      }>(response, what);
      const files: StoredObject[] = [];
      for (const item of items) {
        // A folder has no id.
        if (typeof item.name !== "string" || item.id === null || item.id === undefined) continue;
        files.push({
          name: item.name,
          created_at: typeof item.created_at === "string" ? item.created_at : null,
          size: typeof item.metadata?.size === "number" ? item.metadata.size : null,
        });
      }
      return files;
    },
  };
}
