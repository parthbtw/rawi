"use client";

import { useState } from "react";
import {
  Banner,
  Button,
  ChoiceGroup,
  CodeField,
  type CodeState,
  IconButton,
  InfoRows,
  Keypad,
  ListGroup,
  ListRow,
  SectionHeader,
  Segmented,
} from "@/components/ui";
import { type Lang, useLanguage } from "@/i18n/LanguageProvider";
import { newSessionId } from "@/lib/study/files";
import { GIST_QUESTIONS, PRACTICE } from "@/lib/study/instrument";
import { isPersonNumber, PRACTICE_CLIP } from "@/lib/study/plan";
import {
  type AboutYou,
  answeredCount,
  chooseGist,
  chooseScale,
  currentStep,
  type FollowsEmirati,
  NO_ABOUT,
  type ReadsBetter,
  recordEnd,
  recordPlay,
  type Session,
  startSession,
  submitCurrent,
} from "@/lib/study/session";
import { LICENCE_URL, MIXAT_URL, studyAudioUrl } from "@/lib/study/source";
import { fill } from "@/lib/study/text";
import { useOnline } from "@/lib/study/useOnline";
import { saveSession, useKeepsAnswers, useStoredSessions } from "@/lib/study/useStudyStore";
import { AnswersActions } from "./AnswersActions";
import { ClipStep } from "./ClipStep";
import { StudyFrame } from "./StudyFrame";
import styles from "./Study.module.css";

/** The captions a clip can be shown with, by clip and then by model key. */
export type ScreenCaptions = {
  clips: Record<string, Record<string, { arabic: string; english: string }>>;
  practice: { arabic: string; english: string };
};

type StudyScreenProps = {
  /** Null until every English line of the study is in captions.json. */
  captions: ScreenCaptions | null;
  /** Where the clips' audio is kept, from NEXT_PUBLIC_SAMPLES_BASE_URL. */
  samplesBaseUrl: string | null;
};

type Stage = { kind: "intro" } | { kind: "number" } | { kind: "about"; person: number } | { kind: "session"; id: string };

const now = () => new Date().toISOString();

/**
 * The listener study, step by step: the start page, the person's number, two
 * optional questions about them, the practice clip, the ten clips and the
 * thank you page with the answers file. Every step is saved on the phone as
 * it happens, so a session that stops can go on later.
 */
export function StudyScreen({ captions, samplesBaseUrl }: StudyScreenProps) {
  const { lang } = useLanguage();
  const online = useOnline();
  const keepsAnswers = useKeepsAnswers();
  const stored = useStoredSessions();
  const [stage, setStage] = useState<Stage>({ kind: "intro" });
  // The session on screen. Kept here as well as on the phone, so the study
  // also runs in a browser that keeps nothing.
  const [live, setLive] = useState<Session | null>(null);

  const ready = captions !== null && samplesBaseUrl !== null;
  // The copy on screen is the newest, even when the phone failed to keep it.
  const sessions = live
    ? [...stored.filter((s) => s.id !== live.id), live].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
    : stored;
  const session = stage.kind === "session" ? (sessions.find((s) => s.id === stage.id) ?? null) : null;

  const update = (change: (current: Session) => Session) => {
    if (!session) return;
    const next = change(session);
    if (next === session) return;
    setLive(next);
    saveSession(next);
  };

  const open = (next: Session) => {
    setLive(next);
    saveSession(next);
    setStage({ kind: "session", id: next.id });
  };

  if (stage.kind === "number") {
    return (
      <NumberStep
        sessions={sessions}
        onBack={() => setStage({ kind: "intro" })}
        onResume={(found) => {
          setLive(found);
          setStage({ kind: "session", id: found.id });
        }}
        onNumber={(person) => setStage({ kind: "about", person })}
      />
    );
  }

  if (stage.kind === "about") {
    return (
      <AboutStep
        onBack={() => setStage({ kind: "number" })}
        onStart={(about) =>
          open(startSession({ id: newSessionId(), person: stage.person, appLanguage: lang as Lang, about, now: now() }))
        }
      />
    );
  }

  if (session && captions && samplesBaseUrl) {
    const step = currentStep(session);
    if (step.kind === "done") {
      return <DoneStep sessions={sessions} onNextPerson={() => setStage({ kind: "number" })} />;
    }
    const answer = step.kind === "practice" ? session.practice : session.clips[step.index];
    const caption =
      step.kind === "practice" ? captions.practice : captions.clips[answer.clip]?.[answer.model ?? ""];
    const question = step.kind === "practice" ? PRACTICE : GIST_QUESTIONS[answer.clip];
    if (caption && question) {
      return (
        <ClipStep
          key={`${session.id}-${answer.clip}`}
          answer={answer}
          number={step.kind === "practice" ? null : step.index + 1}
          total={session.clips.length}
          caption={caption}
          question={question}
          audioUrl={studyAudioUrl(samplesBaseUrl, step.kind === "practice" ? PRACTICE_CLIP : answer.clip)}
          isLast={step.kind === "clip" && step.index === session.clips.length - 1}
          online={online}
          keepsAnswers={keepsAnswers}
          onPlay={() => update((s) => recordPlay(s, now()))}
          onEnd={() => update((s) => recordEnd(s, now()))}
          onGist={(option) => update((s) => chooseGist(s, option, lang as Lang, now()))}
          onScale={(key, value) => update((s) => chooseScale(s, key, value, lang as Lang, now()))}
          onNext={() => update((s) => submitCurrent(s, now()))}
        />
      );
    }
  }

  return (
    <IntroStep
      ready={ready}
      captionsMissing={captions === null}
      sessions={sessions}
      online={online}
      keepsAnswers={keepsAnswers}
      onStart={() => setStage({ kind: "number" })}
      onResume={(found) => {
        setLive(found);
        setStage({ kind: "session", id: found.id });
      }}
    />
  );
}

