"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import {
  Backdrop,
  Banner,
  IconButton,
  ListGroup,
  Mark,
  SectionHeader,
  Sheet,
} from "@/components/ui";
import { prepareAudioFile } from "@/lib/asr/audioFile";
import { fetchHealth, TranscribeError, transcribeClip } from "@/lib/asr/client";
import type { HealthResponse, Segment, TranscribeResponse } from "@/lib/asr/contract";
import { SOURCE_LINKS, SOURCE_NOTES, sourceNoteAr } from "@/lib/clip/samples";
import { planBatches, translateBatch } from "@/lib/translate/client";
import { decodeEnvelope } from "@/lib/app/loudness";
import { useBack } from "@/lib/app/navigation";
import { useOnline } from "@/lib/app/useOnline";
import { STORIES } from "@/lib/stories";
import { useLanguage } from "@/i18n/LanguageProvider";
import { CaptionPlayer, type LineTranslation } from "./CaptionPlayer";
import { CaptionsAbout } from "./CaptionsAbout";
import { PassportBadge } from "./PassportBadge";
import { StoryRow } from "./StoryRow";
import styles from "./ClipScreen.module.css";

type ClipScreenProps = {
  /** Base address of the speech service, from NEXT_PUBLIC_ASR_URL. */
  asrUrl: string | null;
};

type Phase = "idle" | "loading" | "transcribing" | "done" | "error";

// What the call to GET /health made with an upload found. Opening the page
// makes no call: only an upload wakes the speech model.
type ServiceState =
  | { status: "unknown" }
  | { status: "checking" }
  | { status: "ready"; health: HealthResponse }
  | { status: "no_answer" };

type Failure = { text: string; retry: boolean };

const ACCEPT = "audio/*,.wav,.mp3,.m4a,.mp4,.flac,.ogg,.oga,.opus,.webm";
const RETRYABLE = ["network", "timeout", "internal_error", "model_unavailable", "bad_response"];

/**
 * Clip: the saved stories, which play at once without the speech model, and
 * an upload of the visitor's own audio, which wakes the model to write the
 * captions. The English lines come from the app's own translation route.
 */
