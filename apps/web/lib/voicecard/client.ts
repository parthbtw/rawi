import type {
  CardErrorBody,
  CardErrorCode,
  CreateCardRequest,
  CreateCardResponse,
  PublicCard,
} from "@/lib/voicecard/types";

// The browser side of publishing a Voice card: make the card, send the
// recording straight to storage, then publish. Each step tries again a few
// times when the connection drops or the server is briefly unavailable,
// because a stall owner in Liwa may be on a weak mobile signal.

export type ClientErrorCode = CardErrorCode | "network" | "upload_failed" | "unexpected";

export type Result<T> = { ok: true; value: T } | { ok: false; code: ClientErrorCode; message: string };

export type PublishStep = "saving" | "uploading" | "weaving" | "done";

export type ClientOptions = {
  fetchImpl?: typeof fetch;
  // Waits between tries. Tests pass one that does not wait.
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
};

// Tries after the first one, and the wait before each.
export const RETRY_DELAYS_MS = [1000, 3000, 6000];

const NETWORK_MESSAGE = "The connection dropped. Check the signal and try again.";

function fail<T>(code: ClientErrorCode, message: string): Result<T> {
  return { ok: false, code, message };
}

async function errorFrom<T>(response: Response): Promise<Result<T>> {
  try {
    const body = (await response.json()) as CardErrorBody;
    if (body && typeof body.error?.code === "string") {
      return fail(body.error.code, body.error.message);
    }
  } catch {
    // Not our error shape.
  }
  return fail("unexpected", `The server answered ${response.status}.`);
}

// Worth another try: the request never arrived or the server could not
// reach the database or storage just then.
function isPassing(result: Result<unknown>): boolean {
  return (
    !result.ok &&
    (result.code === "network" ||
      result.code === "database_failed" ||
      result.code === "storage_failed" ||
      result.code === "upload_failed" ||
      result.code === "unexpected")
  );
}

// Waits, but stops waiting as soon as the screen gives up.
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

async function withRetries<T>(
  attempt: () => Promise<Result<T>>,
  options: ClientOptions,
): Promise<Result<T>> {
  const sleep = options.sleep ?? ((ms) => wait(ms, options.signal));
  let result = await attempt();
  for (const delay of RETRY_DELAYS_MS) {
    if (!isPassing(result) || options.signal?.aborted) return result;
    await sleep(delay);
    // The screen may have given up while this waited.
    if (options.signal?.aborted) return result;
    result = await attempt();
  }
  return result;
}

async function send(
  options: ClientOptions,
  url: string,
  init: RequestInit,
): Promise<Response | null> {
  try {
    return await (options.fetchImpl ?? fetch)(url, { ...init, signal: options.signal });
  } catch {
    return null;
  }
}

export async function createCard(
  body: CreateCardRequest,
  options: ClientOptions = {},
): Promise<Result<CreateCardResponse>> {
  const response = await send(options, "/api/cards", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response === null) return fail("network", NETWORK_MESSAGE);
  if (response.status !== 201) return errorFrom(response);
  return { ok: true, value: (await response.json()) as CreateCardResponse };
}

// Storage answers 400 with this code when the file is already there, for
// example when the first try arrived but its answer was lost.
const ALREADY_THERE = /KeyAlreadyExists|Duplicate|already exists/i;

export async function uploadRecording(
  upload: CreateCardResponse["upload"],
  wav: Blob,
  options: ClientOptions = {},
): Promise<Result<null>> {
  const response = await send(options, upload.url, {
    method: upload.method,
    headers: { "Content-Type": upload.content_type },
    body: wav,
  });
  if (response === null) return fail("network", NETWORK_MESSAGE);
  if (response.ok) return { ok: true, value: null };
  const text = await response.text().catch(() => "");
  if (ALREADY_THERE.test(text)) return { ok: true, value: null };
  return fail("upload_failed", `The recording could not be sent (${response.status}).`);
}

export async function publishCard(
  id: string,
  ownerToken: string,
  options: ClientOptions = {},
): Promise<Result<PublicCard>> {
  const response = await send(options, `/api/cards/${encodeURIComponent(id)}/publish`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  if (response === null) return fail("network", NETWORK_MESSAGE);
  if (!response.ok) return errorFrom(response);
  return { ok: true, value: (await response.json()) as PublicCard };
}

// Deleted, or already gone (a wrong link answers the same, on purpose).
export async function deleteCard(
  id: string,
  ownerToken: string,
  options: ClientOptions = {},
): Promise<Result<"deleted" | "not_found">> {
  const response = await send(options, `/api/cards/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  if (response === null) return fail("network", NETWORK_MESSAGE);
  if (response.status === 204) return { ok: true, value: "deleted" };
  if (response.status === 404) return { ok: true, value: "not_found" };
  return errorFrom(response);
}

export type Published = {
  card: PublicCard;
  ownerToken: string;
  // The private delete page, for example /card/{id}/delete#{token}.
  deletePath: string;
};

// A card made by an earlier try, and whether its recording already arrived.
export type ResumeCard = { card: CreateCardResponse; uploaded: boolean };

// Makes the card, uploads the recording and publishes it. `onStep` tells
// the screen what is happening, for the publishing animation. `onCreated`
// gets the owner's token as soon as it exists, so the page can keep it
// even if a later step fails, and `onUploaded` says the recording is in
// storage. Trying again after a failure passes that card as `resume`, so
// no second card is made and a recording that arrived is not sent again.
// The upload of a file that is already there counts as done, and a
// publish that does not find the file sends it once more.
export async function publishRecording(
  input: { request: CreateCardRequest; wav: Blob },
  options: ClientOptions & {
    onStep?: (step: PublishStep) => void;
    onCreated?: (created: CreateCardResponse) => void;
    onUploaded?: () => void;
    resume?: ResumeCard | null;
  } = {},
): Promise<Result<Published>> {
  const resume = options.resume ?? null;
  options.onStep?.("saving");
  const created: Result<CreateCardResponse> = resume
    ? { ok: true, value: resume.card }
    : await withRetries(() => createCard(input.request, options), options);
  if (!created.ok) return created;
  if (!resume) options.onCreated?.(created.value);

  options.onStep?.("uploading");
  const upload = () => uploadRecording(created.value.upload, input.wav, options);
  if (!resume?.uploaded) {
    const uploaded = await withRetries(upload, options);
    if (!uploaded.ok) return uploaded;
    options.onUploaded?.();
  }

  options.onStep?.("weaving");
  const publish = () => publishCard(created.value.id, created.value.owner_token, options);
  let published = await withRetries(publish, options);
  if (!published.ok && published.code === "audio_missing") {
    // The upload answered but the file is not there: send it once more.
    const again = await withRetries(upload, options);
    if (!again.ok) return again;
    published = await withRetries(publish, options);
  }
  if (!published.ok) return published;

  options.onStep?.("done");
  return {
    ok: true,
    value: {
      card: published.value,
      ownerToken: created.value.owner_token,
      deletePath: created.value.delete_path,
    },
  };
}
