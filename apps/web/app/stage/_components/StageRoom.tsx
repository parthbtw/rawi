"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Button,
  CaptionLine,
  ErrorState,
  LanguageBadge,
  QrCode,
  StageGround,
  StageLights,
  StagePanel,
} from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { createMajlisApi, MajlisApiError, type MajlisApi } from "@/lib/majlis/client";
import { subscribeNothing } from "@/lib/majlis/clientOnly";
import { lineMarks, nativeName, translationOf } from "@/lib/majlis/display";
import { joinUrl, shortJoinAddress } from "@/lib/majlis/joinLink";
import { ARABIC_ONLY } from "@/lib/majlis/languages";
import { PAGE_LINES } from "@/lib/majlis/limits";
import {
  backlogAfter,
  languagesShown,
  newestQuestion,
  STAGE_HEIGHT,
  STAGE_LINES,
  STAGE_QUESTION_MS,
  STAGE_WIDTH,
  stageScale,
} from "@/lib/majlis/stage";
import type { MajlisLine, MajlisRealtime, MajlisRoom, PublicQuestion } from "@/lib/majlis/types";
import { useRoomFeed } from "@/lib/majlis/useRoomFeed";
import { makeQrCode } from "@/lib/voicecard/qr";
import { MajlisLoading } from "../../majlis/_components/Loading";
import { WithAddress } from "../../majlis/_components/WithAddress";
import styles from "./StageRoom.module.css";

type Opened = {
  room: MajlisRoom;
  questions: PublicQuestion[];
  realtime: MajlisRealtime;
  lines: MajlisLine[];
};

type Load =
  | { kind: "loading" }
  | { kind: "ready"; opened: Opened }
  | { kind: "failed"; reason: "not_found" | "unavailable" | "network" };

function subscribeResize(callback: () => void): () => void {
  window.addEventListener("resize", callback);
  return () => window.removeEventListener("resize", callback);
}

function windowScale(): number {
  return stageScale(window.innerWidth, window.innerHeight);
}

function subscribeFullScreen(callback: () => void): () => void {
  document.addEventListener("fullscreenchange", callback);
  return () => document.removeEventListener("fullscreenchange", callback);
}

function isFullScreen(): boolean {
  return document.fullscreenElement !== null;
}

function canGoFullScreen(): boolean {
  return document.fullscreenEnabled === true;
}

function currentOrigin(): string {
  return window.location.origin;
}

/**
 * The big screen of a room, for the laptop that drives the projector: the
 * newest lines in large type, a question the host chose, the code and QR
 * code to join, a light for each phone and a badge for each reading
 * language. It reads the room like a phone but is not counted as one.
 */
export function StageRoom({ roomId, lang }: { roomId: string; lang: string }) {
  const { t } = useLanguage();
  const api = useMemo(() => createMajlisApi(), []);
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load>({ kind: "loading" });

  useEffect(() => {
    let gone = false;
    const open = async () => {
      try {
        const answer = await api.room(roomId);
        const page = await api.linesAfter(roomId, backlogAfter(answer.room.line_count), PAGE_LINES);
        if (gone) return;
        setLoad({
          kind: "ready",
          opened: { room: answer.room, questions: answer.questions, realtime: answer.realtime, lines: page.lines },
        });
      } catch (error) {
        if (gone) return;
        const code = error instanceof MajlisApiError ? error.code : "network";
        setLoad({
          kind: "failed",
          reason: code === "room_not_found" ? "not_found" : code === "majlis_unavailable" ? "unavailable" : "network",
        });
      }
    };
    void open();
    return () => {
      gone = true;
    };
  }, [api, roomId, attempt]);

  if (load.kind === "loading") return <MajlisLoading onDark />;
  if (load.kind === "failed") {
    const retry =
      load.reason === "network"
        ? {
            label: t.common.tryAgain,
            onClick: () => {
              setLoad({ kind: "loading" });
              setAttempt((n) => n + 1);
            },
          }
        : undefined;
    return (
      <StageGround>
        <main className={styles.message}>
          <h1 className="sr-only">{t.majlis.stageTitle}</h1>
          <ErrorState
            onDark
            title={
              load.reason === "not_found"
                ? t.majlis.roomGone
                : load.reason === "unavailable"
                  ? t.majlis.joinErrors.majlis_unavailable
                  : t.majlis.joinErrors.network
            }
            text={load.reason === "not_found" ? t.majlis.stageNoRoom : undefined}
            action={retry}
          />
        </main>
      </StageGround>
    );
  }
  return <StageView api={api} opened={load.opened} lang={lang} />;
}

