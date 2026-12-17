"use client";

import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Backdrop,
  Band,
  Banner,
  Button,
  CaptionLine,
  ChoiceGroup,
  FloatingPill,
  Icon,
  IconButton,
  LoadingState,
  Mark,
  type MarkHandle,
  RollingNumber,
  Sheet,
} from "@/components/ui";
import { type Lang, useLanguage } from "@/i18n/LanguageProvider";
import { SCREENS } from "@/lib/app/screens";
import { formatTime } from "@/lib/clip/samples";
import {
  hasRecording,
  savedCaptionsTransport,
  takeRecording,
  useLiveCaptioner,
  useLiveSnapshot,
  useLoudness,
} from "@/lib/live";
import { publishRecording } from "@/lib/voicecard/client";
import {
  buildDraft,
  type CardDraft,
  detailsProblems,
  editedLineIds,
  linesReady,
  toCreateRequest,
} from "@/lib/voicecard/draft";
import {
  MAX_LINE_CHARS,
  MAX_NAME_CHARS,
  MAX_OFFER_CHARS,
  MAX_PLACE_CHARS,
  MAX_RECORDING_SECONDS,
  RECORDING_LENGTHS,
} from "@/lib/voicecard/limits";
import { LiveWeaver } from "@/lib/voicecard/liveWeave";
import {
  initialMakerState,
  type MakerAction,
  type MakerFields,
  type MakerState,
  type MakerTextField,
  makerReducer,
  type PublishProblem,
  type RecordProblem,
  recordProblemOfLive,
} from "@/lib/voicecard/maker";
import { rememberOwnedCard } from "@/lib/voicecard/owned";
import { flatPattern, type WovenPattern } from "@/lib/voicecard/pattern";
import type { CardKind } from "@/lib/voicecard/types";
import { cardPath, cardUrl } from "@/lib/voicecard/view";
import { CardFace } from "../_parts/CardFace";
import { PatternArt } from "../_parts/PatternArt";
import styles from "./CardMaker.module.css";

// Making a Voice card: choose a card about me or a stall card for a
// business, record up to a minute while the pattern weaves itself, check
// and fix the words, add a name (or the business name and what it sells),
// a place and maybe a WhatsApp number, agree to the consent text and
// publish. Before they agree, nothing is stored and nothing goes to the
// card server: the speech service hears the recording only to write the
// lines, as the screen says. Recording, checking and the details use a
// white sheet with a centred title, outlined pills, white cards on the grey
// band and the recording time as the huge number. Publishing shows the
// finished card.

const WEAVE_EVERY_MS = 400;
const CLOCK_EVERY_MS = 250;

type CardMakerProps = {
  asrUrl: string | null;
  // Placeholder captions instead of the speech service, as on preview builds.
  savedCaptions: boolean;
};

