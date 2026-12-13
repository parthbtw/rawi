"use client";

// The Listen screen (brief Part 3.3): a black top, the living gradient
// with the Rawi mark as the voice meter, and the white sheet with large
// Arabic captions and English under each line. Stop, then save as a Voice
// card. The engine is lib/live; this file only draws it.

import {
  type CSSProperties,
  Fragment,
  memo,
  useEffect,
  useEffectEvent,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Backdrop,
  type BackdropHandle,
  Button,
  formatNumber,
  Icon,
  IconButton,
  Mark,
  type MarkHandle,
  type MarkState,
  RollingNumber,
  Sheet,
} from "@/components/ui";
import { duration, easing, num } from "@/design/tokens";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { Strings } from "@/i18n/strings.en";
import {
  handOverRecording,
  type LiveActivity,
  type LiveOptions,
  type LiveSnapshot,
  type MicrophonePermission,
  QUIET_STOP_SECONDS,
  SESSION_LIMIT_SECONDS,
  savedCaptionsTransport,
  useLiveCaptioner,
  useLiveSnapshot,
  useLoudness,
  watchMicrophonePermission,
} from "@/lib/live";
import { collect, hasWord } from "@/lib/passport/store";
import { usePassport } from "@/lib/passport/usePassport";
import { CARD_SECONDS, type CardPart, cardPart } from "./card";
import { flyToPassport, prefersReducedMotion } from "./flight";
import styles from "./Listen.module.css";
import { englishReserve, glowAsRms, ListenSession, listenItems, partsOf } from "./session";
import type { LineTranslation, SendBatch } from "./translation";
import { type CaptionWord, termIds } from "./words";

// The Voice card maker (thread E). It takes the recording from
// lib/live/handoff.ts as it opens.
export const CARD_ROUTE = "/card/new";

const WORD_MS = num(duration.captionWord);
const GAP_MS = num(duration.captionWordGap);
const FLY_MS = num(duration.heritageFly);
// A wake that runs longer than this gets a note that it can take minutes.
const LONG_WAKE_MS = 20_000;
// English text at 17 px averages about half its size per letter.
const ENGLISH_CHAR_PX = 8.6;

type StatusKey = keyof Strings["listen"]["status"];

const STATUS_BY_ACTIVITY: Record<LiveActivity, StatusKey> = {
  off: "off",
  ready: "ready",
  waking: "waking",
  starting: "starting",
  listening: "listening",
  hearing: "listening",
  captioning: "listening",
  paused: "paused",
  no_connection: "noConnection",
  finishing: "finishing",
  error: "error",
};

// The mark is the voice meter while the microphone is open and the
// loading state while the model wakes; never a spinner.
export function markStateOf(snapshot: Pick<LiveSnapshot, "state" | "activity">): MarkState {
  if (snapshot.state === "listening") return "meter";
  if (snapshot.state === "starting" || snapshot.state === "stopping") return "loading";
  if (snapshot.state === "interrupted" || snapshot.state === "error") return "folded";
  if (snapshot.activity === "waking") return "loading";
  if (snapshot.activity === "no_connection") return "folded";
  return "open";
}

function statusOf(snapshot: LiveSnapshot): StatusKey {
  if (snapshot.state === "stopped" && (snapshot.lines.length > 0 || snapshot.endedBy !== null)) {
    return "stopped";
  }
  return STATUS_BY_ACTIVITY[snapshot.activity];
}

type Note = { key: string; text: string; alert?: boolean };

export type ListenProps = {
  asrUrl: string | null;
  // Saved captions instead of the speech service: preview builds, which
  // the service does not answer, and builds without its address.
  saved: boolean;
  // Tests replace the engine's audio source and the translate route.
  engine?: Partial<LiveOptions>;
  translate?: SendBatch;
};

