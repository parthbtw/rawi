"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Banner,
  Button,
  CaptionLine,
  CaptionList,
  DragSheet,
  EmptyState,
  flyTo,
  Icon,
  IconButton,
  RollingNumber,
  Segmented,
  SheetHost,
  swapInPlace,
  Toast,
} from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { MajlisApi } from "@/lib/majlis/client";
import { collectedUpTo, saveReader, setCollectedUpTo } from "@/lib/majlis/device";
import { languageOptions, lineMarks, lineTermIds, translationOf } from "@/lib/majlis/display";
import type { JoinResponse, MajlisLine, PublicQuestion } from "@/lib/majlis/types";
import { useRoomFeed } from "@/lib/majlis/useRoomFeed";
import { collect } from "@/lib/passport/store";
import { usePassport } from "@/lib/passport/usePassport";
import { AskSheet } from "./AskSheet";
import { QuestionCard } from "./QuestionCard";
import { WordSheet } from "./WordSheet";
import styles from "./ReaderRoom.module.css";

type Props = {
  api: MajlisApi;
  join: JoinResponse;
  code: string;
  lang: string;
  onLeave: () => void;
};

type Arrival = { at: number; animate: boolean };

type Item =
  | { kind: "line"; line: MajlisLine }
  | { kind: "question"; question: PublicQuestion };

// The phone says "Reconnecting" only when the live connection has not come
// up this long after the page opened, or was lost after it came up.
const CONNECT_GRACE_MS = 4_000;
// While a translation may still arrive, the lines are drawn again this often
// so a late one can turn into "could not be translated".
const PENDING_TICK_MS = 5_000;

/**
 * A phone in a room: the Arabic lines with the reading language under each,
 * heritage words that open their meaning and go to the Word passport,
 * questions the host chose, and a way to ask one.
 */