export function CardMaker({ asrUrl, savedCaptions }: CardMakerProps) {
  const { t, lang, plural } = useLanguage();
  const [transport] = useState(() => (savedCaptions ? savedCaptionsTransport() : undefined));
  const live = useLiveCaptioner({
    asrUrl,
    transport,
    keepAudio: true,
    maxSeconds: MAX_RECORDING_SECONDS,
  });
  const snapshot = useLiveSnapshot(live);
  const [state, setState] = useState<MakerState>(() => initialMakerState());
  const dispatch = (action: MakerAction) => setState((current) => makerReducer(current, action));

  // The recorder: the logo in the pill follows the voice.
  const meter = useRef<MarkHandle>(null);
  useLoudness(live, (frame) => {
    meter.current?.setLoudness(frame.rms);
  });

  // A sleeping model can take a while: start waking it as the maker opens.
  useEffect(() => live.warmUp(), [live]);

  const [weaver] = useState(() => new LiveWeaver(() => live.getRecording()));
  const [pattern, setPattern] = useState<WovenPattern>(() => flatPattern());
  const [seconds, setSeconds] = useState(0);
  // The longest recording the person chose; the recorder stops there.
  const [maxSeconds, setMaxSeconds] = useState<number>(MAX_RECORDING_SECONDS);
  const recording = snapshot.state === "starting" || snapshot.state === "listening" || snapshot.state === "interrupted";
  const finishing = snapshot.state === "stopping";

  // While the person speaks, the pattern weaves itself and the clock runs.
  useEffect(() => {
    if (snapshot.state !== "listening") return;
    const weave = window.setInterval(() => {
      void weaver.update().then((next) => {
        if (next) setPattern(next);
      });
    }, WEAVE_EVERY_MS);
    const clock = window.setInterval(() => {
      const elapsed = Math.floor(live.getElapsed());
      setSeconds(Math.min(elapsed, maxSeconds));
      if (elapsed >= maxSeconds) void live.stop();
    }, CLOCK_EVERY_MS);
    return () => {
      window.clearInterval(weave);
      window.clearInterval(clock);
    };
  }, [snapshot.state, weaver, live, maxSeconds]);

  // When the recording ends, by Stop or at the minute, its lines and audio
  // become the draft the person checks.
  const session = useRef<"idle" | "recording">("idle");
  useEffect(() => {
    if (session.current !== "recording" || snapshot.state !== "stopped") return;
    session.current = "idle";
    const audio = live.getRecording();
    void buildDraft({ lines: snapshot.lines, audio, modelId: snapshot.modelId }).then((result) => {
      if (result.ok) setPattern(result.draft.pattern);
      dispatch({ type: "drafted", result });
    });
  }, [snapshot, live]);

  // A recording handed over from Listen ("Save as Voice card") or from
  // Home's pill goes straight to checking. It can be taken only once, so
  // state changes only when there was one: the second run of this effect in
  // development, or a page shown again, keeps what is there, and a newer
  // hand over replaces it. A maker that opens or shows again with a
  // recording waiting says it is weaving until the draft is built, instead
  // of showing the record step, or a card made earlier, for a moment.
  const [receiving, setReceiving] = useState(() => hasRecording());
  const building = useRef(false);
  // A page that Next kept mounted and shows again runs its layout effects
  // before the browser paints, so a recording waiting by then shows the
  // weaving sheet from the first frame instead of the step it was on. State
  // set in a layout effect is React's documented way to change what shows
  // before the paint (react.dev, useLayoutEffect), and it is set only when a
  // recording waits, so there is no render on every visit.
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    if (hasRecording()) setReceiving(true);
  }, []);
  useEffect(() => {
    const handed = takeRecording();
    if (handed === null) {
      // Taken by another screen first: show the step the maker is on.
      if (!building.current) void Promise.resolve().then(() => setReceiving(false));
      return;
    }
    building.current = true;
    void buildDraft({ lines: handed.lines, audio: handed.audio, modelId: handed.modelId }).then(
      (result) => {
        building.current = false;
        if (result.ok) setPattern(result.draft.pattern);
        dispatch({ type: "handedOver", result });
        setReceiving(false);
      },
    );
  }, []);

  // When the phone stopped the microphone and only a tap could start it
  // again (a call, a locked screen), the card keeps what was recorded and
  // goes on to checking it.
  useEffect(() => {
    if (snapshot.needsTap && session.current === "recording") void live.stop();
  }, [snapshot.needsTap, live]);

  // A microphone the browser refused, or a recorder that could not start.
  const engineProblem: RecordProblem | null = snapshot.state === "error" ? recordProblemOfLive(snapshot.error) : null;

  // A new recording starts from a flat card and a clock at zero. The name,
  // place and number typed so far stay.
  const recordAgain = () => {
    dispatch({ type: "recordAgain" });
    weaver.reset();
    setPattern(flatPattern());
    setSeconds(0);
  };

  const start = () => {
    // Called straight from the tap: iPhone Safari keeps audio silent otherwise.
    recordAgain();
    session.current = "recording";
    void live.start();
  };

  // Publishing runs from the tap that agreed. Hiding the page does not stop
  // it: Next.js keeps the maker mounted while the person is on another
  // screen (its effects end, its state stays), so someone who taps Home
  // and comes back finds the card on its way or finished, never a publish
  // stopped halfway with no way to try again. A page Next.js lets go of
  // finishes too, and the phone keeps the card with the person's others.
  const publishing = useRef<AbortController | null>(null);

  const publish = async (from: MakerState) => {
    if (from.step !== "publishing") return;
    const request = toCreateRequest(from.draft, {
      ...from.fields,
      consentLanguage: lang,
      agreed: true,
    });
    if (request === null) return;
    publishing.current?.abort();
    const controller = new AbortController();
    publishing.current = controller;
    const result = await publishRecording(
      { request, wav: from.draft.wav },
      {
        signal: controller.signal,
        resume: from.created ? { card: from.created.response, uploaded: from.created.uploaded } : null,
        onStep: (phase) => dispatch({ type: "phase", phase }),
        onCreated: (response) => dispatch({ type: "created", response, at: Date.now() }),
        onUploaded: () => dispatch({ type: "uploaded" }),
      },
    );
    if (controller.signal.aborted) return;
    if (!result.ok) {
      dispatch({ type: "publishFailed", code: result.code });
      return;
    }
    try {
      rememberOwnedCard(window.localStorage, {
        id: result.value.card.id,
        ownerToken: result.value.ownerToken,
        speakerName: result.value.card.speaker_name,
        createdAt: new Date().toISOString(),
        place: result.value.card.place,
        pattern: result.value.card.pattern,
        offer: result.value.card.offer ?? null,
      });
    } catch {
      // Storage may be blocked. The private link on screen still works.
    }
    dispatch({ type: "published", published: result.value });
  };

  // Each step starts at the top, with the card in view.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [state.step]);

  // Steps that start publishing work out the next state here, so the
  // request leaves from the same tap.
  const act = (action: MakerAction) => {
    const next = makerReducer(state, action);
    setState(next);
    if (next.step === "publishing" && state.step !== "publishing") void publish(next);
  };

  return (
    <div className={styles.page} data-step={receiving ? "receiving" : state.step}>
      {receiving ? <ReceivingStep /> : null}
      {!receiving && state.step === "record" ? (
        <RecordStep
          kind={state.fields.kind}
          onKind={(kind) => dispatch({ type: "setKind", kind })}
          problem={state.problem ?? engineProblem}
          pattern={pattern}
          recording={recording}
          finishing={finishing}
          seconds={seconds}
          maxSeconds={maxSeconds}
          onMaxSeconds={setMaxSeconds}
          waking={snapshot.activity === "waking"}
          onStart={start}
          onStop={() => void live.stop()}
          meterRef={meter}
          timerLabel={plural(t.pill.recordingFor, seconds)}
        />
      ) : null}
      {!receiving && state.step === "check" ? (
        <CheckStep
          draft={state.draft}
          onFix={(id, text) => dispatch({ type: "fixLine", id, text })}
          onNext={() => dispatch({ type: "toDetails" })}
          onRecordAgain={recordAgain}
        />
      ) : null}
      {!receiving && state.step === "details" ? (
        <DetailsStep
          fields={state.fields}
          showProblems={state.showProblems}
          onEdit={(field, value) => dispatch({ type: "edit", field, value })}
          onAgree={() => act({ type: "agree" })}
          onBack={() => dispatch({ type: "backToCheck" })}
        />
      ) : null}
      {!receiving && (state.step === "publishing" || state.step === "failed" || state.step === "done") ? (
        <PublishStep
          state={state}
          onRetry={() => act({ type: "retry", at: Date.now() })}
          onBack={() => dispatch({ type: "backToDetails" })}
          onRecordAgain={recordAgain}
        />
      ) : null}
    </div>
  );
}

