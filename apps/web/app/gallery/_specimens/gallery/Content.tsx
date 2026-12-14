"use client";

import { useMemo, useRef, useState } from "react";
import {
  ActionTile,
  AddButton,
  Button,
  CaptionLine,
  CaptionList,
  CardCarousel,
  EmptyState,
  ErrorState,
  flyTo,
  Icon,
  IconButton,
  InfoRows,
  ListGroup,
  ListRow,
  ListRowSkeleton,
  MiniCard,
  MiniCardRow,
  Pager,
  QrCode,
  RollingNumber,
  StampPress,
  TallCard,
  TileRow,
} from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { findTermSpans } from "@/lib/glossary/match";
import styles from "../Gallery.module.css";
import { SAMPLE_LINES, SAMPLE_QR } from "../galleryData";
import { Section, Specimen } from "./frame";

export function ListSection() {
  const { t, plural } = useLanguage();
  return (
    <Section id="lists" title="Lists and tiles" note="Rows arrive one after another. A row that opens something is a link; a disabled row stays readable.">
      <Specimen label="ListGroup with rows: default, with meta and detail, disabled" wide>
        <ListGroup label={t.common.syntheticSpeech}>
          <ListRow icon="story" title={t.sampleTitles["heritage-2"]} subtitle={t.common.exampleComputerVoice} meta="0:21" detail={plural(t.home.heritageWords, 3)} href="/gallery" />
          <ListRow icon="place" title="Liwa" subtitle={t.home.region} detail={plural(t.home.heritageWords, 47)} />
          <ListRow icon="word" title="Mazayna" subtitle={t.common.loading} meta="مزاينة" metaLang="ar" disabled />
        </ListGroup>
      </Specimen>
      <Specimen label="ListGroup with a note (always on Mixat rows)" wide>
        <ListGroup label={t.common.realSpeechMixat} note={t.common.chosenExamples}>
          <ListRow icon="story" title={t.sampleTitles["mixat-test-00564"]} subtitle={t.common.realSpeechMixat} meta="0:09" />
        </ListGroup>
      </Specimen>
      <Specimen label="Loading rows" wide>
        <ListRowSkeleton />
        <ListRowSkeleton />
      </Specimen>
      <Specimen label="Empty list">
        <EmptyState title={t.common.empty} text={t.passport.empty.body} action={{ label: t.passport.empty.action, href: "/gallery" }} />
      </Specimen>
      <Specimen label="List that failed to load">
        <ErrorState title={t.common.error} text={t.clip.loadFailed} action={{ label: t.common.tryAgain, onClick: () => undefined }} />
      </Specimen>
      <Specimen label="Action tiles, one disabled" wide>
        <TileRow label={t.home.actions}>
          <ActionTile icon="listen" label={t.home.listen} href="/gallery" />
          <ActionTile icon="majlis" label={t.home.majlis} href="/gallery" />
          <ActionTile icon="voiceCard" label={t.home.voiceCard} href="/gallery" />
          <ActionTile icon="more" label={t.home.moreTile} disabled />
        </TileRow>
      </Specimen>
    </Section>
  );
}

export function CardSection() {
  const { t, plural } = useLanguage();
  const [flipped, setFlipped] = useState(false);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState(0);
  const cards = [0, 1, 2].map((n) => (
    <TallCard
      key={n}
      eyebrow={t.home.voiceCard.toUpperCase()}
      title={t.common.example}
      subtitle={t.home.region}
      badge={t.common.exampleComputerVoice}
    />
  ));
  return (
    <Section id="cards" title="Cards" note="Tall cards tilt and catch the light under a finger and flip to their back. Examples always carry their label. The carousel follows the finger, the centre card straightens while its neighbours stay tilted, and the pager under it changes shape as it goes. A small card on Home grows into the tall card: see Shared elements under Screens.">
      <Specimen label="Mini cards: one selected, the add button, the empty row" ground="dark" wide>
        <div className={styles.column}>
          <MiniCardRow label={t.home.voiceCards}>
            {[0, 1, 2].map((n) => (
              <MiniCard key={n} label={`${t.common.example} ${n + 1}`} selected={selected === n} onClick={() => setSelected(n)} />
            ))}
            <AddButton label={t.home.addVoiceCard} href="/gallery" />
          </MiniCardRow>
          <MiniCardRow label={t.home.voiceCards}>
            <AddButton label={t.home.addVoiceCard} showLabel href="/gallery" />
          </MiniCardRow>
        </div>
      </Specimen>
      <Specimen label="Tall card with tilt, flipping to its QR code" wide>
        <div className={styles.cardBox}>
          <TallCard
            eyebrow={t.home.voiceCard.toUpperCase()}
            title={t.common.example}
            subtitle={t.home.region}
            badge={t.common.exampleComputerVoice}
            tilt
            flipped={flipped}
            onFlip={() => setFlipped((on) => !on)}
            flipLabel={flipped ? t.voiceCard.showCard : t.voiceCard.showQr}
            back={<QrCode code={SAMPLE_QR} label={t.voiceCard.scanToListen} width={180} draw={flipped} />}
          />
        </div>
      </Specimen>
      <Specimen label="Carousel with its pager and add: the pager changes shape with the finger" wide>
        <div className={styles.carouselBox}>
          <CardCarousel
            index={index}
            onIndexChange={setIndex}
            label={t.home.voiceCards}
            pager={{ onAdd: () => undefined, addLabel: t.home.addVoiceCard }}
          >
            {cards}
          </CardCarousel>
          <p className={styles.small}>{plural(t.home.heritageWords, 12)}</p>
        </div>
      </Specimen>
      <Specimen label="Pager on its own, for a screen that places it elsewhere">
        <Pager count={3} index={1} />
      </Specimen>
    </Section>
  );
}

