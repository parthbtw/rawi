"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Banner,
  Button,
  CaptionLine,
  DragSheet,
  FloatingPill,
  LanguageBadge,
  ListGroup,
  ListRow,
  LivePill,
  LoadingState,
  type MarkHandle,
  SectionHeader,
  Sheet,
  Skeleton,
  StageGround,
  StageLights,
  StagePanel,
  Toast,
} from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "../Gallery.module.css";
import { SAMPLE_LINES } from "../galleryData";
import { Section, Specimen, useDemoVoice } from "./frame";

export function StatusSection() {
  const { t } = useLanguage();
  const [toast, setToast] = useState(false);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(false), 2400);
    return () => window.clearTimeout(id);
  }, [toast]);
  return (
    <Section id="status" title="Loading, offline and errors" note="No spinners: the folding mark is the loading state. Errors say what happened and what to do.">
      <Specimen label="Banner: info" wide>
        <Banner>{t.voiceCard.recordNotice}</Banner>
      </Specimen>
      <Specimen label="Banner: waking the speech model" wide>
        <Banner tone="waking">{t.common.wakingModel}</Banner>
      </Specimen>
      <Specimen label="Banner: offline" wide>
        <Banner tone="offline">{t.common.offline}</Banner>
      </Specimen>
      <Specimen label="Banner: error with an action" wide>
        <Banner tone="error" action={{ label: t.common.tryAgain, onClick: () => undefined }}>
          {t.voiceCard.errors.network}
        </Banner>
      </Specimen>
      <Specimen label="Banner: success" wide>
        <Banner tone="success">{t.voiceCard.steps.done}</Banner>
      </Specimen>
      <Specimen label="Banner on dark: waking" ground="dark" wide>
        <Banner tone="waking" onDark>
          {t.common.wakingModel}
        </Banner>
      </Specimen>
      <Specimen label="Loading state">
        <LoadingState label={t.common.loading} />
      </Specimen>
      <Specimen label="Loading state on dark" ground="dark">
        <LoadingState label={t.common.loading} onDark />
      </Specimen>
      <Specimen label="Skeleton lines">
        <div className={styles.column}>
          <Skeleton width="80%" />
          <Skeleton width="60%" />
          <Skeleton width={120} height={20} radius={10} />
        </div>
      </Specimen>
      <Specimen label="Toast" contain>
        <Button variant="textDark" onClick={() => setToast(true)}>
          Show a toast
        </Button>
        <Toast open={toast}>{t.common.copied}</Toast>
      </Specimen>
    </Section>
  );
}

export function SheetSection() {
  const { t, plural } = useLanguage();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [tall, setTall] = useState(false);
  return (
    <Section id="sheets" title="Sheets" note="A sheet follows the finger, snaps open or closed, and stretches past its top. The page behind sinks and fades towards black, and comes back with the finger as the sheet is dragged down. Escape closes the sheet on top, and focus goes back to the control that opened it.">
      <Specimen label="Sheet on the page, with a section header" ground="dark" wide>
        <Sheet grabber="dark" as="div">
          <SectionHeader title={t.home.places} action={<Link href="/gallery">{t.home.viewAll}</Link>} level={3} />
          <ListGroup>
            <ListRow icon="place" title="Liwa" subtitle={t.home.region} detail={plural(t.home.heritageWords, 47)} />
          </ListGroup>
        </Sheet>
      </Specimen>
      <Specimen label="Sheet that rises over the page">
        <div className={styles.column}>
          <Button variant="dark" onClick={() => setOpen(true)}>
            Open a sheet
          </Button>
          <Button variant="textDark" onClick={() => setTall(true)}>
            Open a full height sheet
          </Button>
        </div>
      </Specimen>
      <DragSheet open={open} onClose={() => setOpen(false)} label={t.word.info}>
        <div className={styles.sheetBody}>
          <h3 className="type-title-2">{t.word.info}</h3>
          <p className="type-body-long">{t.passport.intro}</p>
          <Button variant="textDark" onClick={() => setConfirm(true)}>
            Open a second sheet on top
          </Button>
          <Button variant="dark" block onClick={() => setOpen(false)}>
            {t.common.close}
          </Button>
        </div>
      </DragSheet>
      <DragSheet open={confirm} onClose={() => setConfirm(false)} label="Second sheet">
        <div className={styles.sheetBody}>
          <p className="type-body-long" lang="en" dir="ltr">
            Only this sheet takes focus. The sheet under it and the page wait.
          </p>
          <Button variant="dark" block onClick={() => setConfirm(false)}>
            {t.common.close}
          </Button>
        </div>
      </DragSheet>
      <DragSheet open={tall} onClose={() => setTall(false)} label={t.home.stories} height="full">
        <div className={styles.sheetBody}>
          <h3 className="type-title-2">{t.home.stories}</h3>
          <ListGroup label={t.common.syntheticSpeech}>
            <ListRow icon="story" title={t.sampleTitles["heritage-2"]} subtitle={t.common.exampleComputerVoice} />
          </ListGroup>
        </div>
      </DragSheet>
    </Section>
  );
}

/** The demo recorder: a wait for the microphone, recording, a wait for the last captions. */
type RecorderPhase = "idle" | "opening" | "recording" | "finishing";