function progressText(session: Session, t: ReturnType<typeof useLanguage>["t"]): string {
  if (session.finishedAt) return t.study.finished;
  const step = currentStep(session);
  if (step.kind === "practice") return t.study.atPractice;
  return fill(t.study.stoppedAt, { n: answeredCount(session) + 1, total: session.clips.length });
}

function IntroStep({
  ready,
  captionsMissing,
  sessions,
  online,
  keepsAnswers,
  onStart,
  onResume,
}: {
  ready: boolean;
  captionsMissing: boolean;
  sessions: readonly Session[];
  online: boolean;
  keepsAnswers: boolean;
  onStart: () => void;
  onResume: (session: Session) => void;
}) {
  const { t, lang, setLang } = useLanguage();
  const unfinished = sessions.some((s) => !s.finishedAt);
  return (
    <StudyFrame stepKey="intro" title={t.study.title} text={t.study.intro}>
      <div className={styles.stack}>
        {!online ? <Banner tone="offline">{t.study.offline}</Banner> : null}
        {captionsMissing ? <Banner tone="error">{t.study.notReady}</Banner> : null}
        {!captionsMissing && !ready ? <Banner tone="error">{t.study.noAudio}</Banner> : null}
        {!keepsAnswers ? <Banner tone="error">{t.study.notKept}</Banner> : null}
      </div>

      <section className={styles.block} aria-labelledby="study-language">
        <p id="study-language" className={`type-caps ${styles.label}`}>
          {t.language.appLanguage}
        </p>
        <Segmented
          label={t.language.appLanguage}
          options={[
            { value: "en", label: "English", lang: "en" },
            { value: "ar", label: "العربية", lang: "ar" },
          ]}
          value={lang}
          onChange={(value) => setLang(value as Lang)}
        />
      </section>

      <section className={styles.section} aria-labelledby="study-before">
        <SectionHeader id="study-before" title={t.study.beforeTitle} />
        <InfoRows
          rows={[
            { label: t.study.clipsLabel, value: t.study.clipsValue },
            { label: t.study.timeLabel, value: t.study.timeValue },
            { label: t.study.nameLabel, value: t.study.nameValue },
            { label: t.study.answersLabel, value: t.study.answersValue },
          ]}
        />
        <p className={`type-small ${styles.note}`}>{t.study.headphones}</p>
        <div className={styles.next}>
          <Button variant="dark" block onClick={onStart} disabled={!ready}>
            {t.study.start}
          </Button>
        </div>
      </section>

      {sessions.length > 0 ? (
        <section className={styles.section} aria-labelledby="study-phone">
          <SectionHeader id="study-phone" title={t.study.onPhone} />
          <ListGroup note={unfinished ? t.study.continueHint : undefined}>
            {sessions.map((session) => (
              <ListRow
                key={session.id}
                icon="person"
                title={fill(t.study.person, { n: session.person })}
                subtitle={progressText(session, t)}
                onClick={!session.finishedAt && ready ? () => onResume(session) : undefined}
              />
            ))}
          </ListGroup>
          <AnswersActions sessions={sessions} />
          <ListGroup>
            <ListRow icon="link" title={t.study.collect} href="/study/collect" />
          </ListGroup>
        </section>
      ) : null}

      <section className={styles.section} aria-labelledby="study-source">
        <SectionHeader id="study-source" title={t.study.sourceTitle} />
        <ListGroup note={t.study.source}>
          <ListRow icon="link" title={t.study.sourceDataset} href={MIXAT_URL} />
          <ListRow icon="link" title={t.study.sourceLicence} href={LICENCE_URL} />
        </ListGroup>
      </section>
      <div className={styles.end} />
    </StudyFrame>
  );
}

