"use client";

import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Backdrop,
  type BackdropHandle,
  Banner,
  type CaptionMark,
  CaptionLine,
  DragSheet,
  Icon,
  IconButton,
  Mark,
  type MarkHandle,
  Morph,
  RollingNumber,
  SectionHeader,
  Sheet,
  SheetHost,
} from "@/components/ui";
import type { Segment } from "@/lib/asr/contract";
import { formatTime } from "@/lib/clip/samples";
import { findTermSpans } from "@/lib/glossary/match";
import { termById } from "@/lib/glossary/terms";
import { loudnessAt } from "@/lib/app/loudness";
import { useBack } from "@/lib/app/navigation";
import { useReadingLang } from "@/lib/app/settings";
import { expectedEnglishLines } from "@/lib/app/translationSpace";
import { collect, type PassportSource } from "@/lib/passport/store";
import { useLanguage } from "@/i18n/LanguageProvider";
import { flyToPassport, PassportBadge } from "./PassportBadge";
import { WordInfo } from "./WordInfo";
import styles from "./CaptionPlayer.module.css";

export type LineTranslation =
  | { status: "pending" }
  | { status: "done"; text: string }
  | { status: "unavailable" };

export type AudioState = "loading" | "ready" | "failed";

type CaptionPlayerProps = {
  title: string;
  /** Says where the captions come from, such as "Saved captions". */
  kicker: string;
  /** Shared element name, so a story row can open into this player. */
  morphName?: string;
  audioUrl: string | null;
  audioState: AudioState;
  /** Called when the browser cannot play the audio. */
  onAudioError?: () => void;
  /** Loudness of the recording over time, for the logo; null when unknown. */
  envelope: Float32Array | null;
  /** Length in seconds, when known before the audio loads. */
  duration?: number | null;
  segments: readonly Segment[];
  translations: Readonly<Record<number, LineTranslation | undefined>>;
  /** Why English lines are missing, when the translation was refused. */
  translationNote?: string | null;
  /** Where heard heritage words are said to come from in the passport. */
  source: PassportSource;
  /** Where the back button goes when the visitor did not come from Rawi. */
  backHref?: string;
  /** Replaces the back link, for a player shown inside another screen. */
  onBack?: () => void;
  /** Lines above the captions, such as the speech model's status. */
  notice?: ReactNode;
  /** About these captions: models, dates and credits, after the captions. */
  about?: ReactNode;
};

// The line being spoken at `time`: the last one that has started.
export function activeSegmentId(segments: readonly Segment[], time: number): number | null {
  let active: number | null = null;
  for (const segment of segments) {
    if (segment.start <= time) active = segment.id;
    else break;
  }
  return active;
}

function marksOf(text: string): CaptionMark[] {
  return findTermSpans(text).map((span) => ({ start: span.start, end: span.end, id: span.termId }));
}

/**
 * A recording with its captions: the logo follows the voice, the line being
 * spoken lights up and its words arrive one after another, heritage words
 * glow the first time they are heard and fly to the Word passport, and a tap
 * on a time plays from that line. Nothing here calls the speech model.
 */