// While a recording handed over from another screen becomes a draft: the
// same sheet as the steps around it, with the pattern being woven.
function ReceivingStep() {
  const { t } = useLanguage();
  return (
    <div className={styles.night}>
      <Sheet as="main" grabber="dark" className={styles.sheet} labelledBy="maker-receiving">
        <div className={styles.titleRow}>
          <IconButton name="close" label={t.nav.home} href={SCREENS.home.href} className={styles.titleAction} />
          <h1 id="maker-receiving" className={styles.title}>
            {t.voiceCard.makeTitle}
          </h1>
        </div>
        <div className={styles.body}>
          <LoadingState label={t.voiceCard.steps.weaving} />
        </div>
      </Sheet>
    </div>
  );
}

function recordProblemText(t: ReturnType<typeof useLanguage>["t"], problem: RecordProblem): string {
  switch (problem) {
    case "mic_blocked":
      return t.voiceCard.micBlocked;
    case "mic_busy":
      return t.voiceCard.micBusy;
    case "mic_missing":
      return t.voiceCard.micMissing;
    case "cannot_record":
      return t.voiceCard.cannotRecord;
    case "too_short":
      return t.voiceCard.tooShort;
    case "no_words":
      return t.voiceCard.noWords;
    case "audio":
      return t.voiceCard.errors.audioInvalid;
    case "failed":
      return t.common.error;
  }
}