function NumberStep({
  sessions,
  onBack,
  onResume,
  onNumber,
}: {
  sessions: readonly Session[];
  onBack: () => void;
  onResume: (session: Session) => void;
  onNumber: (person: number) => void;
}) {
  const { t } = useLanguage();
  const [value, setValue] = useState("");
  const [state, setState] = useState<CodeState>("typing");
  const [message, setMessage] = useState<string | undefined>(undefined);

  const type = (next: string) => {
    setValue(next.replace(/\D/g, "").slice(0, 2));
    setState("typing");
    setMessage(undefined);
  };
  // After a wrong number, the next key starts a new one.
  const fresh = state === "wrong" ? "" : value;

  const submit = () => {
    const person = Number(value);
    if (!/^\d{1,2}$/.test(value) || !isPersonNumber(person)) {
      setState("wrong");
      setMessage(t.study.numberInvalid);
      return;
    }
    const mine = sessions.filter((s) => s.person === person);
    if (mine.some((s) => s.finishedAt)) {
      setState("wrong");
      setMessage(fill(t.study.numberTaken, { n: person }));
      return;
    }
    const stopped = mine.find((s) => !s.finishedAt);
    if (stopped) onResume(stopped);
    else onNumber(person);
  };

  return (
    <StudyFrame
      stepKey="number"
      title={t.study.numberTitle}
      text={t.study.numberHint}
      mark={null}
      barStart={<IconButton name="back" label={t.common.back} tone="onDark" onClick={onBack} />}
    >
      <div className={styles.keypadBox}>
        <CodeField
          value={value}
          length={2}
          state={state}
          label={t.study.numberLabel}
          message={message}
          onChange={(next) => type(state === "wrong" ? next.slice(value.length) : next)}
        />
        <Keypad onDigit={(digit) => type(fresh + digit)} onDelete={() => type(fresh.slice(0, -1))} />
        <div className={styles.next}>
          <Button variant="dark" block onClick={submit} disabled={value.length === 0 || state === "wrong"}>
            {t.study.next}
          </Button>
        </div>
      </div>
      <div className={styles.end} />
    </StudyFrame>
  );
}

const FOLLOWS: readonly FollowsEmirati[] = ["easily", "mostly", "little", "no"];
const READS: readonly ReadsBetter[] = ["ar", "en", "same"];

function AboutStep({ onBack, onStart }: { onBack: () => void; onStart: (about: AboutYou) => void }) {
  const { t } = useLanguage();
  const [about, setAbout] = useState<AboutYou>(NO_ABOUT);
  return (
    <StudyFrame
      stepKey="about"
      title={t.study.aboutTitle}
      text={t.study.aboutHint}
      mark={null}
      barStart={<IconButton name="back" label={t.common.back} tone="onDark" onClick={onBack} />}
    >
      <section className={styles.question} aria-labelledby="study-follows">
        <SectionHeader id="study-follows" title={t.study.followsQuestion} />
        <ChoiceGroup
          label={t.study.followsQuestion}
          options={FOLLOWS.map((value) => ({ value, label: t.study.follows[value] }))}
          value={about.followsEmirati ?? ""}
          onChange={(value) => setAbout({ ...about, followsEmirati: value as FollowsEmirati })}
        />
      </section>
      <section className={styles.question} aria-labelledby="study-reads">
        <SectionHeader id="study-reads" title={t.study.readsQuestion} />
        <ChoiceGroup
          label={t.study.readsQuestion}
          options={READS.map((value) => ({ value, label: t.study.reads[value] }))}
          value={about.readsBetter ?? ""}
          onChange={(value) => setAbout({ ...about, readsBetter: value as ReadsBetter })}
        />
      </section>
      <div className={styles.next}>
        <Button variant="dark" block onClick={() => onStart(about)}>
          {t.study.startPractice}
        </Button>
      </div>
      <div className={styles.end} />
    </StudyFrame>
  );
}

function DoneStep({ sessions, onNextPerson }: { sessions: readonly Session[]; onNextPerson: () => void }) {
  const { t } = useLanguage();
  return (
    <StudyFrame stepKey="done" title={t.study.doneTitle} text={t.study.doneText}>
      <section className={styles.section} aria-labelledby="study-runner">
        <SectionHeader id="study-runner" title={t.study.runnerTitle} />
        <p className={`type-body-long ${styles.text}`}>{t.study.runnerText}</p>
        <AnswersActions sessions={sessions} />
      </section>
      <div className={styles.next}>
        <Button variant="textDark" icon="person" block onClick={onNextPerson}>
          {t.study.nextPerson}
        </Button>
      </div>
      <ListGroup>
        <ListRow icon="link" title={t.study.collect} href="/study/collect" />
      </ListGroup>
      <div className={styles.end} />
    </StudyFrame>
  );
}
