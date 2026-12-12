"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { prepareAudioFile } from "@/lib/asr/audioFile";
import { TranscribeError, fetchHealth, transcribeClip } from "@/lib/asr/client";
import type { HealthResponse, Segment, TranscribeResponse } from "@/lib/asr/contract";
import {
  SAMPLE_CLIPS,
  SOURCE_LABELS,
  SOURCE_LINKS,
  SOURCE_NOTES,
  formatTime,
  sampleUrl,
  type SampleClip,
} from "@/lib/clip/samples";
import { planBatches, translateBatch } from "@/lib/translate/client";
import { CaptionLine, type LineTranslation } from "@/components/clip/CaptionLine";

type Phase = "idle" | "loading" | "transcribing" | "done" | "error";

type ClipWorkspaceProps = {
  // Base URL of the speech service, from NEXT_PUBLIC_ASR_URL.
  asrUrl: string | null;
  // Public folder that holds the sample audio, from
  // NEXT_PUBLIC_SAMPLES_BASE_URL.
  samplesBaseUrl: string | null;
};

type OpenTerm = { segmentId: number; termId: string };

type ClipLoader = (signal: AbortSignal) => Promise<File>;

// What the one GET /health call on page open found.
type ServiceState =
  | { status: "checking" }
  | { status: "ready"; health: HealthResponse }
  | { status: "no_answer" };

const ACCEPT = "audio/*,.wav,.mp3,.m4a,.mp4,.flac,.ogg,.oga,.opus,.webm";

// The segment being spoken at `time`: the last one that has started.
function activeSegmentId(segments: readonly Segment[], time: number): number | null {
  let active: number | null = null;
  for (const segment of segments) {
    if (segment.start <= time) active = segment.id;
    else break;
  }
  return active;
}