export function NumberSection() {
  const [value, setValue] = useState(138);
  const [seconds, setSeconds] = useState(42);
  return (
    <Section id="numbers" title="Numbers" note="Every number rolls digit by digit. Digits keep their own widths, so a 1 never leaves a gap.">
      <Specimen label="Integer, rolling in on first show" wide>
        <div className={styles.column}>
          <span className="type-number-xl">
            <RollingNumber value={value} label={`${value} words`} />
          </span>
          <div className={styles.row}>
            <Button variant="textDark" onClick={() => setValue((v) => v + 1)}>
              Add 1
            </Button>
            <Button variant="textDark" onClick={() => setValue((v) => v + 25)}>
              Add 25
            </Button>
            <Button variant="textDark" onClick={() => setValue((v) => Math.max(0, v - 1))}>
              Take 1
            </Button>
            <Button variant="textDark" onClick={() => setValue(1111)}>
              Make 1,111
            </Button>
          </div>
        </div>
      </Specimen>
      <Specimen label="Time">
        <div className={styles.column}>
          <span className="type-number-l">
            <RollingNumber value={seconds} format="time" rollIn={false} />
          </span>
          <Button variant="textDark" onClick={() => setSeconds((s) => s + 7)}>
            Add 7 s
          </Button>
        </div>
      </Specimen>
    </Section>
  );
}

/** Made-up Majlis links: what copy gives in full, shown without the scheme. */
const EXAMPLE_LINKS = [
  { url: "https://rawi-captions.vercel.app/majlis/join/619462", stage: false },
  { url: "https://rawi-captions.vercel.app/stage/c3f89372-9ad1-4d5e-a82b-97ef1afe843a", stage: true },
];

