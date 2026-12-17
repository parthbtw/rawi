"use client";

import { useEffect, useRef, useState } from "react";
import { Button, ListGroup, ListRow, ListRowSkeleton } from "@/components/ui";
import { sampleUrl } from "@/lib/clip/samples";
import { dailyWord, type StoryMoment, storyMoment } from "@/lib/app/dailyWord";
import { wordHref } from "@/lib/app/screens";
import { useUaeDay } from "@/lib/app/useUaeDay";
import type { GlossaryTerm } from "@/lib/glossary/terms";
import { wordTexts } from "@/lib/passport/arabic";
import { collect, hasWord } from "@/lib/passport/store";
import { usePassport } from "@/lib/passport/usePassport";
import { useLanguage } from "@/i18n/LanguageProvider";
import { flyToPassport } from "./PassportBadge";
import styles from "./DailyWord.module.css";

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

type DailyWordProps = {
  /** Public folder of the stories' audio. Without it no sound is offered. */
  samplesBaseUrl?: string | null;
};

/**
 * Phrase of the day at the top of Home: one heritage word, the same on every
 * phone on the same day in the UAE (see lib/app/dailyWord.ts). The row opens
 * the word's page, "Add to my passport" collects it as a heard word is
 * collected, and on a day whose word a saved story says, that line of the
 * story can be played.
 */
export function DailyWord({ samplesBaseUrl = null }: DailyWordProps) {
  const { t } = useLanguage();
  const day = useUaeDay();
  if (day === null) {
    // The page is built ahead, so the server and the first paint have no
    // date. The room is held, so the stories below do not jump.
    return (
      <div className={styles.daily} aria-busy="true" data-testid="daily-word">
        <ListGroup label={t.daily.title}>
          <ListRowSkeleton />
        </ListGroup>
        <div className={styles.actions} />
      </div>
    );
  }
  const term = dailyWord(day);
  // A new day starts afresh, with its own word, sound and passport state.
  return <DailyWordCard key={term.id} term={term} samplesBaseUrl={samplesBaseUrl} />;
}

function DailyWordCard({ term, samplesBaseUrl }: { term: GlossaryTerm; samplesBaseUrl: string | null }) {
  const { t, lang } = useLanguage();
  const passport = usePassport();
  const inPassport = passport.words.some((word) => word.id === term.id);
  const [added, setAdded] = useState(false);
  const blockRef = useRef<HTMLDivElement>(null);
  const texts = wordTexts(term, lang);
  const moment = storyMoment(term.id);
  const audioSrc = moment && samplesBaseUrl ? sampleUrl(samplesBaseUrl, moment.story) : null;
  // What a reader must know, in short on the title line: that an Arabic
  // meaning is a machine translation (or still in English), and that the
  // sound is an example story's computer voice. A note line under the title
  // would push the stories below the floating bar on a phone, so the block
  // keeps the placeholder's height on every day.
  const tag = texts.note === "machine" ? t.daily.machine : texts.note === "english" ? t.daily.english : null;
  const label = [t.daily.title, tag, moment && audioSrc ? t.common.exampleComputerVoice : null]
    .filter(Boolean)
    .join(" · ");

  const add = () => {
    // Already there: the button says so instead.
    if (hasWord(term.id)) return;
    const fresh = collect([term.id], "daily");
    if (fresh.length === 0) return;
    setAdded(true);
    // The Arabic word flies to the passport badge, as a heard word does.
    const word = blockRef.current?.querySelector<HTMLElement>('li [lang="ar"]');
    if (word) flyToPassport(word);
  };

  return (
    <div ref={blockRef} className={styles.daily} data-testid="daily-word" data-term={term.id}>
      <ListGroup label={label}>
        {lang === "ar" ? (
          <ListRow
            icon="word"
            title={term.term}
            titleLang="ar"
            subtitle={texts.meaning}
            meta={term.transliteration}
            metaLang="en"
            href={wordHref(term.id)}
          />
        ) : (
          <ListRow
            icon="word"
            title={capitalise(term.transliteration)}
            subtitle={texts.meaning}
            meta={term.term}
            metaLang="ar"
            href={wordHref(term.id)}
          />
        )}
      </ListGroup>
      <div className={styles.actions}>
        {inPassport ? (
          <Button variant="textDark" icon="check" disabled>
            {added ? t.daily.added : t.daily.already}
          </Button>
        ) : (
          <Button variant="textDark" icon="passport" onClick={add}>
            {t.daily.add}
          </Button>
        )}
        {moment && audioSrc ? <MomentButton src={audioSrc} moment={moment} /> : null}
      </div>
      <p className="sr-only" role="status">
        {added && inPassport ? t.daily.added : ""}
      </p>
    </div>
  );
}

/** True when the audio can jump to a moment now. */
function canSeekTo(audio: HTMLMediaElement, seconds: number): boolean {
  for (let i = 0; i < audio.seekable.length; i += 1) {
    if (audio.seekable.start(i) <= seconds && seconds <= audio.seekable.end(i)) return true;
  }
  return false;
}

/**
 * Plays the one line of a saved story that says the word, from its start to
 * its end, from the same audio file the story plays.
 */
function MomentButton({ src, moment }: { src: string; moment: StoryMoment }) {
  const { t } = useLanguage();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const { start, end } = moment.segment;

  // While it plays, keep to the line: every frame, and on each time update
  // for a page in the background, where frames stop. It stops at the line's
  // end. A file served without byte ranges cannot jump ahead until it has
  // arrived, so until then it plays silent and jumps to the line as soon as
  // it can. The story audio online is served with ranges and starts there.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !playing) return;
    const keepToLine = () => {
      if (audio.currentTime >= end) {
        audio.pause();
        return;
      }
      const early = audio.currentTime < start - 0.25;
      if (early && canSeekTo(audio, start)) audio.currentTime = start;
      if (audio.muted !== early) audio.muted = early;
    };
    let frame = 0;
    const tick = () => {
      keepToLine();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    audio.addEventListener("timeupdate", keepToLine);
    return () => {
      cancelAnimationFrame(frame);
      audio.removeEventListener("timeupdate", keepToLine);
      audio.muted = false;
    };
  }, [playing, start, end]);

  // The sound stops with the card, for example when Home closes.
  useEffect(() => {
    const audio = audioRef.current;
    return () => audio?.pause();
  }, []);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    // Played once from a file that cannot jump back: load it again.
    if (audio.readyState > 0 && !canSeekTo(audio, start)) audio.load();
    audio.currentTime = start;
    audio.play().catch(() => setPlaying(false));
  };

  return (
    <>
      <Button variant="textDark" icon={playing ? "stop" : "play"} onClick={toggle}>
        {playing ? t.daily.stop : t.daily.play}
      </Button>
      {/* The #t fragment starts the first play at the line even before the
          file is loaded; later plays seek there. */}
      <audio
        ref={audioRef}
        src={`${src}#t=${start},${end}`}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
    </>
  );
}