// When a line arrived on this screen, by performance.now().
type Arrival = { at: number };

// A translation still on its way is drawn again this often, so one that
// never comes stops holding its place.
const PENDING_TICK_MS = 5_000;

function StageView({ api, opened, lang }: { api: MajlisApi; opened: Opened; lang: string }) {
  const { t, plural } = useLanguage();
  const { room } = opened;
  const scale = useSyncExternalStore(subscribeResize, windowScale, () => 1);
  const fullScreen = useSyncExternalStore(subscribeFullScreen, isFullScreen, () => false);
  const fullScreenAllowed = useSyncExternalStore(subscribeNothing, canGoFullScreen, () => false);
  const origin = useSyncExternalStore(subscribeNothing, currentOrigin, () => "");

  // Lines on screen when it opened appear at once; new ones arrive word
  // after word, and a heritage word heard for the first time lights up.
  const [arrivals, setArrivals] = useState<Record<number, Arrival>>({});
  const [fresh, setFresh] = useState<Record<number, readonly string[]>>({});
  const heard = useRef<Set<string> | null>(null);
  const { state } = useRoomFeed({
    api,
    roomId: room.id,
    topic: room.topic,
    readerId: null,
    lang,
    realtime: opened.realtime,
    lines: opened.lines,
    questions: opened.questions,
    phones: room.phones,
    roomStatus: room.status,
    onArrival: (seq, source, line) => {
      heard.current ??= new Set();
      const ids = lineMarks(line.ar).map((mark) => mark.id);
      const added = ids.filter((id) => !heard.current?.has(id));
      for (const id of added) heard.current.add(id);
      if (source === "join") return;
      const arrival = { at: performance.now() };
      setArrivals((current) => (seq in current ? current : { ...current, [seq]: arrival }));
      if (added.length > 0) setFresh((marks) => ({ ...marks, [seq]: added }));
    },
  });

  // A question shows when the host chooses it, for half a minute. Those
  // chosen before the screen opened do not show again.
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set(opened.questions.map((q) => q.id)));
  const [showing, setShowing] = useState<{ question: PublicQuestion; key: number } | null>(null);
  const newest = newestQuestion(state.questions, seen);
  if (newest !== null) {
    setSeen(new Set([...seen, ...state.questions.map((question) => question.id)]));
    setShowing({ question: newest, key: (showing?.key ?? 0) + 1 });
  }
  useEffect(() => {
    if (showing === null) return;
    const timer = window.setTimeout(() => setShowing(null), STAGE_QUESTION_MS);
    return () => window.clearTimeout(timer);
  }, [showing]);

  // A clock for translations still on their way.
  const lines = state.lines.slice(-STAGE_LINES);
  const [now, setNow] = useState(() => performance.now());
  const anyPending = lang !== ARABIC_ONLY && lines.some((line) => !line.tr[lang] && line.seq in arrivals);
  useEffect(() => {
    if (!anyPending) return;
    const timer = window.setInterval(() => setNow(performance.now()), PENDING_TICK_MS);
    return () => window.clearInterval(timer);
  }, [anyPending]);

  // Only whole lines show: from the newest back, as many as fit under a
  // question, if one shows. The newest line always shows.
  const mainBox = useRef<HTMLDivElement>(null);
  const questionBox = useRef<HTMLDivElement>(null);
  const linesBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const main = mainBox.current;
    const box = linesBox.current;
    if (main === null || box === null) return;
    const fit = () => {
      const children = Array.from(box.children) as HTMLElement[];
      for (const child of children) child.style.display = "";
      const panel = box.parentElement;
      const panelStyle = panel === null ? null : getComputedStyle(panel);
      const padding = panelStyle === null ? 0 : parseFloat(panelStyle.paddingTop) + parseFloat(panelStyle.paddingBottom);
      const question = questionBox.current;
      const above = question === null ? 0 : question.offsetHeight + (parseFloat(getComputedStyle(main).rowGap) || 0);
      const available = main.clientHeight - padding - above;
      const gap = parseFloat(getComputedStyle(box).rowGap) || 0;
      let used = 0;
      for (let index = children.length - 1; index >= 0; index -= 1) {
        const next = used + children[index].offsetHeight + (used > 0 ? gap : 0);
        if (next > available && index < children.length - 1) {
          for (let older = index; older >= 0; older -= 1) children[older].style.display = "none";
          break;
        }
        used = next;
      }
    };
    fit();
    void document.fonts?.ready.then(fit);
  });

  const goFullScreen = useCallback(() => {
    void document.documentElement.requestFullscreen?.().catch(() => {});
  }, []);

  const code = room.code;
  const url = code !== null && origin !== "" ? joinUrl(origin, code) : null;
  const qr = useMemo(() => (url === null ? null : makeQrCode(url, "M")), [url]);
  const languages = languagesShown(room.langs, state.lines);
  const over = state.roomStatus !== "open";

  return (
    <StageGround>
      <main className={styles.viewport}>
        <h1 className="sr-only">{room.title?.trim() || t.majlis.stageTitle}</h1>
        <div
          className={styles.canvas}
          style={{ width: STAGE_WIDTH, height: STAGE_HEIGHT, transform: `translate(-50%, -50%) scale(${scale})` }}
        >
          <div className={styles.layout}>
            <div ref={mainBox} className={styles.main}>
              {showing !== null ? (
                <div ref={questionBox}>
                  <StagePanel key={showing.key}>
                    <StageQuestion question={showing.question} />
                  </StagePanel>
                </div>
              ) : null}
              <div className={styles.captions}>
                <StagePanel>
                  {over ? (
                    <p className={styles.note}>{t.majlis.stageEnded}</p>
                  ) : lines.length === 0 ? (
                    <p className={styles.note}>{t.majlis.stageWaiting}</p>
                  ) : (
                    <div ref={linesBox} className={styles.lines}>
                      {lines.map((line) => {
                        // A line that was here before the screen opened, or
                        // waited too long, shows no translation row at all.
                        const translation = translationOf(line, lang, {
                          arrivedAt: arrivals[line.seq]?.at ?? Number.NEGATIVE_INFINITY,
                          now,
                          catchingUp: false,
                        });
                        return (
                          <CaptionLine
                            key={line.seq}
                            text={line.ar}
                            final
                            translation={translation.text}
                            translationLang={lang}
                            translationState={translation.state === "failed" ? "none" : translation.state}
                            marks={lineMarks(line.ar)}
                            freshMarks={fresh[line.seq]}
                            animate={line.seq in arrivals}
                            size="stage"
                            tone="dark"
                          />
                        );
                      })}
                    </div>
                  )}
                </StagePanel>
              </div>
            </div>
            <aside className={styles.side} aria-label={t.majlis.readAlong}>
              {url !== null && qr !== null && code !== null && !over ? (
                // On the navy panel, like the captions: white text on the
                // bare ground stays under 3 to 1 where the ground is pale.
                <StagePanel>
                  <div className={styles.join}>
                    <p className={styles.readAlong}>{t.majlis.readAlong}</p>
                    <QrCode code={qr} label={url} width={280} />
                    <p className={styles.scan}>
                      <WithAddress text={t.majlis.scanOrType} address={shortJoinAddress(origin)} />
                    </p>
                    <p className={styles.code} dir="ltr">
                      {`${code.slice(0, 3)} ${code.slice(3)}`}
                    </p>
                  </div>
                </StagePanel>
              ) : null}
              <StageLights count={state.phones} label={plural(t.majlis.readers, state.phones)} />
              {languages.length > 0 ? (
                <div className={styles.badges}>
                  {languages.map((language) => (
                    <LanguageBadge key={language} lang={language}>
                      {nativeName(language)}
                    </LanguageBadge>
                  ))}
                </div>
              ) : null}
            </aside>
          </div>
        </div>
        {fullScreenAllowed && !fullScreen ? (
          <div className={styles.corner}>
            <Button variant="light" onClick={goFullScreen}>
              {t.majlis.fullScreen}
            </Button>
          </div>
        ) : null}
      </main>
    </StageGround>
  );
}

// A question in standard Arabic, with the visitor's own words under it. A
// long one is cut after a few lines, so the captions keep their place.
function StageQuestion({ question }: { question: PublicQuestion }) {
  const { t } = useLanguage();
  return (
    <div className={styles.question}>
      <p className={styles.questionLabel}>
        {t.majlis.question}
        {question.ar !== null ? ` \u00b7 ${t.majlis.standardArabic}` : ""}
      </p>
      {question.ar !== null ? (
        <p className={styles.questionArabic} lang="ar" dir="rtl">
          {question.ar}
        </p>
      ) : null}
      {question.lang !== ARABIC_ONLY || question.ar === null ? (
        <p className={styles.asked} lang={question.lang} dir="auto">
          {question.text}
        </p>
      ) : null}
    </div>
  );
}
