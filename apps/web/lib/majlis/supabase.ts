import { SUPABASE_TIMEOUT_MS } from "@/lib/majlis/limits";

// The two Supabase calls the Majlis server makes, with plain fetch:
//
//   rpc        POST {url}/rest/v1/rpc/{name}, a database function, as the
//              secret key's role (service_role).
//   broadcast  POST {url}/realtime/v1/api/broadcast/{topic}/events/{event}
//              ?private=true, one message to every phone on a private topic.
//
// The secret key goes on the apikey header, never Authorization, because it
// is not a JWT. Both shapes were checked against Supabase's API keys and
// Broadcast guides on 13 December 2026. Server only: the key never reaches
// a browser.

export class SupabaseError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "SupabaseError";
  }
}

export type SupabaseServerOptions = {
  url: string;
  secretKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export type SupabaseServer = {
  rpc<T>(name: string, args: Record<string, unknown>): Promise<T>;
  broadcast(topic: string, event: string, payload: unknown): Promise<void>;
};

export function createSupabaseServer(options: SupabaseServerOptions): SupabaseServer {
  const base = options.url.replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? SUPABASE_TIMEOUT_MS;
  const headers = {
    apikey: options.secretKey,
    "Content-Type": "application/json",
    Accept: "application/json",
  };

  async function post(path: string, body: unknown): Promise<Response> {
    try {
      return await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
    } catch {
      throw new SupabaseError(`The call to ${path.split("?")[0]} did not complete.`, 0);
    }
  }

  return {
    async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
      if (!/^majlis_[a-z_]+$/.test(name)) {
        throw new SupabaseError("Unknown database function.", 0);
      }
      const response = await post(`/rest/v1/rpc/${name}`, args);
      if (!response.ok) {
        // The body can name tables and values, so only the status is kept.
        await response.body?.cancel();
        throw new SupabaseError(`Database function ${name} answered ${response.status}.`, response.status);
      }
      try {
        return (await response.json()) as T;
      } catch {
        throw new SupabaseError(`Database function ${name} sent an answer that is not JSON.`, response.status);
      }
    },

    async broadcast(topic: string, event: string, payload: unknown): Promise<void> {
      const path =
        `/realtime/v1/api/broadcast/${encodeURIComponent(topic)}` +
        `/events/${encodeURIComponent(event)}?private=true`;
      const response = await post(path, payload);
      await response.body?.cancel();
      if (!response.ok) {
        throw new SupabaseError(`Broadcast answered ${response.status}.`, response.status);
      }
    },
  };
}
