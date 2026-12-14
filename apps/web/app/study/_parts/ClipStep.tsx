"use client";

import { useRef, useState } from "react";
import { Banner, Button, CaptionLine, ChoiceGroup, Pager, SectionHeader } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { GIST_PROMPT, type GistQuestion, type ScaleQuestion, TRUST, UNDERSTOOD } from "@/lib/study/instrument";
import { type ClipAnswer, isAnswered, type Scale } from "@/lib/study/session";
import { fill } from "@/lib/study/text";
import { StudyFrame } from "./StudyFrame";
import styles from "./Study.module.css";

type PlayState = "idle" | "loading" | "playing" | "paused" | "ended" | "failed";

export type ClipStepProps = {
  answer: ClipAnswer;
  /** 1 to 10 for a study clip; null for the practice clip. */
  number: number | null;
  total: number;
  caption: { arabic: string; english: string };
  question: GistQuestion;
  audioUrl: string;
  isLast: boolean;
  online: boolean;
  keepsAnswers: boolean;
  onPlay: () => void;
  onEnd: () => void;
  onGist: (option: number) => void;
  onScale: (question: "understood" | "trust", value: Scale) => void;
  onNext: () => void;
};

const SCALE: readonly Scale[] = [1, 2, 3, 4, 5];

/**
 * One clip: Play in the dark top, then the captions, which appear on the
 * first Play, and the three questions, which open once the clip has played
 * to its end. Nothing on the screen says which model wrote the captions.
 */
export function ClipStep(props: ClipStepProps) {
  const { answer, number, total, caption, question, audioUrl, isLast, online, keepsAnswers } = props;
  const { t, lang } = useLanguage();
  const audio = useRef<HTMLAudioElement>(null);
  const [play, setPlay] = useState<PlayState>("idle");
  const practice = number === null;
  const idPrefix = `study-${answer.clip}`;

  const fail = () => setPlay("failed");

  const start = () => {
    const element = audio.current;
    if (!element) return;
    if (play === "ended") element.currentTime = 0;
    props.onPlay();
    setPlay("loading");
    void element.play().catch(fail);
  };

  const press = () => {
    if (play === "playing") {
      audio.current?.pause();
      return;
    }
    start();
  };

  const retry = () => {
    const element = audio.current;
    if (!element) return;
    setPlay("loading");
    element.load();
    void element.play().catch(fail);
  };

  const buttonLabel =
    play === "playing" ? t.study.pause : play === "ended" ? t.study.playAgain : t.study.play;
  const buttonIcon = play === "playing" ? "pause" : "play";

  const scaleQuestion = (key: "understood" | "trust", scale: ScaleQuestion, n: number) => (
    <section className={styles.question} aria-labelledby={`${idPrefix}-${key}`}>
      <p className={`type-caps ${styles.questionNumber}`}>{fill(t.study.questionLabel, { n })}</p>
      <SectionHeader id={`${idPrefix}-${key}`} title={scale.prompt[lang]} />
      <ChoiceGroup
        label={scale.prompt[lang]}
        options={SCALE.map((value) => ({ value: String(value), label: scale.options[value - 1][lang] }))}
        value={answer[key] === null ? "" : String(answer[key])}
        onChange={(value) => props.onScale(key, Number(value) as Scale)}
      />
    </section>
  );

  return (
    <StudyFrame
      stepKey={answer.clip}
      title={practice ? t.study.practiceTitle : fill(t.study.clipTitle, { n: number, total })}
      mark={play === "loading" ? "loading" : "open"}
      hero={
        <div className={styles.player}>
          <Button
            variant="light"
            icon={buttonIcon}
            onClick={press}
            loading={play === "loading"}
            aria-label={play === "loading" ? t.study.loadingAudio : undefined}
          >
            {buttonLabel}
          </Button>
          {/* No controls: the clip is played with the button only, and
              cannot be skipped to its end. */}
          <audio
            ref={audio}
            src={audioUrl}
            preload="none"
            onPlaying={() => setPlay("playing")}
            onWaiting={() => setPlay("loading")}
            onPause={(event) => {
              if (!event.currentTarget.ended) setPlay((state) => (state === "failed" ? state : "paused"));
            }}
            onEnded={() => {
              setPlay("ended");
              props.onEnd();
            }}
            onError={fail}
          />
        </div>
      }
    >
      <div className={styles.stack}>
        {!online ? <Banner tone="offline">{t.study.offline}</Banner> : null}
        {!keepsAnswers ? <Banner tone="error">{t.study.notKept}</Banner> : null}
        {play === "failed" ? (
          <Banner tone="error" action={{ label: t.common.tryAgain, onClick: retry }}>
            {t.study.audioFailed}
          </Banner>
        ) : null}
        {practice ? <Banner tone="info">{t.study.practiceNote}</Banner> : null}
      </div>

      {!practice && number !== null ? (
        <div className={styles.pager}>
          <Pager count={total} index={number - 1} />
        </div>
      ) : null}

      <section className={styles.block} aria-labelledby={`${idPrefix}-captions`}>
        <p id={`${idPrefix}-captions`} className={`type-caps ${styles.label}`}>
          {t.study.captionsLabel}
        </p>
        {answer.plays > 0 ? (
          <div className={styles.caption}>
            <CaptionLine text={caption.arabic} translation={caption.english} final animate={false} />
          </div>
        ) : (
          <p className={`type-small ${styles.note}`}>{t.study.captionsWait}</p>
        )}
      </section>

      {answer.heardToEnd ? (
        <>
          <section className={styles.question} aria-labelledby={`${idPrefix}-gist`}>
            <p className={`type-caps ${styles.questionNumber}`}>{fill(t.study.questionLabel, { n: 1 })}</p>
            <SectionHeader id={`${idPrefix}-gist`} title={GIST_PROMPT[lang]} />
            <ChoiceGroup
              label={GIST_PROMPT[lang]}
              look="cards"
              options={answer.optionOrder.map((index) => ({
                value: String(index),
                label: question.options[index][lang],
              }))}
              value={answer.gist === null ? "" : String(answer.gist)}
              onChange={(value) => props.onGist(Number(value))}
            />
          </section>
          {scaleQuestion("understood", UNDERSTOOD, 2)}
          {scaleQuestion("trust", TRUST, 3)}
        </>
      ) : (
        <div className={styles.block}>
          <p className={`type-small ${styles.note}`}>{t.study.questionsWait}</p>
        </div>
      )}

      <div className={styles.next}>
        <Button variant="dark" block onClick={props.onNext} disabled={!isAnswered(answer)}>
          {isLast ? t.study.finish : t.study.nextClip}
        </Button>
        {keepsAnswers ? <p className={`type-small ${styles.note}`}>{t.study.keptHere}</p> : null}
      </div>
      <div className={styles.end} />
    </StudyFrame>
  );
}