type RecordStepProps = {
  kind: CardKind;
  onKind: (kind: CardKind) => void;
  problem: RecordProblem | null;
  pattern: WovenPattern;
  recording: boolean;
  finishing: boolean;
  seconds: number;
  maxSeconds: number;
  onMaxSeconds: (seconds: number) => void;
  waking: boolean;
  onStart: () => void;
  onStop: () => void;
  meterRef: RefObject<MarkHandle | null>;
  timerLabel: string;
};

// The app's own language, named in itself, so a person who reads only one
// of them finds it.
const LANGUAGE_OPTIONS: { value: Lang; label: string; lang: Lang }[] = [
  { value: "ar", label: "العربية", lang: "ar" },
  { value: "en", label: "English", lang: "en" },
];

function RecordStep({
  kind,
  onKind,
  problem,
  pattern,
  recording,
  finishing,
  seconds,
  maxSeconds,
  onMaxSeconds,
  waking,
  onStart,
  onStop,
  meterRef,
  timerLabel,
}: RecordStepProps) {
  const { t, lang, setLang, plural } = useLanguage();
  const left = Math.max(0, maxSeconds - seconds);
  const idle = !recording && !finishing;
  return (
    <div className={styles.night}>
      <Sheet as="main" grabber="dark" className={styles.sheet} labelledBy="maker-title">
        <div className={styles.titleRow}>
          <IconButton name="close" label={t.nav.home} href={SCREENS.home.href} className={styles.titleAction} />
          <h1 id="maker-title" className={styles.title}>
            {t.voiceCard.makeTitle}
          </h1>
        </div>

        {/* The first choice: a card about the person, as before, or a
            stall card for their business. Like the language switch below,
            it is for before recording. */}
        {idle ? (
          <ChoiceGroup
            title={t.voiceCard.kindTitle}
            options={[
              { value: "person", label: t.voiceCard.kindPerson },
              { value: "stall", label: t.voiceCard.kindStall },
            ]}
            value={kind}
            onChange={(value) => onKind(value === "stall" ? "stall" : "person")}
          />
        ) : null}

        {/* The language switch is for before recording. While recording it
            is gone, so nothing big sits above the pattern and the time. */}
        {idle ? (
          <ChoiceGroup
            title={t.language.appLanguage}
            options={LANGUAGE_OPTIONS}
            value={lang}
            onChange={(value) => setLang(value as Lang)}
          />
        ) : null}

        {idle ? (
          <ChoiceGroup
            title={t.voiceCard.lengthTitle}
            look="cards"
            options={RECORDING_LENGTHS.map((length) => ({
              value: String(length),
              label: plural(t.voiceCard.lengthOption, length),
            }))}
            value={String(maxSeconds)}
            onChange={(value) => onMaxSeconds(Number(value))}
            leading={() => <Icon name="timer" size={17} />}
          />
        ) : (
          // While recording, the band holds the pattern as it weaves, with
          // its title inside the band where the length title was.
          <Band>
            <h2 className={styles.bandTitle}>{t.voiceCard.weaving}</h2>
            <div className={styles.weave}>
              <PatternArt pattern={pattern} />
            </div>
          </Band>
        )}

        <div className={styles.amount}>
          <p className={`type-number-entry ${styles.clock}`}>
            <RollingNumber value={seconds} format="time" rollIn={false} label={timerLabel} />
          </p>
          {/* Not a live region: a screen reader would read every second. */}
          <p className={styles.soft}>
            {recording
              ? plural(t.voiceCard.secondsLeft, left)
              : idle
                ? kind === "stall"
                  ? t.voiceCard.stallIntro
                  : t.voiceCard.makeIntro
                : null}
          </p>
          {finishing ? (
            <p className={styles.finishing} role="status">
              <Mark width={28} state="loading" decorative />
              {t.voiceCard.finishing}
            </p>
          ) : null}
        </div>

        <div className={styles.body}>
          {waking && !finishing ? <Banner tone="waking">{t.common.wakingModel}</Banner> : null}
          {problem && idle ? <Banner tone="error">{recordProblemText(t, problem)}</Banner> : null}
          {idle ? (
            <div className={styles.actions}>
              <Button variant="dark" icon="mic" block onClick={onStart}>
                {t.voiceCard.start}
              </Button>
              <p className={styles.notice}>{t.voiceCard.recordNotice}</p>
            </div>
          ) : null}
        </div>
      </Sheet>
      {/* The pill shows only while recording, with the time, the voice meter
          and Stop. Before that the sheet has its own close and Start buttons,
          and on a short screen a pill would cover Start. */}
      {recording ? (
        <FloatingPill
          label={t.pill.navigation}
          homeLabel={t.pill.home}
          recordLabel={t.voiceCard.start}
          moreLabel={t.pill.more}
          current={null}
          recording={{ seconds, onStop, stopLabel: t.pill.stopRecording, timerLabel }}
          meterRef={meterRef}
        />
      ) : null}
    </div>
  );
}