export function Listen({ asrUrl, saved, engine, translate }: ListenProps) {
  const { t, plural } = useLanguage();
  const [transport] = useState(() => (saved ? savedCaptionsTransport() : undefined));
  const captioner = useLiveCaptioner({
    asrUrl,
    transport,
    keepAudio: true,
    keepSeconds: CARD_SECONDS,
    ...engine,
  });
  const snapshot = useLiveSnapshot(captioner);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [session, setSession] = useState(
    () => new ListenSession(0, { onChange: refresh, send: translate, reveal: { wordMs: WORD_MS, gapMs: GAP_MS } }),
  );
  const [permission, setPermission] = useState<MicrophonePermission | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [wakingLong, setWakingLong] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [card, setCard] = useState<{ session: number; part: CardPart } | null>(null);
  const [charsPerLine, setCharsPerLine] = useState(40);
  const passport = usePassport();
  const flying = useSyncExternalStore(session.subscribeFlights, session.getFlights, session.getFlights);

  const markRef = useRef<MarkHandle>(null);
  const backdropRef = useRef<BackdropHandle>(null);
  const passportRef = useRef<HTMLSpanElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const markState = markStateOf(snapshot);
  const markStateRef = useRef(markState);

  const running =
    snapshot.state === "starting" ||
    snapshot.state === "listening" ||
    snapshot.state === "interrupted" ||
    snapshot.state === "stopping";

  // Opening Listen wakes the speech model (brief Part 3: only Listen, a
  // Majlis, recording or uploading wake it).
  useEffect(() => {
    captioner.warmUp();
  }, [captioner]);

  useEffect(() => watchMicrophonePermission(setPermission), []);

  useEffect(() => () => session.dispose(), [session]);

  // The voice drives the mark and the glow of the gradient, 50 times a
  // second, without a render.
  useLoudness(captioner, (frame) => {
    if (markStateRef.current === "meter") markRef.current?.setLoudness(frame.rms);
    backdropRef.current?.setLoudness(glowAsRms(frame.glow));
  });

  // Leaving the meter, the mark settles to its still shape.
  useEffect(() => {
    markStateRef.current = markState;
    if (markState === "open") markRef.current?.setAngle(45);
    if (markState === "folded") markRef.current?.setAngle(0);
  }, [markState]);

  // The clock under the sheet title, and the note for a long wake.
  const tick = useEffectEvent(() => {
    setElapsed(Math.floor(captioner.getElapsed()));
    const { service, serviceSince } = captioner.getSnapshot();
    setWakingLong(
      service === "waking" && serviceSince !== null && performance.now() - serviceSince > LONG_WAKE_MS,
    );
  });
  const ticking = running || snapshot.service === "waking";
  useEffect(() => {
    const first = setTimeout(tick, 0);
    const timer = ticking ? setInterval(tick, 500) : null;
    return () => {
      clearTimeout(first);
      if (timer !== null) clearInterval(timer);
    };
  }, [ticking]);

  // Each final line, once: English for it, and its heritage words into the
  // Word passport. A word new to the passport flies to its icon when the
  // reveal reaches it, and the counter rolls as it lands.
  const handleLines = useEffectEvent(() => {
    const reduced = prefersReducedMotion();
    for (const line of session.fresh(snapshot.lines)) {
      session.translations.add({ id: line.id, text: line.text });
      // Saved captions are placeholders, not what was said: nothing heard.
      if (saved) continue;
      const parts = partsOf(line);
      const ids = termIds(parts);
      const fresh = ids.filter((id) => !hasWord(id));
      // Counted as flying before the passport grows, so the counter never
      // shows a word before it lands.
      if (!reduced) session.addFlights(fresh.length);
      const added = collect(ids, "listen");
      if (!reduced && added.length !== fresh.length) session.addFlights(added.length - fresh.length);
      if (added.length === 0) continue;
      const starts = session.reveal.wordStarts(line);
      for (const id of added) {
        const index = parts.findIndex((part) => part.termStart && part.termId === id);
        const word = parts[index]?.text ?? "";
        const at = (starts[index] ?? line.arrivedAt) + WORD_MS;
        session.later(() => {
          const element = document.querySelector<HTMLElement>(`[data-word="${session.id}-${line.id}-${index}"]`);
          const land = () => {
            if (!reduced) session.addFlights(-1);
            setAnnouncement(t.listen.wordAdded.replace("{word}", word));
          };
          if (reduced || element === null || passportRef.current === null) {
            land();
            return;
          }
          void flyToPassport(element, passportRef.current, {
            durationMs: FLY_MS,
            easing: easing.standard.value,
            className: styles.fly,
          }).then(land);
        }, at - performance.now());
      }
    }
  });
  useEffect(() => handleLines(), [snapshot.lines, session]);

  // English that could not be fetched while offline is asked for again.
  useEffect(() => {
    const online = () => session.translations.retryNow();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [session]);

  // The part of the session a Voice card holds, ready before the tap so
  // the tap can hand it over and navigate at once.
  useEffect(() => {
    if (snapshot.state !== "stopped" || snapshot.lines.length === 0) return;
    let cancelled = false;
    void cardPart(snapshot.lines, captioner.getRecording()).then((part) => {
      if (!cancelled) setCard(part === null ? null : { session: session.id, part });
    });
    return () => {
      cancelled = true;
    };
  }, [snapshot.state, snapshot.lines, captioner, session]);

  // How much English fits on a line, for the space kept under each caption.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller === null) return;
    const measure = () => {
      const style = getComputedStyle(scroller);
      const width =
        scroller.clientWidth - parseFloat(style.paddingLeft || "0") - parseFloat(style.paddingRight || "0");
      if (width > 0) setCharsPerLine(Math.floor(width / ENGLISH_CHAR_PX));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  // The controls float over the bottom of the sheet; the captions keep
  // clear of them.
  useEffect(() => {
    const controls = controlsRef.current;
    const scroller = scrollerRef.current;
    if (controls === null || scroller === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      scroller.style.setProperty("--controls-height", `${controls.offsetHeight}px`);
    });
    observer.observe(controls);
    return () => observer.disconnect();
  }, []);

  // The newest line stays in view while the reader is at the bottom.
  const items = listenItems(snapshot.lines, snapshot.missed);
  const lastKey = items.at(-1)?.key ?? "";
  const englishDone = items.filter(
    (item) => item.kind === "line" && session.translations.get(item.line.id)?.status === "done",
  ).length;
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller === null || !stickRef.current) return;
    scroller.scrollTo({
      top: scroller.scrollHeight,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [lastKey, englishDone, snapshot.phrase, snapshot.pending.length]);

  const onScroll = () => {
    const scroller = scrollerRef.current;
    if (scroller === null) return;
    stickRef.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 64;
  };

  const start = () => {
    const next = new ListenSession(session.id + 1, {
      onChange: refresh,
      send: translate,
      reveal: { wordMs: WORD_MS, gapMs: GAP_MS },
    });
    setSession(next);
    setCard(null);
    stickRef.current = true;
    // Straight from the tap: iPhone Safari starts audio only inside one.
    void captioner.start({ kind: "microphone" });
  };

  const saveCard = () => {
    if (card === null) return;
    handOverRecording({ ...card.part, modelId: snapshot.modelId, from: "listen" });
  };

  const status = t.listen.status[statusOf(snapshot)];
  const shownWords = Math.max(0, passport.words.length - flying);
  const health = session.translations.health;
  const minutes = (seconds: number) => Math.round(seconds / 60);

  const notes: Note[] = [];
  if (snapshot.error !== null) {
    notes.push({ key: "error", text: t.listen.errors[snapshot.error], alert: true });
  }
  if (snapshot.noSignal) notes.push({ key: "signal", text: t.listen.hint.noSignal, alert: true });
  if (saved) notes.push({ key: "saved", text: t.listen.hint.savedCaptions });
  if (wakingLong && snapshot.service === "waking") notes.push({ key: "waking", text: t.listen.hint.wakingLong });
  if (snapshot.activity === "no_connection") {
    notes.push({
      key: "connection",
      text: running ? t.listen.hint.noConnectionListening : t.listen.hint.noConnectionIdle,
    });
  }
  if (snapshot.state === "interrupted" && !snapshot.needsTap) {
    notes.push({ key: "paused", text: t.listen.hint.paused });
  }
  if (running && snapshot.wakeLock === "refused") {
    notes.push({ key: "screen", text: t.listen.hint.screenOnRefused });
  }
  if (running && snapshot.wakeLock === "unsupported") {
    notes.push({ key: "screen", text: t.listen.hint.screenOnUnsupported });
  }
  if (snapshot.state === "stopped" && snapshot.endedBy === "no_speech") {
    notes.push({ key: "ended", text: plural(t.listen.ended.noSpeech, minutes(QUIET_STOP_SECONDS)) });
  }
  if (snapshot.state === "stopped" && snapshot.endedBy === "max_length") {
    notes.push({ key: "ended", text: plural(t.listen.ended.maxLength, minutes(SESSION_LIMIT_SECONDS)) });
  }
  if (snapshot.lines.length > 0 && health !== "working") {
    const text = {
      unavailable: t.listen.hint.englishUnavailable,
      limited: t.listen.hint.englishLimited,
      offline: t.listen.hint.englishOffline,
    }[health];
    notes.push({ key: "english", text });
  }
  const cardReady = card !== null && card.session === session.id && snapshot.state === "stopped";
  if (cardReady && elapsed > CARD_SECONDS) {
    notes.push({ key: "card", text: t.listen.hint.cardFirstMinute });
  }
  const showPermissionHint = permission === "prompt" && !running && snapshot.lines.length === 0;
  const waiting = running && (snapshot.phrase !== null || snapshot.pending.length > 0);

  return (
    <div className={styles.screen}>
      <div className={`${styles.top} on-dark`}>
        <div className={styles.backdrop}>
          <Backdrop ref={backdropRef} gradient="homeTop" grain="dark" alive />
        </div>
        <header className={styles.topRow}>
          <IconButton href="/" name="back" label={t.listen.backHome} tone="onDark" className="flip-rtl" />
          <h1 className={styles.title}>{t.listen.title}</h1>
          <span
            ref={passportRef}
            className={styles.passport}
            role="img"
            aria-label={plural(t.listen.passportCount, shownWords)}
            data-testid="listen-passport"
            data-count={shownWords}
          >
            <Icon name="passport" size={17} />
            <RollingNumber value={shownWords} rollIn={false} />
          </span>
        </header>
        <div className={styles.meter} data-testid="listen-mark" data-state={markState}>
          <Mark ref={markRef} width={148} state={markState} decorative />
        </div>
      </div>

      <Sheet className={styles.sheet} labelledBy="listen-status">
        <div className={styles.sheetHeader}>
          <p
            id="listen-status"
            className={styles.status}
            role="status"
            data-testid="listen-status"
            data-activity={snapshot.activity}
            data-state={snapshot.state}
          >
            {status}
          </p>
          <span className={styles.timer} aria-label={`${t.listen.timer}: ${formatNumber(elapsed, "time")}`}>
            <RollingNumber value={elapsed} format="time" rollIn={false} />
          </span>
        </div>

        <div className={styles.scroller} ref={scrollerRef} onScroll={onScroll}>
          {items.length === 0 ? (
            <div className={styles.empty}>
              <p className={styles.emptyLead}>{t.listen.hint.idle}</p>
              {!running ? <p className={styles.emptyNote}>{t.listen.hint.privacy}</p> : null}
            </div>
          ) : null}
          <ol className={styles.lines} role="log" aria-label={t.listen.captions} data-testid="listen-lines">
            {items.map((item) =>
              item.kind === "line" ? (
                <CaptionLine
                  key={`${session.id}-${item.key}`}
                  wordKey={`${session.id}-${item.line.id}`}
                  parts={partsOf(item.line)}
                  starts={session.reveal.wordStarts(item.line)}
                  english={session.translations.get(item.line.id)}
                  reserve={
                    health === "unavailable" ? 0 : englishReserve(item.line.text, charsPerLine)
                  }
                />
              ) : (
                <li key={`${session.id}-${item.key}`} className={styles.missed}>
                  {t.listen.hint.missed}
                </li>
              ),
            )}
          </ol>
          {waiting ? (
            <div className={styles.waiting} dir="rtl" aria-hidden="true" data-testid="listen-waiting">
              <Mark width={22} state="loading" decorative />
            </div>
          ) : null}
        </div>

        <div className={styles.controls} ref={controlsRef}>
          {notes.map((note) => (
            <p
              key={note.key}
              className={note.alert ? styles.alert : styles.note}
              role={note.alert ? "alert" : undefined}
              data-testid={`listen-note-${note.key}`}
            >
              {note.text}
            </p>
          ))}
          {showPermissionHint ? <p className={styles.note}>{t.listen.hint.permissionPrompt}</p> : null}
          <Controls
            t={t}
            snapshot={snapshot}
            cardReady={cardReady}
            onStart={start}
            onStop={() => void captioner.stop()}
            onResume={() => void captioner.resume()}
            onSaveCard={saveCard}
          />
        </div>
      </Sheet>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}

type ControlsProps = {
  t: Strings;
  snapshot: LiveSnapshot;
  cardReady: boolean;
  onStart(): void;
  onStop(): void;
  onResume(): void;
  onSaveCard(): void;
};

function Controls({ t, snapshot, cardReady, onStart, onStop, onResume, onSaveCard }: ControlsProps) {
  const { state } = snapshot;
  if (snapshot.needsTap) {
    return (
      <Button variant="dark" block icon="mic" onClick={onResume}>
        {t.listen.actions.keepListening}
      </Button>
    );
  }
  if (state === "starting" || state === "stopping") {
    return (
      <Button variant="dark" block loading>
        {state === "starting" ? t.listen.actions.start : t.listen.actions.stop}
      </Button>
    );
  }
  if (state === "listening" || state === "interrupted") {
    return (
      <Button variant="dark" block icon="stop" onClick={onStop}>
        {t.listen.actions.stop}
      </Button>
    );
  }
  if (state === "stopped" && snapshot.lines.length > 0) {
    return (
      <div className={styles.pair}>
        {cardReady ? (
          <Button variant="dark" block icon="voiceCard" href={CARD_ROUTE} onClick={onSaveCard}>
            {t.listen.actions.saveCard}
          </Button>
        ) : null}
        <Button variant={cardReady ? "textDark" : "dark"} block icon={cardReady ? undefined : "mic"} onClick={onStart}>
          {t.listen.actions.startAgain}
        </Button>
      </div>
    );
  }
  return (
    <Button variant="dark" block icon="mic" onClick={onStart}>
      {state === "error" ? t.listen.actions.tryAgain : t.listen.actions.start}
    </Button>
  );
}

type CaptionLineProps = {
  wordKey: string;
  parts: CaptionWord[];
  starts: readonly number[];
  english: LineTranslation | undefined;
  // Lines of English to keep free until it arrives.
  reserve: number;
};

// One caption line. Its words are laid out in full from the first frame,
// so the line never moves or changes size; each word only goes from
// blurred and clear to sharp at its planned time.
const CaptionLine = memo(function CaptionLine({ wordKey, parts, starts, english, reserve }: CaptionLineProps) {
  const [delays] = useState(() => {
    const now = performance.now();
    return starts.map((start) => Math.round(start - now));
  });
  const reserved = english?.status === "failed" ? 0 : reserve;
  return (
    <li className={styles.line}>
      <p className={`type-caption ${styles.arabic}`} lang="ar" dir="rtl">
        {parts.map((word, index) => {
          const delay = delays[index] ?? 0;
          const settled = delay <= -WORD_MS;
          const classes = [styles.word, word.termId ? styles.term : "", settled ? styles.settled : ""]
            .filter(Boolean)
            .join(" ");
          return (
            <Fragment key={index}>
              {index > 0 ? " " : null}
              <span
                className={classes}
                data-word={`${wordKey}-${index}`}
                data-term={word.termId ?? undefined}
                style={settled ? undefined : ({ "--word-delay": `${delay}ms` } as CSSProperties)}
              >
                {word.text}
              </span>
            </Fragment>
          );
        })}
      </p>
      <p
        className={`type-caption-translation ${styles.english}`}
        lang="en"
        dir="ltr"
        style={{ minHeight: `calc(${reserved} * var(--type-caption-translation-line))` }}
      >
        {english?.status === "done" ? english.text : null}
      </p>
    </li>
  );
});
