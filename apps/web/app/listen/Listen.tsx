"use client";

// The Listen screen (brief Part 3.3): a black top, the living gradient
// with the Rawi mark as the voice meter, and the white sheet with large
// Arabic captions and English under each line. Stop, then save as a Voice
// card. The engine is lib/live and the parts are the design system's
// (components/ui); this file puts them together.

import {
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
  Banner,
  Button,
  CaptionLine,
  CaptionList,
  ErrorState,
  flyTo,
  formatNumber,
  Icon,
  IconButton,
  Mark,
  type MarkHandle,
  type MarkState,
  RollingNumber,
  Sheet,
} from "@/components/ui";
import { duration, mark as markTokens, num, size } from "@/design/tokens";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { Strings } from "@/i18n/strings.en";
import { hrefOf } from "@/lib/app/screens";
import {
  handOverRecording,
  type LiveActivity,
  type LiveLine,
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
import styles from "./Listen.module.css";
import {
  englishReserve,
  ListenSession,
  listenItems,
  marksOf,
  termIdsOf,
  wordsBefore,
} from "./session";
import type { LineTranslation, SendBatch, TranslationHealth } from "./translation";

const WORD_MS = num(duration.captionWord);
const GAP_MS = num(duration.captionWordGap);
// A new heritage word lights up for this long before it flies.
const GLOW_LEAD_MS = 300;
// English text at 17 px averages about half its size per letter.
const ENGLISH_CHAR_PX = 8.6;
// Banners shown at once; the rest wait their turn.
const MAX_BANNERS = 2;
// A warm model answers within a second; only a longer wake gets its banner,
// so a quick answer never flashes one.
export const WAKING_BANNER_MS = 1200;
// The meter is the size of the mark on Welcome. On a screen shorter than
// 500 px, such as a phone on its side, it shrinks to the short size, so it
// fits between the header and the sheet (docs/design/README.md, rule 13).
const METER_WIDTH = parseFloat(size.markWelcome.value);
const METER_WIDTH_SHORT = parseFloat(size.markShort.value);
const SHORT_SCREEN = "(max-height: 499px)";

function isShortScreen(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(SHORT_SCREEN).matches;
}

function watchShortScreen(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(SHORT_SCREEN);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

// Pages render upright on the server; a short screen shows once it hydrates.
const tallOnServer = () => false;

// The mark and the gradient read a loudness (RMS) and open between the
// meter's floor and ceiling. Listen hands them the voice above the room
// (the engine's level, 0 to 1) in that form instead, so they open with the
// voice whatever the phone's microphone level: the room keeps them flat,
// a voice 30 dB over it opens them fully.
export function meterLoudness(level: number): number {
  if (!(level > 0)) return 0;
  const floor = num(markTokens.meterFloor);
  const ceiling = num(markTokens.meterCeiling);
  return 10 ** ((floor + Math.min(1, level) * (ceiling - floor)) / 20);
}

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

export function statusOf(snapshot: LiveSnapshot): StatusKey {
  if (snapshot.state === "stopped" && (snapshot.lines.length > 0 || snapshot.endedBy !== null)) {
    return "stopped";
  }
  return STATUS_BY_ACTIVITY[snapshot.activity];
}

// What CaptionLine shows under a line: nothing once English is off.
export function englishStateOf(
  english: LineTranslation | undefined,
  health: TranslationHealth,
): "none" | "pending" | "ready" | "failed" {
  if (english?.status === "done") return "ready";
  if (health === "unavailable" || health === "spent") return "none";
  if (english?.status === "failed") return "failed";
  return "pending";
}

type Note = { key: string; tone: "info" | "waking" | "offline" | "error"; text: string };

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
  // The Voice card maker (thread E) takes the recording from
  // lib/live/handoff.ts as it opens. Listen offers it only once that screen
  // is in (lib/app/screens.ts), and keeps no audio before then.
  const cardHref = hrefOf("voiceCardNew");
  // Saved captions are placeholders, not what was said, so they never make
  // a Voice card, and no audio is kept for one.
  const captioner = useLiveCaptioner({
    asrUrl,
    transport,
    keepAudio: !saved && cardHref !== null,
    keepSeconds: CARD_SECONDS,
    ...engine,
  });
  const snapshot = useLiveSnapshot(captioner);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [session, setSession] = useState(() => new ListenSession(0, { onChange: refresh, send: translate }));
  const [permission, setPermission] = useState<MicrophonePermission | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [card, setCard] = useState<{ session: number; part: CardPart } | null>(null);
  const [charsPerLine, setCharsPerLine] = useState(40);
  const passport = usePassport();
  const flying = useSyncExternalStore(session.subscribeFlights, session.getFlights, session.getFlights);
  const short = useSyncExternalStore(watchShortScreen, isShortScreen, tallOnServer);

  const markRef = useRef<MarkHandle>(null);
  const backdropRef = useRef<BackdropHandle>(null);
  const passportRef = useRef<HTMLSpanElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const markState = markStateOf(snapshot);
  const markStateRef = useRef(markState);

  const running =
    snapshot.state === "starting" ||
    snapshot.state === "listening" ||
    snapshot.state === "interrupted" ||
    snapshot.state === "stopping";

  // Opening Listen wakes the speech model (brief Part 5: only Listen, a
  // Majlis, recording or uploading wake it).
  useEffect(() => {
    captioner.warmUp();
  }, [captioner]);

  useEffect(() => watchMicrophonePermission(setPermission), []);

  useEffect(() => () => session.dispose(), [session]);

  // The voice drives the mark and the living gradient with the same
  // loudness, 50 times a second, without a render, from the first frame
  // the microphone sends. The engine sends a silent frame when the audio
  // stops, so both come to rest.
  useLoudness(captioner, (frame) => {
    const loudness = meterLoudness(frame.level);
    if (markStateRef.current === "meter") markRef.current?.setLoudness(loudness);
    backdropRef.current?.setLoudness(loudness);
  });

  // Leaving the meter, the mark settles to its still shape.
  useEffect(() => {
    markStateRef.current = markState;
    if (markState === "open") markRef.current?.setAngle(45);
    if (markState === "folded") markRef.current?.setAngle(0);
  }, [markState]);

  // The waking banner waits a moment, then shows for the rest of the wake.
  // serviceSince names the wake, so a new wake waits again.
  const wake = snapshot.service === "waking" ? snapshot.serviceSince : null;
  const [longWake, setLongWake] = useState<number | null>(null);
  useEffect(() => {
    if (wake === null) return;
    const timer = setTimeout(() => setLongWake(wake), WAKING_BANNER_MS);
    return () => clearTimeout(timer);
  }, [wake]);
  const wakingLong = wake !== null && longWake === wake;

  // The clock in the sheet header.
  const tick = useEffectEvent(() => setElapsed(Math.floor(captioner.getElapsed())));
  useEffect(() => {
    const first = setTimeout(tick, 0);
    const timer = running ? setInterval(tick, 500) : null;
    return () => {
      clearTimeout(first);
      if (timer !== null) clearInterval(timer);
    };
  }, [running]);

  // Each final line, once: English for it, and its heritage words into the
  // Word passport (never a line still being heard). A word new to the
  // passport lights up as it arrives, then flies to the passport icon, and
  // the counter rolls as it lands.
  const handleLines = useEffectEvent(() => {
    const travel = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const arrived = session.unseen(snapshot.lines);
    // The lines of one piece arrive together and ask for English together.
    session.translations.addAll(arrived.map((line) => ({ id: line.id, text: line.text })));
    for (const line of arrived) {
      // Saved captions are placeholders, not what was said: nothing heard.
      if (saved) continue;
      const marks = marksOf(line);
      const ids = termIdsOf(marks);
      if (ids.length === 0) continue;
      const fresh = ids.filter((id) => !hasWord(id));
      session.setNewWords(line.id, fresh);
      // Counted as flying before the passport grows, so the counter never
      // shows a word before it lands.
      if (travel) session.addFlights(fresh.length);
      const added = collect(ids, "listen");
      if (travel && added.length !== fresh.length) session.addFlights(added.length - fresh.length);
      for (const id of added) {
        const mark = marks.find((m) => m.id === id);
        if (mark === undefined) continue;
        const word = line.text.slice(mark.start, mark.end);
        const land = () => {
          if (travel) session.addFlights(-1);
          setAnnouncement(t.passport.added.replace("{term}", word));
        };
        const arrives = wordsBefore(line.text, mark.start) * GAP_MS + WORD_MS;
        session.later(() => {
          const source = termElement(session.id, line.id, id);
          if (!travel || source === null || passportRef.current === null) {
            land();
            return;
          }
          void flyTo(source, passportRef.current).then(land);
        }, arrives + GLOW_LEAD_MS);
      }
    }
  });
  useEffect(() => handleLines(), [snapshot.lines, session]);

  // Once the session ends, the English still on its way is asked for at
  // once, and a line still without it a few seconds later says it could
  // not be translated (translation.ts). Start again makes a new session,
  // and the engine is starting before that session first renders.
  const ended = snapshot.state === "stopping" || snapshot.state === "stopped" || snapshot.state === "error";
  useEffect(() => {
    if (ended) session.translations.finish();
  }, [ended, session]);

  // English that could not be fetched while offline is asked for again.
  useEffect(() => {
    const online = () => session.translations.retryNow();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [session]);

  // The part of the session a Voice card holds, ready before the tap so
  // the tap can hand it over and navigate at once.
  useEffect(() => {
    if (saved || snapshot.state !== "stopped" || snapshot.lines.length === 0) return;
    let cancelled = false;
    void cardPart(snapshot.lines, captioner.getRecording()).then((part) => {
      if (!cancelled) setCard(part === null ? null : { session: session.id, part });
    });
    return () => {
      cancelled = true;
    };
  }, [saved, snapshot.state, snapshot.lines, captioner, session]);

  // How much English fits on a line, for the space kept under each
  // caption; and the height of the controls, which float over the bottom of
  // the captions.
  useEffect(() => {
    const sheet = sheetRef.current;
    const controls = controlsRef.current;
    if (sheet === null || controls === null || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      // The controls have the page margin on both sides. It is 18 px, more
      // beside a notch, so it is read as laid out, not from the token
      // (docs/design/README.md, rule 12).
      const margin = parseFloat(getComputedStyle(controls).paddingInlineStart) || 18;
      const width = sheet.clientWidth - 2 * margin;
      if (width > 0) setCharsPerLine(Math.floor(width / ENGLISH_CHAR_PX));
      sheet.style.setProperty("--controls-height", `${controls.offsetHeight}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    observer.observe(controls);
    return () => observer.disconnect();
  }, []);

  const start = () => {
    setSession(new ListenSession(session.id + 1, { onChange: refresh, send: translate }));
    setCard(null);
    // Straight from the tap: iPhone Safari starts audio only inside one.
    void captioner.start({ kind: "microphone" });
  };

  const saveCard = () => {
    if (card === null) return;
    handOverRecording({ ...card.part, modelId: snapshot.modelId, from: "listen" });
  };

  const items = listenItems(snapshot.lines, snapshot.missed);
  const health = session.translations.health;
  const shownWords = Math.max(0, passport.words.length - flying);
  const cardReady = cardHref !== null && card !== null && card.session === session.id && snapshot.state === "stopped";
  const notes = notesFor({ t, plural, snapshot, saved, running, health, cardReady, elapsed, wakingLong });
  const showPermissionHint =
    permission === "prompt" && !running && snapshot.lines.length === 0 && snapshot.error === null;
  const heard = running && (snapshot.phrase !== null || snapshot.pending.length > 0);
  const failed = snapshot.error !== null && items.length === 0;
  const lastLine = snapshot.lines.at(-1);

  return (
    <div className={styles.screen}>
      <div className={`${styles.top} on-dark`}>
        <div className={styles.backdrop}>
          <Backdrop ref={backdropRef} gradient="homeTop" grain="dark" alive />
        </div>
        <header className={styles.topRow}>
          <IconButton
            href={hrefOf("home") ?? "/"}
            name="back"
            label={t.listen.backHome}
            tone="onDark"
            className="flip-rtl"
          />
          <h1 className={styles.title}>{t.listen.title}</h1>
          <span ref={passportRef} className={styles.passport} data-testid="listen-passport" data-count={shownWords}>
            <Icon name="passport" size={17} />
            <RollingNumber value={shownWords} rollIn={false} label={plural(t.passport.counterLabel, shownWords)} />
          </span>
        </header>
        <div className={styles.meter} data-testid="listen-mark" data-state={markState}>
          <Mark
            ref={markRef}
            width={short ? METER_WIDTH_SHORT : METER_WIDTH}
            state={markState}
            decorative
          />
        </div>
      </div>

      <Sheet className={styles.sheet} labelledBy="listen-status">
        <div ref={sheetRef} className={styles.sheetBody}>
          <div className={styles.sheetHeader}>
            <p
              id="listen-status"
              className={styles.status}
              role="status"
              data-testid="listen-status"
              data-activity={snapshot.activity}
              data-state={snapshot.state}
            >
              {t.listen.status[statusOf(snapshot)]}
            </p>
            <RollingNumber
              className={styles.timer}
              value={elapsed}
              format="time"
              rollIn={false}
              label={`${t.listen.timer}: ${formatNumber(elapsed, "time")}`}
            />
          </div>

          <CaptionList className={styles.captions} label={t.listen.captions} announce={lastLine?.text}>
            {failed && snapshot.error !== null ? (
              <ErrorState
                title={t.listen.errors[snapshot.error]}
                text={snapshot.error === "permission_denied" ? t.listen.errorHelp.permission_denied : undefined}
              />
            ) : null}
            {items.length === 0 && !failed && !heard ? (
              <div className={styles.empty} data-testid="listen-empty">
                <p className={styles.emptyLead}>{t.listen.hint.idle}</p>
                {!running ? <p className={styles.emptyNote}>{t.listen.hint.privacy}</p> : null}
              </div>
            ) : null}
            {items.map((item) =>
              item.kind === "line" ? (
                <Line
                  key={`${session.id}-${item.key}`}
                  session={session}
                  line={item.line}
                  saved={saved}
                  english={session.translations.get(item.line.id)}
                  health={health}
                  reserve={englishReserve(item.line.text, charsPerLine)}
                />
              ) : (
                <p key={`${session.id}-${item.key}`} className={styles.missed} data-testid="listen-missed">
                  {t.listen.hint.missed}
                </p>
              ),
            )}
            {heard ? (
              <div className={styles.heard} data-testid="listen-heard" aria-hidden="true">
                <CaptionLine text="" />
              </div>
            ) : null}
            <div className={styles.spacer} aria-hidden="true" />
          </CaptionList>

          <div className={styles.controls} ref={controlsRef}>
            {notes.slice(0, MAX_BANNERS).map((note) => (
              <div key={note.key} data-testid={`listen-note-${note.key}`}>
                <Banner tone={note.tone}>{note.text}</Banner>
              </div>
            ))}
            {showPermissionHint ? <p className={styles.note}>{t.listen.hint.permissionPrompt}</p> : null}
            <Controls
              t={t}
              snapshot={snapshot}
              cardHref={cardReady ? cardHref : null}
              onStart={start}
              onStop={() => void captioner.stop()}
              onResume={() => void captioner.resume()}
              onSaveCard={saveCard}
            />
          </div>
        </div>
      </Sheet>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}

// The caption's copy of a heritage word, to fly from.
function termElement(sessionId: number, lineId: number, termId: string): HTMLElement | null {
  const line = document.querySelector(`[data-listen-line="${sessionId}-${lineId}"]`);
  if (line === null) return null;
  for (const element of line.querySelectorAll<HTMLElement>("[data-term-id]")) {
    if (element.dataset.termId === termId) return element;
  }
  return null;
}

type LineProps = {
  session: ListenSession;
  line: LiveLine;
  saved: boolean;
  english: LineTranslation | undefined;
  health: TranslationHealth;
  // Lines of English to keep free until it arrives.
  reserve: number;
};

function Line({ session, line, saved, english, health, reserve }: LineProps) {
  const marks = marksOf(line);
  // Before the line is handled the passport has not changed yet, so the
  // words it lacks are the ones this line brings.
  const fresh = saved ? [] : (session.newWordsOf(line.id) ?? termIdsOf(marks).filter((id) => !hasWord(id)));
  const englishState = englishStateOf(english, health);
  return (
    <div
      className={styles.line}
      data-listen-line={`${session.id}-${line.id}`}
      data-english={englishState}
      data-testid="listen-line"
    >
      <CaptionLine
        text={line.text}
        final
        translation={english?.status === "done" ? english.text : undefined}
        translationLang="en"
        translationState={englishState}
        translationLines={reserve}
        marks={marks}
        freshMarks={fresh}
      />
    </div>
  );
}

type NotesInput = {
  t: Strings;
  plural: ReturnType<typeof useLanguage>["plural"];
  snapshot: LiveSnapshot;
  saved: boolean;
  running: boolean;
  health: TranslationHealth;
  cardReady: boolean;
  elapsed: number;
  // The model has been waking for longer than WAKING_BANNER_MS.
  wakingLong: boolean;
};

// The banners over the controls, most important first.
export function notesFor(input: NotesInput): Note[] {
  const { t, plural, snapshot, saved, running, health, cardReady, elapsed, wakingLong } = input;
  const notes: Note[] = [];
  const minutes = (seconds: number) => Math.round(seconds / 60);
  if (snapshot.error !== null && snapshot.lines.length > 0) {
    notes.push({ key: "error", tone: "error", text: t.listen.errors[snapshot.error] });
  }
  if (snapshot.noSignal) notes.push({ key: "signal", tone: "error", text: t.listen.hint.noSignal });
  if (snapshot.activity === "no_connection") {
    notes.push({
      key: "connection",
      tone: "offline",
      text: running ? t.listen.hint.noConnectionListening : t.listen.hint.noConnectionIdle,
    });
  }
  if (wakingLong && snapshot.service === "waking" && snapshot.error === null) {
    notes.push({ key: "waking", tone: "waking", text: t.listen.hint.waking });
  }
  if (saved) notes.push({ key: "saved", tone: "info", text: t.listen.hint.savedCaptions });
  if (snapshot.state === "interrupted" && !snapshot.needsTap) {
    notes.push({ key: "paused", tone: "info", text: t.listen.hint.paused });
  }
  if (running && snapshot.wakeLock === "refused") {
    notes.push({ key: "screen", tone: "info", text: t.listen.hint.screenOnRefused });
  }
  if (running && snapshot.wakeLock === "unsupported") {
    notes.push({ key: "screen", tone: "info", text: t.listen.hint.screenOnUnsupported });
  }
  if (snapshot.state === "stopped" && snapshot.endedBy === "no_speech") {
    notes.push({ key: "ended", tone: "info", text: plural(t.listen.ended.noSpeech, minutes(QUIET_STOP_SECONDS)) });
  }
  if (snapshot.state === "stopped" && snapshot.endedBy === "max_length") {
    notes.push({ key: "ended", tone: "info", text: plural(t.listen.ended.maxLength, minutes(SESSION_LIMIT_SECONDS)) });
  }
  if (snapshot.lines.length > 0 && health !== "working") {
    const text = {
      unavailable: t.listen.hint.englishUnavailable,
      limited: t.listen.hint.englishLimited,
      offline: t.listen.hint.englishOffline,
      spent: t.listen.hint.englishSpent,
    }[health];
    notes.push({ key: "english", tone: "info", text });
  }
  if (cardReady && elapsed > CARD_SECONDS) {
    notes.push({ key: "card", tone: "info", text: t.listen.hint.cardFirstMinute });
  }
  return notes;
}

type ControlsProps = {
  t: Strings;
  snapshot: LiveSnapshot;
  /** Where Save as Voice card leads, while there is a card to save. */
  cardHref: string | null;
  onStart(): void;
  onStop(): void;
  onResume(): void;
  onSaveCard(): void;
};

function Controls({ t, snapshot, cardHref, onStart, onStop, onResume, onSaveCard }: ControlsProps) {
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
        {cardHref !== null ? (
          <Button variant="dark" block icon="voiceCard" href={cardHref} onClick={onSaveCard}>
            {t.listen.actions.saveCard}
          </Button>
        ) : null}
        <Button
          variant={cardHref !== null ? "textDark" : "dark"}
          block
          icon={cardHref !== null ? undefined : "mic"}
          onClick={onStart}
        >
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