export function CaptionPlayer({
  title,
  kicker,
  morphName,
  audioUrl,
  audioState,
  onAudioError,
  envelope,
  duration,
  segments,
  translations,
  translationNote,
  source,
  backHref = "/home",
  onBack,
  notice,
  about,
}: CaptionPlayerProps) {
  const { t } = useLanguage();
  const [readingLang] = useReadingLang();
  const back = useBack(backHref);
  const audioRef = useRef<HTMLAudioElement>(null);
  const markRef = useRef<MarkHandle>(null);
  const backdropRef = useRef<BackdropHandle>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [second, setSecond] = useState(0);
  const [length, setLength] = useState<number | null>(duration ?? null);
  const [activeId, setActiveId] = useState<number | null>(null);
  // Each line's words arrive again when the voice reaches it; the key
  // remounts the line so its arrival plays.
  const [reveal, setReveal] = useState<Record<number, number>>({});
  // Heritage words heard for the first time on this phone, by line.
  const [fresh, setFresh] = useState<Record<number, string[]>>({});
  const [openTerm, setOpenTerm] = useState<string | null>(null);
  const heard = useRef(new Set<number>());
  const activeRef = useRef<number | null>(null);

  const marks = useMemo(() => new Map(segments.map((segment) => [segment.id, marksOf(segment.text)])), [segments]);

  // A new recording starts from the top.
  const [shownUrl, setShownUrl] = useState(audioUrl);
  if (shownUrl !== audioUrl) {
    setShownUrl(audioUrl);
    setPlaying(false);
    setStarted(false);
    setSecond(0);
    setActiveId(null);
    setReveal({});
    setFresh({});
  }
  useEffect(() => {
    heard.current = new Set();
    activeRef.current = null;
  }, [audioUrl]);

  // The voice reaches a line: its words arrive and its heritage words are
  // collected in the passport once, then fly to the passport icon.
  const reach = useCallback(
    (id: number | null) => {
      activeRef.current = id;
      setActiveId(id);
      if (id === null || heard.current.has(id)) return;
      heard.current.add(id);
      setReveal((current) => ({ ...current, [id]: (current[id] ?? 0) + 1 }));
      const ids = [...new Set((marks.get(id) ?? []).map((mark) => mark.id))];
      const added = ids.length > 0 ? collect(ids, source) : [];
      if (added.length === 0) return;
      setFresh((current) => ({ ...current, [id]: added }));
      window.setTimeout(() => {
        for (const termId of added) {
          const word = listRef.current?.querySelector<HTMLElement>(
            `[data-line="${id}"] [data-term-id="${CSS.escape(termId)}"]`,
          );
          if (word) flyToPassport(word);
        }
      }, 450);
    },
    [marks, source],
  );

  // While playing, the logo and the gradient follow the voice every frame.
  useEffect(() => {
    if (!playing) return;
    const mark = markRef.current;
    const backdrop = backdropRef.current;
    let frame = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (audio) {
        const time = audio.currentTime;
        const level = envelope ? loudnessAt(envelope, time) : 0;
        mark?.setLoudness(level);
        backdrop?.setLoudness(level);
        setSecond(Math.floor(time));
        const id = activeSegmentId(segments, time);
        if (id !== activeRef.current) reach(id);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      mark?.setLoudness(0);
      backdrop?.setLoudness(0);
    };
  }, [playing, envelope, segments, reach]);

  const syncToAudio = () => {
    const audio = audioRef.current;
    if (!audio) return;
    setSecond(Math.floor(audio.currentTime));
    const id = activeSegmentId(segments, audio.currentTime);
    if (id !== activeRef.current) reach(id);
  };

  const play = () => {
    const audio = audioRef.current;
    if (!audio) return;
    void audio.play().catch(() => undefined);
  };

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) play();
    else audio.pause();
  };

  const seek = (segment: Segment) => {
    const audio = audioRef.current;
    if (!audio) return;
    setStarted(true);
    reach(segment.id);
    // Before the browser knows the recording's length, a new position would
    // be lost, so it waits for that first.
    const jump = () => {
      audio.currentTime = segment.start;
      play();
    };
    if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) jump();
    else audio.addEventListener("loadedmetadata", jump, { once: true });
  };

  // Leaving the screen stops the sound. The app keeps a recent screen alive
  // but hidden for the back button, and a hidden story must not play on.
  useEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, [audioUrl]);

  const openWord = useCallback((id: string) => setOpenTerm(id), []);
  const closeWord = useCallback(() => setOpenTerm(null), []);
  const term = openTerm ? termById(openTerm) : undefined;

  const total = length ?? duration ?? 0;
  const showEnglish = readingLang !== "ar";
  const ready = audioState === "ready" && audioUrl !== null;
  const markState = audioState === "loading" ? "loading" : playing ? "meter" : "open";

  return (
    <SheetHost>
      <main className={styles.screen}>
        <div className={styles.top}>
          <Backdrop ref={backdropRef} gradient="homeTop" grain="dark" alive />
          <div className={styles.topContent}>
            <div className={styles.bar}>
              <IconButton
                name="back"
                label={t.common.back}
                tone="onDark"
                className="flip-rtl"
                onClick={onBack ?? back}
              />
              <PassportBadge />
            </div>
            <div className={styles.hero}>
              <Mark
                ref={markRef}
                width={56}
                state={markState}
                label={audioState === "loading" ? t.player.loadingAudio : t.app.name}
                decorative={audioState !== "loading"}
                className={styles.mark}
              />
              <p className={styles.kicker}>{kicker}</p>
              {morphName ? (
                <Morph name={morphName}>
                  <h1 className={`type-title-1 ${styles.title}`}>{title}</h1>
                </Morph>
              ) : (
                <h1 className={`type-title-1 ${styles.title}`}>{title}</h1>
              )}
              <p className={`type-number-xl ${styles.time}`} data-testid="player-time">
                <RollingNumber
                  value={second}
                  format="time"
                  rollIn={false}
                  label={t.player.elapsed.replace("{time}", formatTime(second)).replace("{length}", formatTime(total))}
                />
                <span className={styles.length} aria-hidden="true">
                  {" / "}
                  {formatTime(total)}
                </span>
              </p>
            </div>
          </div>
        </div>
        <Sheet className={styles.sheet} labelledBy="captions-title">
          {notice}
          {audioState === "failed" ? <Banner tone="error">{t.player.audioFailed}</Banner> : null}
          <SectionHeader id="captions-title" title={t.player.captions} />
          <p className={styles.help}>{t.player.help}</p>
          <ol
            ref={listRef}
            className={[styles.lines, started ? styles.following : ""].join(" ")}
            aria-label={t.caption.label}
          >
            {segments.map((segment) => {
              const lineMarks = marks.get(segment.id) ?? [];
              const termIds = [...new Set(lineMarks.map((mark) => mark.id))];
              const translation = translations[segment.id];
              const active = segment.id === activeId;
              const passed = activeId !== null && segment.id < activeId;
              const timeLabel = formatTime(segment.start);
              return (
                <li
                  key={segment.id}
                  className={[styles.line, active ? styles.active : "", passed ? styles.passed : ""].join(" ")}
                  aria-current={active ? "true" : undefined}
                  data-testid="caption-line"
                  data-line={segment.id}
                >
                  <button
                    type="button"
                    className={styles.at}
                    onClick={() => seek(segment)}
                    aria-label={t.player.playFrom.replace("{time}", timeLabel)}
                    disabled={!ready}
                  >
                    <Icon name="play" size={10} />
                    <span dir="ltr">{timeLabel}</span>
                  </button>
                  <CaptionLine
                    key={reveal[segment.id] ?? 0}
                    text={segment.text}
                    final
                    animate={(reveal[segment.id] ?? 0) > 0}
                    marks={lineMarks}
                    freshMarks={fresh[segment.id] ?? []}
                    onMarkClick={openWord}
                    translation={translation?.status === "done" ? translation.text : undefined}
                    translationLang="en"
                    translationState={
                      !showEnglish
                        ? "none"
                        : translation?.status === "done"
                          ? "ready"
                          : translation?.status === "pending"
                            ? "pending"
                            : "failed"
                    }
                    translationLines={expectedEnglishLines(segment.text)}
                  />
                  {termIds.length > 0 ? (
                    <p className={styles.chips} data-testid="term-chips">
                      {t.player.heritageTerms}{" "}
                      {termIds.map((termId, index) => (
                        // The comma is real text, so two names never read as
                        // one word when the line is copied or read aloud.
                        <Fragment key={termId}>
                          {index > 0 ? ", " : null}
                          <button
                            type="button"
                            className={styles.chip}
                            data-testid="term-chip"
                            onClick={() => openWord(termId)}
                          >
                            {termById(termId)?.transliteration ?? termId}
                          </button>
                        </Fragment>
                      ))}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {translationNote ? (
            <p className={styles.note} role="alert">
              {t.player.englishMissing.replace("{reason}", translationNote)}
            </p>
          ) : null}
          {about ? <div className={styles.about}>{about}</div> : null}
          <div className={styles.controlSpace} />
        </Sheet>
        <div className={styles.control}>
          <button
            type="button"
            className={styles.play}
            onClick={toggle}
            disabled={!ready}
            aria-label={playing ? t.player.pause : t.player.play}
            data-testid="play-button"
          >
            {audioState === "loading" ? (
              <Mark width={22} state="loading" decorative />
            ) : (
              <Icon name={playing ? "pause" : "play"} size={16} />
            )}
            <span aria-hidden="true">{playing ? t.player.pause : t.player.play}</span>
          </button>
        </div>
      </main>
      {audioUrl ? (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="auto"
          className={styles.audio}
          onPlay={() => {
            setPlaying(true);
            setStarted(true);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => {
            setPlaying(false);
            onAudioError?.();
          }}
          onSeeked={syncToAudio}
          onTimeUpdate={() => {
            if (!playing) syncToAudio();
          }}
          onLoadedMetadata={(event) => {
            const seconds = event.currentTarget.duration;
            if (Number.isFinite(seconds) && seconds > 0) setLength(seconds);
          }}
        />
      ) : null}
      <DragSheet open={term !== undefined} onClose={closeWord} label={term?.transliteration ?? ""}>
        {term ? <WordInfo term={term} /> : null}
      </DragSheet>
    </SheetHost>
  );
}