export function InfoSection() {
  const { t } = useLanguage();
  return (
    <Section id="info" title="Info rows" note="Label on the start side, value after it, copy at the end. A value that is still loading keeps its place. A long link stays on one line and copy gives all of it.">
      <Specimen label="Values, a link and copy" wide>
        <InfoRows
          title={t.word.info}
          rows={[
            { label: t.word.howToSay, value: "mazayna", copy: true },
            { label: t.word.place, value: "Madinat Zayed" },
            { label: t.word.timeOfYear, value: t.passport.visit.noTimeOfYear },
            { label: t.word.source, value: t.passport.publishers["Abu Dhabi Media Office"], href: "https://www.mediaoffice.abudhabi/" },
          ]}
        />
      </Specimen>
      <Specimen label="Loading and empty values" wide>
        <InfoRows rows={[{ label: t.word.howToSay }, { label: t.word.place }, { label: t.word.timeOfYear, value: "" }]} emptyValue={t.word.notHeard} />
      </Specimen>
      <Specimen label="Long links on one line (oneLine), inside a phone-wide card (flush)" wide>
        <div className={styles.infoCard}>
          <InfoRows
            flush
            title={t.majlis.invite}
            rows={EXAMPLE_LINKS.map((link) => ({
              label: link.stage ? t.majlis.stageLink : t.majlis.joinLink,
              value: link.url.replace(/^https:\/\//, ""),
              copy: link.url,
              oneLine: true,
            }))}
          />
        </div>
      </Specimen>
    </Section>
  );
}

type DemoWord = { done: number };

export function CaptionSection() {
  const { t, plural } = useLanguage();
  const [first, second] = SAMPLE_LINES;
  const firstWords = first.text.split(" ");
  const [progress, setProgress] = useState<DemoWord>({ done: 3 });
  const [collected, setCollected] = useState(4);
  const [fresh, setFresh] = useState<string[]>([]);
  const passport = useRef<HTMLSpanElement>(null);
  const marksFirst = useMemo(() => findTermSpans(first.text).map((s) => ({ start: s.start, end: s.end, id: s.termId })), [first.text]);
  const marksSecond = useMemo(() => findTermSpans(second.text).map((s) => ({ start: s.start, end: s.end, id: s.termId })), [second.text]);
  const partial = firstWords.slice(0, progress.done).join(" ");
  const finished = progress.done >= firstWords.length;
  return (
    <Section
      id="captions"
      title="Captions"
      note="Lines from Rawi's synthetic heritage sentences (text to speech, not a real speaker); the English was written for this page. Words arrive blurred and sharpen; a final line never moves or changes size."
    >
      <Specimen label="A line being heard, word by word" wide>
        <div className={styles.lines}>
          <CaptionLine
            text={partial}
            final={finished}
            translation={finished ? first.english : undefined}
            translationState={finished ? "ready" : "pending"}
            marks={marksFirst.filter((m) => m.end <= partial.length)}
            freshMarks={fresh}
          />
          <div className={styles.row}>
            <Button variant="textDark" disabled={finished} onClick={() => setProgress((p) => ({ done: p.done + 1 }))}>
              Next word
            </Button>
            <Button
              variant="textDark"
              onClick={() => {
                setProgress({ done: 0 });
                setFresh([]);
              }}
            >
              Start again
            </Button>
          </div>
        </div>
      </Specimen>
      <Specimen label="Final line, translation ready, a new heritage word lit up" wide>
        <div className={styles.lines}>
          <CaptionLine
            text={second.text}
            final
            translation={second.english}
            marks={marksSecond}
            freshMarks={marksSecond.map((m) => m.id)}
            animate={false}
            onMarkClick={(_, element) => {
              if (passport.current) {
                void flyTo(element, passport.current).then(() => setCollected((n) => n + 1));
              }
            }}
          />
          <span ref={passport} className={styles.passportChip}>
            <IconButton name="passport" label={t.home.passport} tone="onLight" />
            <RollingNumber value={collected} rollIn={false} label={plural(t.passport.counterLabel, collected)} />
          </span>
          <p className={styles.small} lang="en" dir="ltr">
            Tap the lit word to send it to the passport.
          </p>
        </div>
      </Specimen>
      <Specimen label="Translation still on its way: its space is kept" wide>
        <CaptionLine text={second.text} final translationState="pending" marks={marksSecond} animate={false} />
      </Specimen>
      <Specimen label="Translation failed" wide>
        <CaptionLine text={second.text} final translationState="failed" marks={marksSecond} animate={false} />
      </Specimen>
      <Specimen label="Saved captions in a list, on dark" ground="dark" wide>
        <div className={styles.captionListBox}>
          <CaptionList label={t.caption.label}>
            <CaptionLine text={first.text} final translation={first.english} marks={marksFirst} tone="dark" animate={false} />
            <CaptionLine text={second.text} final translation={second.english} marks={marksSecond} tone="dark" animate={false} />
          </CaptionList>
        </div>
      </Specimen>
    </Section>
  );
}

export function QrSection() {
  const [run, setRun] = useState(0);
  return (
    <Section id="qr" title="QR code" note="Navy on white with the standard quiet zone. When a card is published it draws itself corner to corner; with reduced motion it fades in.">
      <Specimen label="Still">
        <QrCode code={SAMPLE_QR} label="QR code for rawi-captions.vercel.app" width={180} />
      </Specimen>
      <Specimen label="Drawing itself">
        <div className={styles.column}>
          <QrCode key={run} code={SAMPLE_QR} label="QR code for rawi-captions.vercel.app" width={180} draw />
          <Button variant="textDark" onClick={() => setRun((n) => n + 1)}>
            Draw again
          </Button>
        </div>
      </Specimen>
    </Section>
  );
}

const STAMPS = [
  { word: "مزاينة", angle: -4 },
  { word: "بشت", angle: 3 },
  { word: "غاف", angle: -2 },
];

export function StampSection() {
  const [run, setRun] = useState(0);
  return (
    <Section
      id="stamps"
      title="Passport stamps"
      note="A word heard for the first time presses into the passport with a small turn: it comes down large and turned, lands a little squashed at its resting angle and settles. With reduced motion it fades in where it rests."
    >
      <Specimen label="Three words pressing in, one after another" wide>
        <div className={styles.column}>
          <div className={styles.row}>
            {STAMPS.map(({ word, angle }, index) => (
              <StampPress key={`${run}-${word}`} play angle={angle} delay={index * 140}>
                <span className={styles.stampTile} lang="ar" dir="rtl">
                  <Icon name="word" size={20} />
                  {word}
                </span>
              </StampPress>
            ))}
          </div>
          <Button variant="textDark" onClick={() => setRun((n) => n + 1)}>
            Press again
          </Button>
        </div>
      </Specimen>
      <Specimen label="Already pressed: no motion">
        <StampPress angle={-4}>
          <span className={styles.stampTile} lang="ar" dir="rtl">
            <Icon name="word" size={20} />
            {"كنعد"}
          </span>
        </StampPress>
      </Specimen>
    </Section>
  );
}