type CheckStepProps = {
  draft: CardDraft;
  onFix: (id: number, text: string) => void;
  onNext: () => void;
  onRecordAgain: () => void;
};

function CheckStep({ draft, onFix, onNext, onRecordAgain }: CheckStepProps) {
  const { t } = useLanguage();
  const [editing, setEditing] = useState<number | null>(null);
  const edited = new Set(editedLineIds(draft));
  return (
    <div className={styles.night}>
      <Sheet as="main" grabber="dark" className={styles.sheet} labelledBy="maker-check">
        <div className={styles.titleRow}>
          <IconButton name="close" label={t.nav.home} href={SCREENS.home.href} className={styles.titleAction} />
          <h1 id="maker-check" className={styles.title}>
            {t.voiceCard.checkTitle}
          </h1>
        </div>
        <div className={styles.body}>
          <p className={styles.soft}>{t.voiceCard.checkHint}</p>
          <DraftPlayer wav={draft.wav} duration={draft.duration} />
          <ol className={styles.lines}>
            {draft.lines.map((line) => (
              <li key={line.id} className={styles.line}>
                {editing === line.id ? (
                  <div className={styles.editor}>
                    <textarea
                      className={styles.textarea}
                      value={line.text}
                      onChange={(event) => onFix(line.id, event.target.value)}
                      aria-label={t.voiceCard.fixLine}
                      lang="ar"
                      dir="rtl"
                      rows={3}
                      maxLength={MAX_LINE_CHARS}
                      autoFocus
                    />
                    <Button variant="textDark" icon="check" onClick={() => setEditing(null)}>
                      {t.common.close}
                    </Button>
                  </div>
                ) : (
                  // Tapping anywhere on the line opens it. The pencil button is
                  // the same action for keyboards and screen readers. A line
                  // the person emptied shows empty: it is left off the card.
                  <div className={styles.lineRow} onClick={() => setEditing(line.id)}>
                    <CaptionLine text={line.text} final animate={false} />
                    <IconButton name="edit" label={t.voiceCard.fixLine} onClick={() => setEditing(line.id)} />
                  </div>
                )}
                {edited.has(line.id) ? <p className={styles.note}>{t.voiceCard.edited}</p> : null}
              </li>
            ))}
          </ol>
          <div className={styles.actions}>
            {/* Not until at least one line keeps its words, and no line is
                longer than a card takes. */}
            <Button variant="dark" block onClick={onNext} disabled={!linesReady(draft)}>
              {t.voiceCard.next}
            </Button>
            <Button variant="textDark" icon="mic" onClick={onRecordAgain}>
              {t.voiceCard.recordAgain}
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}

// Plays the recording back before publishing. Nothing leaves the phone.
function DraftPlayer({ wav, duration }: { wav: Blob; duration: number }) {
  const { t } = useLanguage();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const url = useMemo(() => URL.createObjectURL(wav), [wav]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className={styles.player}>
      <IconButton
        name={playing ? "pause" : "play"}
        label={playing ? t.voiceCard.pause : t.voiceCard.play}
        variant="filled"
        onClick={() => {
          const element = audio.current;
          if (!element) return;
          if (playing) element.pause();
          else void element.play().catch(() => setPlaying(false));
        }}
      />
      <span className={styles.length}>{formatTime(duration)}</span>
      <audio
        ref={audio}
        src={url}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
    </div>
  );
}

type DetailsStepProps = {
  fields: MakerFields;
  showProblems: boolean;
  onEdit: (field: MakerTextField, value: string) => void;
  onAgree: () => void;
  onBack: () => void;
};

function DetailsStep({ fields, showProblems, onEdit, onAgree, onBack }: DetailsStepProps) {
  const { t } = useLanguage();
  const problems = showProblems ? detailsProblems(fields) : {};
  // A stall card asks for the business or stall name and what it sells,
  // not the person's own name, and its consent text says what is different
  // about a stall card.
  const stall = fields.kind === "stall";
  const points = Object.values(stall ? t.voiceCard.stallConsentPoints : t.voiceCard.consentPoints);
  return (
    <div className={styles.night}>
      <Sheet as="main" grabber="dark" className={styles.sheet} labelledBy="maker-details">
        <div className={styles.titleRow}>
          <IconButton name="back" label={t.common.back} onClick={onBack} className={styles.titleAction} />
          <h1 id="maker-details" className={styles.title}>
            {stall ? t.voiceCard.stallDetailsTitle : t.voiceCard.detailsTitle}
          </h1>
        </div>
        <div className={styles.body}>
          <form
            className={styles.form}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              const missing = detailsProblems(fields);
              const first = missing.name
                ? "card-name"
                : missing.offer
                  ? "card-offer"
                  : missing.place
                    ? "card-place"
                    : missing.whatsapp
                      ? "card-whatsapp"
                      : null;
              if (first) document.getElementById(first)?.focus();
              onAgree();
            }}
          >
            <Field
              // A new field for the other kind, so the browser offers the
              // right saved names.
              key={stall ? "business" : "person"}
              id="card-name"
              label={stall ? t.voiceCard.businessName : t.voiceCard.name}
              value={fields.speakerName}
              onChange={(value) => onEdit("speakerName", value)}
              maxLength={MAX_NAME_CHARS}
              autoComplete={stall ? "organization" : "given-name"}
              problem={problems.name ? (stall ? t.voiceCard.businessNameMissing : t.voiceCard.nameMissing) : null}
            />
            {stall ? (
              <Field
                id="card-offer"
                label={t.voiceCard.offer}
                hint={t.voiceCard.offerHint}
                value={fields.offer}
                onChange={(value) => onEdit("offer", value)}
                maxLength={MAX_OFFER_CHARS}
                autoComplete="off"
                problem={problems.offer ? t.voiceCard.offerMissing : null}
              />
            ) : null}
            <Field
              id="card-place"
              label={t.voiceCard.place}
              hint={t.voiceCard.placeHint}
              value={fields.place}
              onChange={(value) => onEdit("place", value)}
              maxLength={MAX_PLACE_CHARS}
              autoComplete="address-level2"
              problem={problems.place ? t.voiceCard.placeMissing : null}
            />
            <Field
              id="card-whatsapp"
              label={stall ? t.voiceCard.stallWhatsapp : t.voiceCard.whatsapp}
              hint={stall ? t.voiceCard.stallWhatsappHint : t.voiceCard.whatsappHint}
              value={fields.whatsapp}
              onChange={(value) => onEdit("whatsapp", value)}
              maxLength={24}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              problem={problems.whatsapp ? t.voiceCard.whatsappInvalid : null}
            />
            <section className={styles.consent} aria-labelledby="card-consent">
              <h2 id="card-consent" className="type-title-2">
                {t.voiceCard.consentTitle}
              </h2>
              <ul className={styles.points}>
                {points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </section>
            <Button type="submit" variant="dark" block>
              {stall ? t.voiceCard.stallAgree : t.voiceCard.agree}
            </Button>
          </form>
        </div>
      </Sheet>
    </div>
  );
}