export function ReaderRoom({ api, join, code, lang: firstLang, onLeave }: Props) {
  const { t, lang: uiLang, plural } = useLanguage();
  const room = join.room;
  // Lines said before this phone came appear at once; new ones arrive word
  // after word.
  const [arrivals, setArrivals] = useState<Record<number, Arrival>>(() =>
    Object.fromEntries(join.lines.map((line) => [line.seq, { at: 0, animate: false }])),
  );
  // Heritage words go to the Word passport once per line. After a reload,
  // the lines counted before are skipped.
  const [countedBefore] = useState(() => collectedUpTo(room.id));
  const counted = useRef(new Set<number>());
  const [fresh, setFresh] = useState<Record<number, readonly string[]>>({});
  const flights = useRef<{ seq: number; ids: readonly string[] }[]>([]);
  const { state, setLang } = useRoomFeed({
    api,
    roomId: room.id,
    topic: room.topic,
    readerId: join.reader_id,
    lang: firstLang,
    realtime: join.realtime,
    lines: join.lines,
    phones: room.phones,
    roomStatus: room.status,
    onArrival: (seq, source, line) => {
      if (source !== "join") {
        const arrival = { at: performance.now(), animate: source === "live" || source === "poll" };
        setArrivals((current) => (seq in current ? current : { ...current, [seq]: arrival }));
      }
      if (seq <= countedBefore || counted.current.has(seq)) return;
      counted.current.add(seq);
      setCollectedUpTo(room.id, seq);
      const ids = lineTermIds(line.ar);
      if (ids.length === 0) return;
      const added = collect(ids, "majlis");
      if (added.length === 0) return;
      flights.current.push({ seq, ids: added });
      setFresh((current) => ({ ...current, [seq]: added }));
    },
  });
  const lang = state.lang;

  // Live or reconnecting, without a flash of "Reconnecting" while the first
  // connection opens.
  const [graceOver, setGraceOver] = useState(false);
  const [everLive, setEverLive] = useState(false);
  if (state.live === "live" && !everLive) setEverLive(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setGraceOver(true), CONNECT_GRACE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const showReconnecting = state.live !== "live" && (everLive || graceOver);

  const passport = usePassport();
  const badge = useRef<HTMLSpanElement>(null);

  // A word new to the passport flies from its line to the passport count.
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = badge.current;
    const pending = flights.current.splice(0);
    if (!target || pending.length === 0) return;
    for (const flight of pending) {
      for (const id of flight.ids) {
        const word = list.current?.querySelector<HTMLElement>(
          `[data-seq="${flight.seq}"] [data-term-id="${CSS.escape(id)}"]`,
        );
        if (word) void flyTo(word, target);
      }
    }
  }, [fresh]);

  // A clock for translations still on their way.
  const [now, setNow] = useState(() => performance.now());
  const anyPending = lang !== "ar" && state.lines.some((line) => !line.tr[lang]);
  useEffect(() => {
    if (!anyPending) return;
    const timer = window.setInterval(() => setNow(performance.now()), PENDING_TICK_MS);
    return () => window.clearInterval(timer);
  }, [anyPending]);

  // A question shows after the line that was last when it arrived.
  const [anchors, setAnchors] = useState<Record<string, number>>({});
  const lastSeq = state.lines.at(-1)?.seq ?? -1;
  const unanchored = state.questions.filter((question) => !(question.id in anchors));
  if (unanchored.length > 0) {
    setAnchors({ ...anchors, ...Object.fromEntries(unanchored.map((question) => [question.id, lastSeq])) });
  }
  const items: Item[] = [];
  const byAnchor = new Map<number, PublicQuestion[]>();
  for (const question of state.questions) {
    const anchor = anchors[question.id] ?? lastSeq;
    byAnchor.set(anchor, [...(byAnchor.get(anchor) ?? []), question]);
  }
  for (const question of byAnchor.get(-1) ?? []) items.push({ kind: "question", question });
  for (const line of state.lines) {
    items.push({ kind: "line", line });
    for (const question of byAnchor.get(line.seq) ?? []) items.push({ kind: "question", question });
  }

  const changeLang = useCallback(
    (next: string) => {
      // The lines change language as one crossfade on the spot.
      swapInPlace(() => setLang(next));
      saveReader({ lang: next });
    },
    [setLang],
  );

  const [askOpen, setAskOpen] = useState(false);
  const [toast, setToast] = useState(false);
  const [word, setWord] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(false), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (state.roomStatus === "deleted") {
    return (
      <main className={styles.deleted}>
        <EmptyState
          title={t.majlis.deletedTitle}
          text={t.majlis.deletedText}
          action={{ label: t.majlis.joinAnother, onClick: onLeave }}
        />
      </main>
    );
  }

  const last = state.lines.at(-1);
  const lastTranslation = last ? translationOf(last, lang, { arrivedAt: undefined, now, catchingUp: false }) : null;
  const announce = last ? [last.ar, lastTranslation?.text].filter(Boolean).join(". ") : undefined;
  const title = room.title?.trim() || t.majlis.roomWithCode.replace("{code}", code);

  return (
    <SheetHost>
      <div className={styles.screen}>
        <header className={styles.top}>
          <IconButton name="back" label={t.majlis.leave} onClick={onLeave} />
          <div className={styles.heading}>
            <h1 className={styles.title} dir="auto">
              {title}
            </h1>
            <p className={styles.status}>
              {/* Live and Reconnecting speak of an open room only. */}
              {state.roomStatus !== "open" ? null : state.live === "live" ? (
                <span className={styles.live}>
                  <span className={styles.liveDot} aria-hidden="true" />
                  {t.majlis.live}
                </span>
              ) : showReconnecting ? (
                <span className={styles.reconnecting}>
                  <Icon name="offline" size={13} />
                  {t.majlis.reconnecting}
                </span>
              ) : null}
              <span className={styles.phones}>
                <Icon name="phone" size={13} />
                <RollingNumber value={state.phones} rollIn={false} label={plural(t.majlis.phones, state.phones)} />
              </span>
            </p>
          </div>
          <span
            ref={badge}
            className={styles.passport}
            role="img"
            aria-label={plural(t.passport.counterLabel, passport.words.length)}
          >
            <Icon name="passport" size={17} />
            <RollingNumber value={passport.words.length} rollIn={false} />
          </span>
        </header>

        <div className={styles.languages}>
          <Segmented
            label={t.language.readingLanguage}
            options={languageOptions(t.majlis.arabicOnly, uiLang)}
            value={lang}
            onChange={changeLang}
          />
        </div>

        {state.roomStatus === "ended" ? (
          <div className={styles.banner}>
            <Banner tone="info">{t.majlis.ended}</Banner>
          </div>
        ) : state.catchingUp ? (
          <div className={styles.banner}>
            <Banner tone="waking">{t.majlis.catchingUp}</Banner>
          </div>
        ) : null}

        <div ref={list} className={styles.listBox}>
          {items.length === 0 ? (
            <div className={styles.empty}>
              <EmptyState title={t.majlis.waitingTitle} text={t.majlis.waitingText} />
            </div>
          ) : (
            <CaptionList label={t.caption.label} announce={announce} className={styles.list}>
              {items.map((item) => {
                if (item.kind === "question") {
                  return (
                    <div key={`q-${item.question.id}`} className={styles.item}>
                      <QuestionCard question={item.question} />
                    </div>
                  );
                }
                const line = item.line;
                const arrival = arrivals[line.seq];
                const translation = translationOf(line, lang, {
                  arrivedAt: arrival?.at,
                  now,
                  catchingUp: state.catchingUp,
                });
                return (
                  <div key={`l-${line.seq}`} className={styles.item} data-seq={line.seq}>
                    <CaptionLine
                      text={line.ar}
                      final
                      translation={translation.text}
                      translationLang={lang}
                      translationState={translation.state}
                      marks={lineMarks(line.ar)}
                      freshMarks={fresh[line.seq] ?? []}
                      onMarkClick={(id) => setWord(id)}
                      animate={arrival?.animate ?? false}
                      size="phone"
                      tone="light"
                    />
                  </div>
                );
              })}
            </CaptionList>
          )}
        </div>

        {state.roomStatus === "open" ? (
          <div className={styles.bottom}>
            <Button variant="dark" block icon="message" onClick={() => setAskOpen(true)}>
              {t.majlis.ask}
            </Button>
          </div>
        ) : null}
      </div>

      <DragSheet open={askOpen} onClose={() => setAskOpen(false)} label={t.majlis.askTitle}>
        <AskSheet
          api={api}
          roomId={room.id}
          readerId={join.reader_id}
          lang={lang === "ar" ? "ar" : lang}
          onSent={() => {
            setAskOpen(false);
            setToast(true);
          }}
        />
      </DragSheet>

      <DragSheet open={word !== null} onClose={() => setWord(null)} label={t.word.info}>
        {word !== null ? <WordSheet termId={word} /> : null}
      </DragSheet>

      <Toast open={toast}>{t.majlis.sent}</Toast>
    </SheetHost>
  );
}