export function ClipScreen({ asrUrl }: ClipScreenProps) {
  const { t, lang } = useLanguage();
  // In Arabic the synthetic speech note has its own Arabic paragraph.
  const syntheticAr = lang === "ar" ? sourceNoteAr("synthetic") : null;
  const online = useOnline();
  const back = useBack("/home");
  const [phase, setPhase] = useState<Phase>("idle");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [clipName, setClipName] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [envelope, setEnvelope] = useState<Float32Array | null>(null);
  const [result, setResult] = useState<TranscribeResponse | null>(null);
  const [translations, setTranslations] = useState<Record<number, LineTranslation>>({});
  const [translationNote, setTranslationNote] = useState<string | null>(null);
  const [translationModel, setTranslationModel] = useState<string | null>(null);
  const [service, setService] = useState<ServiceState>({ status: "unknown" });
  const [audioFailed, setAudioFailed] = useState(false);

  const runRef = useRef<AbortController | null>(null);
  const healthRef = useRef<AbortController | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const lastFileRef = useRef<File | null>(null);

  // One health call with each upload: it shows which model answers and how
  // it is doing. It is never repeated on a timer, which would keep the GPU
  // running; the visitor can ask once more with a button.
  const askService = useCallback(() => {
    if (!asrUrl) return;
    healthRef.current?.abort();
    const controller = new AbortController();
    healthRef.current = controller;
    setService((current) => (current.status === "ready" ? current : { status: "checking" }));
    void fetchHealth(asrUrl, { signal: controller.signal }).then((health) => {
      if (controller.signal.aborted) return;
      setService((current) => {
        if (health) return { status: "ready", health };
        // A clip that came back while this call was open already proved
        // the service is up, so that stays.
        return current.status === "ready" ? current : { status: "no_answer" };
      });
    });
  }, [asrUrl]);

  useEffect(
    () => () => {
      runRef.current?.abort();
      healthRef.current?.abort();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    },
    [],
  );

  const translate = useCallback(
    async (segments: Segment[], signal: AbortSignal) => {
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
          const reasons: Record<string, string> = t.player.translateErrors;
          setTranslationNote(reasons[outcome.code] ?? outcome.message);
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
    },
    [t],
  );

  const run = useCallback(
    async (file: File) => {
      runRef.current?.abort();
      lastFileRef.current = file;
      const controller = new AbortController();
      runRef.current = controller;
      const { signal } = controller;

      setPhase("loading");
      setFailure(null);
      setClipName(file.name);
      setResult(null);
      setTranslations({});
      setTranslationNote(null);
      setTranslationModel(null);
      setEnvelope(null);
      setAudioFailed(false);
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
      setAudioUrl(null);

      const fail = (text: string, retry = false) => {
        if (signal.aborted) return;
        setPhase("error");
        setFailure({ text, retry });
      };

      if (!asrUrl) {
        fail(t.clip.notConnected);
        return;
      }
      const prepared = prepareAudioFile(file);
      if (!prepared.ok) {
        fail(t.clip.errors[prepared.problem]);
        return;
      }
      // The upload is what wakes the model, so the status check goes with it.
      askService();
      const url = URL.createObjectURL(prepared.file);
      audioUrlRef.current = url;
      setAudioUrl(url);
      setPhase("transcribing");
      void prepared.file
        .arrayBuffer()
        .then(decodeEnvelope)
        .then((found) => {
          if (!signal.aborted) setEnvelope(found);
        })
        .catch(() => undefined);

      let transcript: TranscribeResponse;
      try {
        transcript = await transcribeClip(asrUrl, prepared.file, { signal });
      } catch (error) {
        if (error instanceof TranscribeError) {
          const messages: Record<string, string> = t.clip.errors;
          fail(messages[error.code] ?? error.message, RETRYABLE.includes(error.code));
        } else {
          fail(t.clip.otherProblem, true);
        }
        return;
      }
      if (signal.aborted) return;
      setResult(transcript);
      setPhase("done");
      // A clip that worked proves the service is up, whatever the check found.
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
    [asrUrl, askService, t, translate],
  );

  const onPickFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Cleared so picking the same file again starts a new run.
    event.target.value = "";
    if (file) void run(file);
  };

  const retry = () => {
    const file = lastFileRef.current;
    if (file) void run(file);
  };

  const leavePlayer = () => {
    runRef.current?.abort();
    setPhase("idle");
    setResult(null);
  };

  const busy = phase === "loading" || phase === "transcribing";

  const status =
    asrUrl && service.status !== "unknown" ? (
      <div data-testid="service-status" className={styles.status}>
        {service.status === "checking" ? <Banner tone="waking">{t.clip.statusStarting}</Banner> : null}
        {service.status === "ready" ? (
          <Banner tone="success">
            {t.clip.statusReady} <code dir="ltr">{service.health.model_id}</code>
            {service.health.model_revision ? (
              <>
                {" "}
                ({t.clip.statusRevision} <code dir="ltr">{service.health.model_revision.slice(0, 12)}</code>)
              </>
            ) : null}
          </Banner>
        ) : null}
        {service.status === "no_answer" ? (
          <Banner tone="info" action={{ label: t.clip.checkAgain, onClick: askService }}>
            {t.clip.statusNoAnswer}
          </Banner>
        ) : null}
      </div>
    ) : null;

  if (phase === "done" && result) {
    return (
      <CaptionPlayer
        title={clipName ?? t.clip.yourClip}
        kicker={t.clip.yourClip}
        audioUrl={audioFailed ? null : audioUrl}
        audioState={audioFailed ? "failed" : "ready"}
        onAudioError={() => setAudioFailed(true)}
        envelope={envelope}
        duration={result.duration}
        segments={result.segments}
        translations={translations}
        translationNote={translationNote}
        source="clip"
        onBack={leavePlayer}
        notice={
          <>
            {status}
            {result.segments.length === 0 ? <Banner tone="info">{t.clip.noSpeech}</Banner> : null}
          </>
        }
        about={<CaptionsAbout modelId={result.model_id} englishModel={translationModel} />}
      />
    );
  }

  const storyRows = (source: "synthetic" | "mixat") =>
    STORIES.filter((story) => story.source === source).map((story) => <StoryRow key={story.id} story={story} />);

  return (
    <main className={styles.screen}>
      <div className={styles.top}>
        <Backdrop gradient="homeTop" grain="dark" alive className={styles.backdrop} />
        <div className={styles.topContent}>
          <div className={styles.bar}>
            <IconButton name="back" label={t.common.back} tone="onDark" onClick={back} />
            <PassportBadge />
          </div>
          <div className={styles.hero}>
            <Mark
              width={56}
              state={busy ? "loading" : "open"}
              label={busy ? t.clip.writing : t.app.name}
              decorative={!busy}
              className={styles.mark}
            />
            <h1 className={`type-title-1 ${styles.title}`}>{t.clip.title}</h1>
            <p className={styles.intro}>{t.clip.intro}</p>
          </div>
        </div>
      </div>
      <Sheet className={styles.sheet} labelledBy="clip-own">
        {!online ? <Banner tone="offline">{t.clip.offlineUpload}</Banner> : null}
        {/* The visitor's own clip comes first, so a tester sees the upload
            on an 844 point screen without scrolling. */}
        <section aria-labelledby="clip-own">
          <SectionHeader id="clip-own" title={t.clip.yourClip} />
          <label className={[styles.upload, busy ? styles.uploadBusy : ""].join(" ")}>
            <span className={styles.uploadTitle}>{t.clip.uploadLabel}</span>
            <span className={styles.uploadHint}>{t.clip.uploadHint}</span>
            <span className={styles.uploadButton} aria-hidden="true">
              {t.clip.chooseFile}
            </span>
            <input
              type="file"
              accept={ACCEPT}
              className={styles.file}
              disabled={busy}
              onChange={onPickFile}
            />
          </label>
          {status}
          <div className={styles.progress}>
            {phase === "loading" ? <Banner tone="waking">{t.clip.loading}</Banner> : null}
            {phase === "transcribing" ? <Banner tone="waking">{t.clip.writing}</Banner> : null}
          </div>
          {phase === "error" && failure ? (
            <div data-testid="clip-error" className={styles.error}>
              <Banner tone="error" action={failure.retry ? { label: t.common.tryAgain, onClick: retry } : undefined}>
                {failure.text}
              </Banner>
            </div>
          ) : null}
        </section>
        <section className={styles.stories} aria-labelledby="clip-stories">
          <SectionHeader id="clip-stories" title={t.clip.savedStories} />
          <p className={styles.note}>{t.clip.savedNote}</p>
          <div className={styles.rows}>
            <ListGroup label={t.common.exampleComputerVoice}>{storyRows("synthetic")}</ListGroup>
            <ListGroup label={t.common.realSpeechMixat} note={t.common.chosenExamples}>
              {storyRows("mixat")}
            </ListGroup>
          </div>
          {syntheticAr ? (
            <p className={styles.credit} lang="ar" dir="rtl">
              {syntheticAr} {t.word.machineArabic}
            </p>
          ) : null}
          <p className={styles.credit} lang="en" dir="ltr">
            {syntheticAr ? null : <>{SOURCE_NOTES.synthetic}{" "}</>}
            {SOURCE_NOTES.mixat}
            {SOURCE_LINKS.mixat.map((link) => (
              <Fragment key={link.href}>
                {" "}
                <a href={link.href} target="_blank" rel="noreferrer noopener">
                  {link.label}
                </a>
                .
              </Fragment>
            ))}
          </p>
        </section>
        <div className={styles.end} />
      </Sheet>
    </main>
  );
}