type FieldProps = {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  type?: "text" | "tel";
  inputMode?: "text" | "tel";
  autoComplete: string;
  problem: string | null;
};

function Field({ id, label, hint, value, onChange, maxLength, type = "text", inputMode, autoComplete, problem }: FieldProps) {
  const described = [hint ? `${id}-hint` : "", problem ? `${id}-problem` : ""].filter(Boolean).join(" ");
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input
        id={id}
        className={styles.input}
        type={type}
        inputMode={inputMode}
        dir="auto"
        value={value}
        maxLength={maxLength}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={problem ? true : undefined}
        aria-describedby={described || undefined}
      />
      {hint ? (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {problem ? (
        <p id={`${id}-problem`} className={styles.problem} role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

function publishProblemText(t: ReturnType<typeof useLanguage>["t"], problem: PublishProblem): string {
  switch (problem) {
    case "network":
      return t.voiceCard.errors.network;
    case "cards_full":
      return t.voiceCard.errors.cardsFull;
    case "rate_limited":
      return t.voiceCard.errors.rateLimited;
    case "unavailable":
      return t.voiceCard.errors.unavailable;
    case "audio_invalid":
      return t.voiceCard.errors.audioInvalid;
    case "failed":
      return t.common.error;
  }
}

const STEPS = ["saving", "uploading", "weaving", "done"] as const;
const FLIP_AFTER_MS = 700;

const noSubscription = () => () => {};

// The site's address, known only in the browser.
function useOrigin(): string | null {
  return useSyncExternalStore(noSubscription, () => window.location.origin, () => null);
}

type PublishStepProps = {
  state: Extract<MakerState, { step: "publishing" | "failed" | "done" }>;
  onRetry: () => void;
  onBack: () => void;
  onRecordAgain: () => void;
};

function PublishStep({ state, onRetry, onBack, onRecordAgain }: PublishStepProps) {
  const { t } = useLanguage();
  const done = state.step === "done" ? state.published : null;
  const origin = useOrigin();
  const url = done && origin ? cardUrl(origin, done.card.id) : null;
  const privateLink = done && origin ? `${origin}${done.deletePath}` : null;
  const pattern = state.step === "done" ? state.published.card.pattern : state.draft.pattern;
  const phase = state.step === "publishing" ? state.phase : state.step === "done" ? "done" : null;
  const reached = phase === null ? -1 : STEPS.indexOf(phase);
  // The logo opens fully first, then the card turns and its QR code draws itself.
  const [turned, setTurned] = useState(false);
  useEffect(() => {
    if (url === null) return;
    const timer = window.setTimeout(() => setTurned(true), FLIP_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [url]);
  return (
    <div className={styles.stage}>
      <div className={styles.header}>
        <Backdrop gradient="sheetHeader" grain="dark" />
      </div>
      <div className={styles.topBar}>
        <IconButton name="home" label={t.nav.home} href={SCREENS.home.href} tone="onDark" />
      </div>
      <div className={styles.cardSlot}>
        <CardFace
          speakerName={state.fields.speakerName.trim()}
          place={state.fields.place.trim()}
          offer={state.fields.kind === "stall" ? state.fields.offer.trim() : null}
          pattern={pattern}
          cardUrl={url}
          flipped={turned}
          onFlip={url ? () => setTurned((value) => !value) : undefined}
          drawQr={turned}
        />
      </div>
      <div className={styles.content}>
        {state.step === "failed" ? (
          <Banner tone="error">{publishProblemText(t, state.problem)}</Banner>
        ) : (
          <ol className={styles.steps} aria-live="polite">
            {STEPS.map((step, index) => {
              const status = index < reached ? "past" : index === reached ? "now" : "next";
              return (
                <li key={step} className={styles[status]} aria-current={status === "now" || undefined}>
                  <span className={styles.stepMark} aria-hidden="true">
                    {status === "past" ? <Icon name="check" size={16} /> : null}
                    {status === "now" ? (
                      <Mark width={26} state={step === "done" ? "open" : "loading"} decorative />
                    ) : null}
                  </span>
                  {t.voiceCard.steps[step]}
                </li>
              );
            })}
          </ol>
        )}
        {state.step === "failed" ? (
          <div className={styles.actions}>
            {state.problem === "audio_invalid" ? (
              <Button variant="dark" icon="mic" block onClick={onRecordAgain}>
                {t.voiceCard.recordAgain}
              </Button>
            ) : (
              <Button variant="dark" block onClick={onRetry}>
                {t.common.tryAgain}
              </Button>
            )}
            <Button variant="textDark" onClick={onBack}>
              {t.common.back}
            </Button>
          </div>
        ) : null}
        {done ? (
          <div className={styles.actions}>
            <Button variant="dark" block href={cardPath(done.card.id)}>
              {t.voiceCard.openCard}
            </Button>
            {privateLink ? <PrivateLink link={privateLink} /> : null}
            <Button variant="textDark" icon="download" href={`/cards/print?ids=${encodeURIComponent(done.card.id)}`}>
              {done.card.kind === "stall" ? t.voiceCard.printPoster : t.voiceCard.printCards}
            </Button>
            <Button variant="textDark" icon="plus" onClick={onRecordAgain}>
              {t.home.addVoiceCard}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// The owner's delete link, shown once. Copying it is the main way to keep it.
function PrivateLink({ link }: { link: string }) {
  const { t } = useLanguage();
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (copy === "idle") return;
    const timer = window.setTimeout(() => setCopy("idle"), 2400);
    return () => window.clearTimeout(timer);
  }, [copy]);
  return (
    <section className={styles.privateLink} aria-labelledby="card-private-link">
      <h2 id="card-private-link" className="type-title-2">
        {t.voiceCard.privateLinkTitle}
      </h2>
      <p className={styles.soft}>{t.voiceCard.keepPrivateLink}</p>
      <p className={styles.linkBox} dir="ltr" lang="en">
        {link}
      </p>
      <Button
        variant="textDark"
        icon={copy === "copied" ? "check" : "copy"}
        onClick={() => {
          navigator.clipboard.writeText(link).then(
            () => setCopy("copied"),
            () => setCopy("failed"),
          );
        }}
      >
        {copy === "copied" ? t.common.copied : t.voiceCard.copyPrivateLink}
      </Button>
      <p className={styles.copyStatus} role="status">
        {copy === "failed" ? t.common.copyFailed : ""}
      </p>
    </section>
  );
}