export function PillSection() {
  const { t, plural } = useLanguage();
  const meter = useRef<MarkHandle>(null);
  const waitingMeter = useRef<MarkHandle>(null);
  const live = useRef<MarkHandle>(null);
  const [phase, setPhase] = useState<RecorderPhase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [phones, setPhones] = useState(4);
  useDemoVoice(true, (rms) => {
    meter.current?.setLoudness(rms);
    // Fed like any meter: the waiting state shows over the voice.
    waitingMeter.current?.setLoudness(rms);
    live.current?.setLoudness(rms);
  });
  useEffect(() => {
    if (phase === "recording") {
      const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
      return () => window.clearInterval(id);
    }
    if (phase === "opening" || phase === "finishing") {
      const next = phase === "opening" ? "recording" : "idle";
      const id = window.setTimeout(() => setPhase(next), phase === "opening" ? 1200 : 2400);
      return () => window.clearTimeout(id);
    }
  }, [phase]);
  const pillLabels = {
    label: t.pill.navigation,
    homeLabel: t.pill.home,
    recordLabel: t.pill.record,
    moreLabel: t.pill.more,
    homeHref: "/gallery",
    moreHref: "/gallery",
  };
  return (
    <Section
      id="pills"
      title="Pills"
      note="The mark in the floating pill grows into the recorder in place. While it waits for the microphone, and for the last captions after Stop, the mark folds and unfolds and Stop is dimmed. During a Majlis the live pill stays at the top of every screen. The voice here is made up and silent."
    >
      <Specimen label="Floating pill" contain wide>
        <div className={styles.pillBox}>
          <FloatingPill
            {...pillLabels}
            onRecord={() => {
              setSeconds(0);
              setPhase("opening");
            }}
            recording={
              phase === "idle"
                ? null
                : {
                    seconds,
                    busy: phase !== "recording",
                    onStop: () => setPhase("finishing"),
                    stopLabel: t.pill.stopRecording,
                    timerLabel: plural(t.pill.recordingFor, seconds),
                  }
            }
            meterRef={meter}
          />
        </div>
      </Specimen>
      <Specimen label="Floating pill: waiting (busy)" contain wide>
        <div className={styles.pillBox}>
          <FloatingPill
            {...pillLabels}
            recording={{
              seconds: 42,
              busy: true,
              onStop: () => {},
              stopLabel: t.pill.stopRecording,
              timerLabel: plural(t.pill.recordingFor, 42),
            }}
            meterRef={waitingMeter}
          />
        </div>
      </Specimen>
      <Specimen label="Live pill" contain wide>
        <div className={styles.pillBox}>
          <LivePill href="/gallery" label={t.home.majlis} phones={phones} phonesLabel={`${phones} phones`} meterRef={live} />
          <div className={styles.pillControls}>
            <Button variant="textDark" onClick={() => setPhones((n) => n + 1)}>
              One more phone
            </Button>
          </div>
        </div>
      </Specimen>
    </Section>
  );
}

const STAGE_W = 1920;
const STAGE_H = 1080;

export function StageSection() {
  const [first, second] = SAMPLE_LINES;
  const [phones, setPhones] = useState(12);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / STAGE_W));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <Section id="stage" title="Stage" note="The screen behind the speaker at 1920 x 1080, shown here scaled down. Each phone in the room is a light; each reading language is a badge.">
      <Specimen label="Stage ground with captions, lights and language badges" wide>
        <div ref={box} className={styles.stageBox} style={{ height: STAGE_H * scale }}>
          <div className={styles.stageInner} style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }}>
            <StageGround>
              <div className={styles.stageLayout}>
                <StagePanel>
                  <CaptionLine text={first.text} final translation={first.english} size="stage" tone="dark" animate={false} />
                  <CaptionLine text={second.text} final translationState="pending" size="stage" tone="dark" animate={false} />
                </StagePanel>
                <div className={styles.stageSide}>
                  <StageLights count={phones} label={`${phones} phones in the room`} />
                  <div className={styles.row}>
                    <LanguageBadge lang="en">English</LanguageBadge>
                    <LanguageBadge lang="hi">हिन्दी</LanguageBadge>
                    <LanguageBadge lang="ur">اردو</LanguageBadge>
                  </div>
                </div>
              </div>
            </StageGround>
          </div>
        </div>
        <div className={styles.row}>
          <Button variant="textDark" onClick={() => setPhones((n) => n + 1)}>
            One more phone
          </Button>
          <Button variant="textDark" onClick={() => setPhones((n) => Math.max(0, n - 1))}>
            One phone leaves
          </Button>
        </div>
      </Specimen>
    </Section>
  );
}

export function ScreenSection() {
  return (
    <Section id="screens" title="Screens built from these parts" note="Specimens at phone size. The app thread builds the real routes from them.">
      <Specimen label="Welcome">
        <Link href="/gallery/welcome">Open the Welcome specimen</Link>
      </Specimen>
      <Specimen label="Home">
        <Link href="/gallery/home">Open the Home specimen</Link>
      </Specimen>
      <Specimen label="Shared elements: a small card grows into the tall card, a story row opens into its player">
        <Link href="/gallery/motion">Open the shared elements specimen</Link>
      </Specimen>
    </Section>
  );
}