export function ClipWorkspace({ asrUrl, samplesBaseUrl }: ClipWorkspaceProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [clipName, setClipName] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [result, setResult] = useState<TranscribeResponse | null>(null);
  const [translations, setTranslations] = useState<Record<number, LineTranslation>>({});
  const [translationNote, setTranslationNote] = useState<string | null>(null);
  const [translationModel, setTranslationModel] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [openTerm, setOpenTerm] = useState<OpenTerm | null>(null);
  const [service, setService] = useState<ServiceState>({ status: "checking" });
  const [canRetry, setCanRetry] = useState(false);

  const audioRef = useRef<HTMLAudioElement>(null);
  const runRef = useRef<AbortController | null>(null);
  const healthRef = useRef<AbortController | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const lastClipRef = useRef<{ load: ClipLoader; name: string } | null>(null);

  // One call when the page opens. It starts the speech model early, so the
  // first clip waits less, and shows which model is running. It is never
  // repeated on a timer, which would keep the GPU running for an open tab.
  // When it gets no answer, the visitor can ask once more with a button.
  const askService = useCallback(() => {
    if (!asrUrl) return;
    healthRef.current?.abort();
    const controller = new AbortController();
    healthRef.current = controller;
    void fetchHealth(asrUrl, { signal: controller.signal }).then((health) => {
      if (controller.signal.aborted) return;
      setService((current) => {
        // The answer names the model and its revision, so it replaces
        // whatever is shown.
        if (health) return { status: "ready", health };
        // No answer. A clip that came back while this call was open
        // already proved the service is up, so that stays.
        return current.status === "ready" ? current : { status: "no_answer" };
      });
    });
  }, [asrUrl]);

  useEffect(() => {
    askService();
    return () => healthRef.current?.abort();
  }, [askService]);

  const checkAgain = () => {
    setService({ status: "checking" });
    askService();
  };

  useEffect(
    () => () => {
      runRef.current?.abort();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    },
    [],
  );

  const translate = useCallback(async (segments: Segment[], signal: AbortSignal) => {
    const { batches, skipped } = planBatches(segments);
    const initial: Record<number, LineTranslation> = {};
    for (const batch of batches) {
      for (const line of batch) initial[line.id] = { status: "pending" };
    }
    for (const id of skipped) initial[id] = { status: "unavailable" };
    setTranslations(initial);

    for (const [index, batch] of batches.entries()) {
      const outcome = await translateBatch(batch, signal);
      if (signal.aborted) return;
      if (!outcome.ok) {
        // Stop at the first refusal so a limit is not hit again and again.
        const rest = batches.slice(index).flat();
        setTranslations((current) => {
          const next = { ...current };
          for (const line of rest) next[line.id] = { status: "unavailable" };
          return next;
        });
        setTranslationNote(outcome.message);
        return;
      }
      setTranslationModel(outcome.model);
      setTranslations((current) => {
        const next = { ...current };
        for (const line of batch) next[line.id] = { status: "unavailable" };
        for (const line of outcome.lines) {
          if (line.text_en) next[line.id] = { status: "done", text: line.text_en };
        }
        return next;
      });
    }
  }, []);

  const run = useCallback(
    async (load: ClipLoader, name: string) => {
      runRef.current?.abort();
      lastClipRef.current = { load, name };
      setCanRetry(false);
      const controller = new AbortController();
      runRef.current = controller;
      const { signal } = controller;

      setPhase("loading");
      setMessage(null);
      setClipName(name);
      setResult(null);
      setTranslations({});
      setTranslationNote(null);
      setTranslationModel(null);
      setActiveId(null);
      setOpenTerm(null);
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
      setAudioUrl(null);

      // `retry` says whether sending the same clip again could work.
      const fail = (text: string, retry = false) => {
        if (signal.aborted) return;
        setPhase("error");
        setMessage(text);
        setCanRetry(retry);
      };

      if (!asrUrl) {
        fail("This page is not connected to the speech service. NEXT_PUBLIC_ASR_URL is not set.");
        return;
      }

      let file: File;
      try {
        file = await load(signal);
      } catch {
        fail("The clip could not be loaded. Check your connection and try again.", true);
        return;
      }
      if (signal.aborted) return;

      const prepared = prepareAudioFile(file);
      if (!prepared.ok) {
        fail(prepared.message);
        return;
      }
      const url = URL.createObjectURL(prepared.file);
      audioUrlRef.current = url;
      setAudioUrl(url);
      setPhase("transcribing");

      let transcript: TranscribeResponse;
      try {
        transcript = await transcribeClip(asrUrl, prepared.file, { signal });
      } catch (error) {
        const retryable =
          !(error instanceof TranscribeError) ||
          ["network", "timeout", "internal_error", "model_unavailable", "bad_response"].includes(
            error.code,
          );
        fail(
          error instanceof TranscribeError
            ? error.message
            : "Something went wrong. Try again.",
          retryable,
        );
        return;
      }
      if (signal.aborted) return;
      setResult(transcript);
      setPhase("done");
      // A clip that worked proves the service is up, whatever the first
      // check found.
      setService((current) =>
        current.status === "ready"
          ? current
          : { status: "ready", health: { status: "ok", model_id: transcript.model_id } },
      );
      if (transcript.segments.length > 0) {
        try {
          await translate(transcript.segments, signal);
        } catch {
          // Only an abort lands here: a newer clip has taken over.
        }
      }
    },
    [asrUrl, translate],
  );

  const onPickFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clear the input so picking the same file again starts a new run.
    event.target.value = "";
    if (!file) return;
    void run(async () => file, file.name);
  };

  const onPickSample = (sample: SampleClip) => {
    if (!samplesBaseUrl) return;
    const url = sampleUrl(samplesBaseUrl, sample);
    void run(async (signal) => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`sample answered ${response.status}`);
      const blob = await response.blob();
      return new File([blob], sample.file, { type: blob.type });
    }, sample.title);
  };

  const seek = (segment: Segment) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = segment.start;
    setActiveId(segment.id);
    void audio.play().catch(() => undefined);
  };

  const onTimeUpdate = () => {
    const audio = audioRef.current;
    if (!audio || !result) return;
    setActiveId(activeSegmentId(result.segments, audio.currentTime));
  };

  const retry = () => {
    const last = lastClipRef.current;
    if (last) void run(last.load, last.name);
  };

  const busy = phase === "loading" || phase === "transcribing";
  const sampleSources = [...new Set(SAMPLE_CLIPS.map((sample) => sample.source))];

  return (
    <div className="mt-4 flex flex-col gap-4">
      {asrUrl && (
        <p className="text-sm" data-testid="service-status">
          {service.status === "checking" &&
            "Speech model: starting. This usually takes about 30 seconds and can take a few minutes. You can choose a clip while you wait."}
          {service.status === "ready" && (
            <>
              Speech model ready: <code>{service.health.model_id}</code>
              {service.health.model_revision && (
                <>
                  {" "}
                  (revision <code>{service.health.model_revision.slice(0, 12)}</code>)
                </>
              )}
            </>
          )}
          {service.status === "no_answer" && (
            <>
              Speech model: no answer yet. It may still be waking up. You can try a
              clip, or check again in a minute.{" "}
              <button type="button" className="min-h-11 border px-3" onClick={checkAgain}>
                Check again
              </button>
            </>
          )}
        </p>
      )}
      <section aria-labelledby="choose-heading">
        <h2 id="choose-heading" className="text-xl font-bold">
          1. Choose a clip
        </h2>
        {samplesBaseUrl ? (
          <>
            <p>Sample clips:</p>
            <ul className="flex flex-col gap-2">
              {SAMPLE_CLIPS.map((sample) => (
                <li key={sample.id}>
                  <button
                    type="button"
                    className="min-h-11 w-full border px-3 py-2 text-left disabled:opacity-50"
                    disabled={busy}
                    onClick={() => onPickSample(sample)}
                  >
                    {sample.title}
                    <span className="block text-sm">{SOURCE_LABELS[sample.source]}</span>
                  </button>
                </li>
              ))}
            </ul>
            {sampleSources.map((source) => (
              <p key={source} className="text-sm">
                {SOURCE_NOTES[source]}
                {SOURCE_LINKS[source].map((link) => (
                  <Fragment key={link.href}>
                    {" "}
                    <a
                      href={link.href}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      {link.label}
                    </a>
                    .
                  </Fragment>
                ))}
              </p>
            ))}
          </>
        ) : (
          <p>No sample clips are set up on this server.</p>
        )}
        <label className="mt-2 block">
          Or upload your own audio file (at most 25 MB and 5 minutes):
          <input
            type="file"
            accept={ACCEPT}
            className="mt-1 block min-h-11 w-full"
            disabled={busy}
            onChange={onPickFile}
          />
        </label>
      </section>

      <div role="status" aria-live="polite">
        {phase === "loading" && <p>Loading the clip.</p>}
        {phase === "transcribing" && (
          <p>
            Writing the captions. The first clip usually takes about 30
            seconds while the speech model starts, and can take a few minutes.
          </p>
        )}
      </div>
      {phase === "error" && message && (
        <div className="border p-2">
          <p role="alert" data-testid="clip-error" className="font-bold">
            {message}
          </p>
          {canRetry && (
            <button type="button" className="mt-2 min-h-11 border px-3" onClick={retry}>
              Try again
            </button>
          )}
        </div>
      )}

      {audioUrl && (
        <section aria-labelledby="play-heading">
          <h2 id="play-heading" className="text-xl font-bold">
            2. Play it
          </h2>
          <p className="text-sm">{clipName}</p>
          <audio
            ref={audioRef}
            className="w-full"
            controls
            preload="metadata"
            src={audioUrl}
            onTimeUpdate={onTimeUpdate}
            onSeeked={onTimeUpdate}
          />
        </section>
      )}

      {result && (
        <section aria-labelledby="captions-heading">
          <h2 id="captions-heading" className="text-xl font-bold">
            3. Captions
          </h2>
          {result.segments.length === 0 ? (
            <p>No speech was found in this clip.</p>
          ) : (
            <>
              <p className="text-sm">
                Tap a time to play from that line. Tap an underlined word to
                see what it means.
              </p>
              <ol className="mt-2 flex flex-col gap-3">
                {result.segments.map((segment) => (
                  <CaptionLine
                    key={segment.id}
                    segment={segment}
                    timeLabel={formatTime(segment.start)}
                    active={segment.id === activeId}
                    translation={translations[segment.id]}
                    openTermId={
                      openTerm?.segmentId === segment.id ? openTerm.termId : null
                    }
                    onSeek={() => seek(segment)}
                    onToggleTerm={(termId) =>
                      setOpenTerm((current) =>
                        current?.segmentId === segment.id && current.termId === termId
                          ? null
                          : { segmentId: segment.id, termId },
                      )
                    }
                  />
                ))}
              </ol>
            </>
          )}
          {translationNote && (
            <p role="alert" className="mt-2 text-sm">
              English lines are missing: {translationNote}
            </p>
          )}
          <p className="mt-3 text-xs">
            Captions by model:{" "}
            <code data-testid="model-id">{result.model_id}</code>
            {result.model_id === "stub" &&
              " (placeholder captions, not a transcript of this audio)"}
            {translationModel && (
              <>
                . English by model:{" "}
                <code data-testid="translation-model">{translationModel}</code>
              </>
            )}
          </p>
        </section>
      )}
    </div>
  );
}
