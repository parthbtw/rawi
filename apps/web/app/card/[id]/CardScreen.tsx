"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Backdrop,
  Banner,
  Button,
  CaptionLine,
  CardCarousel,
  DragSheet,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  type InfoRow,
  InfoRows,
  ListGroup,
  ListRow,
  Morph,
  RollingNumber,
  SectionHeader,
  SheetHost,
  Skeleton,
  Toast,
} from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { SCREENS } from "@/lib/app/screens";
import { formatTime } from "@/lib/clip/samples";
import { termById } from "@/lib/glossary/terms";
import { wordNote, wordTexts } from "@/lib/passport/arabic";
import { collect } from "@/lib/passport/store";
import { fill, formatDay, scriptLang } from "@/lib/voicecard/format";
import type { CardLookup } from "@/lib/voicecard/handlers";
import { deletePathFor, forgetOwnedCard } from "@/lib/voicecard/owned";
import { flatPattern, type WovenPattern } from "@/lib/voicecard/pattern";
import { cardRowIds } from "@/lib/voicecard/row";
import type { PublicCard } from "@/lib/voicecard/types";
import { useOwnedCards } from "@/lib/voicecard/useOwnedCards";
import {
  type CardTermView,
  type CardView,
  cardAddress,
  cardMorphName,
  cardPath,
  cardView,
  displayWhatsAppNumber,
  lineAt,
  linesEndedBetween,
} from "@/lib/voicecard/view";
import { CardFace } from "../_parts/CardFace";
import { cardTexts } from "../_parts/cardTexts";
import styles from "./CardScreen.module.css";

// The public card page: the tall card over the hard edge of the header,
// with this phone's other cards beside it when it was made here, the pager
// with a plus for a new card under them, the length of the recording as the
// big number, the card info rows, then the voice's lines in the visitor's
// language, the heritage words and a WhatsApp button when the speaker added
// a number. A stall card has the same page: its card says "Stall" and shows
// the business name with what it sells, and its info rows start with the
// business, what it sells and the place.

export function CardScreenLoading() {
  return (
    <main className={styles.screen} aria-busy="true">
      <div className={styles.header}>
        <Backdrop gradient="sheetHeader" grain="dark" />
      </div>
      <div className={styles.cardSlot}>
        <div className={styles.cardPlaceholder} />
      </div>
      <div className={styles.content}>
        <Skeleton height={18} width="80%" />
        <Skeleton height={14} width="60%" />
        <Skeleton height={18} width="70%" />
      </div>
    </main>
  );
}

export function CardScreen({ lookup, origin }: { lookup: CardLookup; origin: string }) {
  if (!lookup.found) return <CardProblem reason={lookup.reason} />;
  // A new address from a link starts afresh; dragging to another card of
  // this phone keeps the page and changes only the address.
  return <CardDetail key={lookup.card.id} first={lookup.card} origin={origin} />;
}

function CardProblem({ reason }: { reason: "not_found" | "unavailable" | "failed" }) {
  const { t } = useLanguage();
  return (
    <main className={styles.screen}>
      <h1 className="sr-only">{t.home.voiceCard}</h1>
      <div className={[styles.header, styles.shortHeader].join(" ")}>
        <Backdrop gradient="sheetHeader" grain="dark" />
      </div>
      <div className={styles.topBar}>
        <IconButton name="home" label={t.nav.home} href={SCREENS.home.href} tone="onDark" />
      </div>
      <div className={styles.problem}>
        {reason === "failed" ? (
          <ErrorState
            title={t.common.error}
            action={{ label: t.common.tryAgain, onClick: () => window.location.reload() }}
          />
        ) : (
          <EmptyState
            title={reason === "unavailable" ? t.voiceCard.errors.unavailable : t.voiceCard.notFound}
            action={{ label: t.nav.home, href: SCREENS.home.href }}
          />
        )}
      </div>
    </main>
  );
}

const TOAST_MS = 2600;

type Strings = ReturnType<typeof useLanguage>["t"];

type Face = {
  name: string;
  place: string | null;
  // What a stall sells; null on a card about a person.
  offer: string | null;
  pattern: WovenPattern;
  example: boolean;
};

function CardDetail({ first, origin }: { first: PublicCard; origin: string }) {
  const { t, lang } = useLanguage();
  const router = useRouter();
  const owned = useOwnedCards();

  // The open card, and the cards read so far while dragging along the row.
  const [openId, setOpenId] = useState(first.id);
  const [cards, setCards] = useState<Record<string, PublicCard>>(() => ({ [first.id]: first }));
  const [failed, setFailed] = useState<string | null>(null);
  const row = cardRowIds(openId, owned);
  const index = Math.max(0, row.indexOf(openId));
  const card = cards[openId] ?? null;
  const ownerToken = owned.find((entry) => entry.id === openId)?.ownerToken ?? null;

  const faceOf = (id: string): Face => {
    const read = cards[id];
    if (read) return { ...cardTexts(read, t), pattern: read.pattern, example: read.example };
    const entry = owned.find((ownedCard) => ownedCard.id === id);
    return {
      name: entry?.speakerName ?? "",
      place: entry?.place ?? null,
      offer: entry?.offer ?? null,
      pattern: entry?.pattern ?? flatPattern(),
      example: false,
    };
  };

  const view = useMemo(
    () =>
      card === null
        ? null
        : cardView(card, {
            language: lang,
            origin,
            whatsappMessage: (url) =>
              fill(card.kind === "stall" ? t.voiceCard.stallWhatsappMessage : t.voiceCard.whatsappMessage, {
                name: card.speaker_name,
                url,
              }),
          }),
    [card, lang, origin, t],
  );

  const audio = useRef<HTMLAudioElement>(null);
  const heardUpTo = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [audioFailed, setAudioFailed] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [openTerm, setOpenTerm] = useState<CardTermView | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);

  // A message shows for a moment; a newer one starts the moment again.
  const showToast = (text: string) => setToast((current) => ({ text, key: (current?.key ?? 0) + 1 }));
  useEffect(() => {
    if (toast === null) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Reads a card of this phone that the row reached. A card deleted
  // elsewhere is forgotten here, and the row moves on to its neighbour.
  const read = async (id: string, position: number, within: readonly string[]) => {
    setFailed(null);
    try {
      const response = await fetch(`/api/cards/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (response.status === 404) {
        forgetOwnedCard(window.localStorage, id);
        showToast(t.voiceCard.notFound);
        const rest = within.filter((other) => other !== id);
        const next = rest[Math.min(position, rest.length - 1)];
        if (next === undefined) return;
        setOpenId(next);
        window.history.replaceState(null, "", cardPath(next));
        if (!cards[next]) await read(next, rest.indexOf(next), rest);
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = (await response.json()) as PublicCard;
      if (body?.id !== id) throw new Error("Another card came back.");
      setCards((current) => ({ ...current, [id]: body }));
    } catch {
      setFailed(id);
    }
  };

  // Opens another card of the row in place: the address changes, the page
  // stays, and a card not read yet is read from the server.
  const show = (id: string | undefined) => {
    if (id === undefined || id === openId) return;
    audio.current?.pause();
    heardUpTo.current = 0;
    setTime(0);
    setPlaying(false);
    setAudioFailed(false);
    setFlipped(false);
    setOpenId(id);
    window.history.replaceState(null, "", cardPath(id));
    if (!cards[id]) void read(id, row.indexOf(id), row);
  };

  // Each heritage word goes to the visitor's Word passport once the
  // playback passes the end of its line.
  const collectHeard = (from: number, to: number) => {
    if (view === null) return;
    const added: string[] = [];
    for (const line of linesEndedBetween(view.lines, from, to)) {
      added.push(...collect(line.termIds, "card"));
    }
    const firstNew = added.length > 0 ? termById(added[0]) : undefined;
    if (firstNew) showToast(fill(t.player.newWord, { word: firstNew.term }));
  };

  const onTimeUpdate = () => {
    const element = audio.current;
    if (!element) return;
    const now = element.currentTime;
    setTime(now);
    if (now > heardUpTo.current) collectHeard(heardUpTo.current, now);
    heardUpTo.current = now;
  };

  const onEnded = () => {
    collectHeard(heardUpTo.current, Number.POSITIVE_INFINITY);
    heardUpTo.current = 0;
    setTime(0);
    setPlaying(false);
  };

  const play = (from?: number) => {
    const element = audio.current;
    if (!element) return;
    if (from !== undefined) {
      element.currentTime = from;
      heardUpTo.current = from;
      setTime(from);
    }
    setAudioFailed(false);
    element.play().catch(() => setAudioFailed(true));
  };

  const toggle = () => {
    if (playing) audio.current?.pause();
    else play();
  };

  const share = async () => {
    if (card === null || view === null) return;
    const url = view.cardUrl;
    try {
      if (navigator.share) {
        await navigator.share({ title: cardTexts(card, t).name, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      showToast(t.common.copied);
    } catch (error) {
      if ((error as DOMException)?.name !== "AbortError") showToast(t.common.copyFailed);
    }
  };

  // The big number is the time left to hear: the whole length before
  // playing, counting down while the voice plays.
  const left = view === null ? 0 : Math.max(0, Math.floor(view.duration) - Math.floor(time));
  const current = view !== null && (playing || time > 0) ? lineAt(view.lines, time) : null;
  const showsEnglish = view !== null && view.lines.some((line) => line.translation !== null);
  const savedOn = view === null ? null : (view.captionsSavedOn ?? view.publishedAt);
  // The page's heading names the open card, as the page title does. The
  // card face shows the name, so the heading is for screen readers only.
  const openFace = faceOf(openId);
  const heading = openFace.name
    ? fill(openFace.offer !== null ? t.voiceCard.stallHeading : t.homeScreen.voiceCardLabel, { name: openFace.name })
    : t.home.voiceCard;

  return (
    <SheetHost>
      <main className={styles.screen}>
        <h1 className="sr-only">{heading}</h1>
        <div className={styles.header}>
          <Backdrop gradient="sheetHeader" grain="dark" />
        </div>
        <div className={styles.topBar}>
          <IconButton name="home" label={t.nav.home} href={SCREENS.home.href} tone="onDark" />
          <IconButton name="more" label={t.pill.more} onClick={() => setActionsOpen(true)} tone="onDark" />
        </div>
        <div className={styles.cardSlot}>
          <CardCarousel
            index={index}
            onIndexChange={(next) => show(row[next])}
            label={row.length > 1 ? t.home.voiceCards : t.home.voiceCard}
            pager={{ onAdd: () => router.push("/card/new"), addLabel: t.home.addVoiceCard }}
          >
            {row.map((id) => {
              const face = faceOf(id);
              const isOpen = id === openId;
              const cardFace = (
                <CardFace
                  key={id}
                  speakerName={face.name}
                  place={face.place}
                  offer={face.offer}
                  pattern={face.pattern}
                  example={face.example}
                  cardUrl={isOpen && view !== null ? view.cardUrl : null}
                  flipped={isOpen && flipped}
                  onFlip={() => setFlipped((value) => !value)}
                  drawQr={isOpen && flipped}
                />
              );
              // Only the open card carries the shared name, so the small
              // card tapped on Home grows into this one and no other.
              return isOpen ? (
                <Morph key={id} name={cardMorphName(id)}>
                  {cardFace}
                </Morph>
              ) : (
                cardFace
              );
            })}
          </CardCarousel>
        </div>

        <div className={styles.player}>
          <IconButton
            name={playing ? "pause" : "play"}
            label={playing ? t.voiceCard.pause : t.voiceCard.play}
            variant="filled"
            size={20}
            onClick={toggle}
            disabled={view === null}
          />
          <span className={`type-number-xl ${styles.time}`}>
            {view === null ? (
              <Skeleton height={34} width={96} />
            ) : (
              <RollingNumber
                key={openId}
                value={left}
                format="time"
                label={fill(t.player.elapsed, {
                  time: formatTime(time),
                  length: formatTime(view.duration),
                })}
              />
            )}
          </span>
          {/* Loaded only when the visitor presses play. */}
          <audio
            ref={audio}
            src={view?.audioUrl}
            preload="none"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={onEnded}
            onTimeUpdate={onTimeUpdate}
            onSeeking={() => {
              heardUpTo.current = audio.current?.currentTime ?? 0;
            }}
            onError={() => {
              if (view === null) return;
              setAudioFailed(true);
              setPlaying(false);
            }}
          />
        </div>
        {audioFailed ? <p className={styles.notice}>{t.player.audioFailed}</p> : null}

        <div className={styles.content}>
          {failed === openId ? (
            <ErrorState
              title={t.common.error}
              action={{ label: t.common.tryAgain, onClick: () => void read(openId, index, row) }}
            />
          ) : (
            <>
              {/* The example stall card is a made up stall, and says so first. */}
              {card?.example && card.kind === "stall" ? <Banner>{t.voiceCard.exampleStallNotice}</Banner> : null}
              <div className={styles.section}>
                <InfoRows title={t.voiceCard.cardInfo} rows={infoRows(card, view, t, lang)} />
              </div>

              <section className={styles.section} aria-labelledby="card-lines">
                <SectionHeader title={t.player.captions} id="card-lines" />
                <div className={styles.inset}>
                  {view === null ? (
                    <div className={styles.loadingLines}>
                      <Skeleton height={18} width="80%" />
                      <Skeleton height={18} width="65%" />
                    </div>
                  ) : (
                    <ol className={styles.lines} aria-labelledby="card-lines">
                      {view.lines.map((line) => {
                        const isCurrent = current?.id === line.id;
                        return (
                          <li
                            key={line.id}
                            className={[styles.line, current && !isCurrent ? styles.dim : ""].join(" ")}
                            aria-current={isCurrent || undefined}
                          >
                            <button
                              type="button"
                              className={styles.from}
                              onClick={() => play(line.start)}
                              aria-label={fill(t.player.playFrom, { time: line.time })}
                            >
                              <Icon name="play" size={10} />
                              <span dir="ltr">{line.time}</span>
                            </button>
                            <CaptionLine
                              text={line.text}
                              final
                              animate={false}
                              translation={line.translation ?? undefined}
                              translationLang="en"
                              marks={line.marks}
                              onMarkClick={(id) => setOpenTerm(view.terms.find((term) => term.id === id) ?? null)}
                            />
                            {line.edited ? <p className={styles.edited}>{t.voiceCard.edited}</p> : null}
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  {/* A script example's English was written by hand, as its footer says. */}
                  {showsEnglish && !view?.captionsFromScript ? (
                    <p className={styles.note}>{t.voiceCard.machineTranslation}</p>
                  ) : null}
                </div>
              </section>

              {view?.whatsappUrl ? (
                <Button
                  href={view.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  variant="dark"
                  icon="message"
                  block
                >
                  {t.voiceCard.messageOnWhatsapp}
                </Button>
              ) : null}

              {view !== null && view.terms.length > 0 ? (
                <section className={styles.section} aria-labelledby="card-words">
                  <SectionHeader title={t.voiceCard.heritageWords} id="card-words" />
                  <ListGroup>
                    {view.terms.map((term) => (
                      <ListRow
                        key={term.id}
                        icon="word"
                        title={term.term}
                        titleLang="ar"
                        subtitle={term.transliteration}
                        onClick={() => setOpenTerm(term)}
                      />
                    ))}
                  </ListGroup>
                </section>
              ) : null}

              {view !== null ? (
                <footer className={styles.footer}>
                  <p className={styles.note}>
                    {view.captionsFromScript
                      ? t.voiceCard.exampleStallCaptions
                      : fill(t.voiceCard.captionsBy, {
                          model: view.modelId,
                          date: savedOn ? formatDay(savedOn, lang) : "",
                        })}
                  </p>
                  <p className={styles.note}>{t.voiceCard.patternNote}</p>
                </footer>
              ) : null}
            </>
          )}
        </div>

        <Toast open={toast !== null}>{toast?.text}</Toast>
      </main>
      <DragSheet open={actionsOpen} onClose={() => setActionsOpen(false)} label={t.pill.more}>
        <ListGroup>
          <ListRow
            icon="share"
            title={t.common.share}
            disabled={view === null}
            onClick={() => {
              setActionsOpen(false);
              void share();
            }}
          />
          {/* The owner prints their card. Anyone may print the example
              stall card's poster, to see what a stall would put up. */}
          {ownerToken || (card?.example && card.kind === "stall") ? (
            <ListRow
              icon="download"
              title={openFace.offer !== null ? t.voiceCard.printPoster : t.voiceCard.printCards}
              href={`/cards/print?ids=${encodeURIComponent(openId)}`}
            />
          ) : null}
          {ownerToken ? (
            <ListRow icon="trash" title={t.voiceCard.deleteButton} href={deletePathFor(openId, ownerToken)} />
          ) : null}
        </ListGroup>
      </DragSheet>
      <DragSheet open={openTerm !== null} onClose={() => setOpenTerm(null)} label={t.word.info}>
        {openTerm ? <CardWord word={openTerm} /> : null}
      </DragSheet>
    </SheetHost>
  );
}

// A heritage word from the card's lines: how to say it and what it means. In
// Arabic the meaning is the glossary's machine translated Arabic, with a note
// that says so.
function CardWord({ word }: { word: CardTermView }) {
  const { t, lang } = useLanguage();
  const term = termById(word.id) ?? { id: word.id, explanation_en: word.explanation, al_dhafra_connection: "" };
  const texts = wordTexts(term, lang);
  const note = wordNote(texts.note, t);
  return (
    <div className={styles.word}>
      <p className={styles.term} lang="ar" dir="rtl">
        {word.term}
      </p>
      <InfoRows
        rows={[
          { label: t.word.howToSay, value: word.transliteration, valueLang: "en" },
          { label: t.word.meaning, value: texts.meaning, valueLang: texts.lang },
        ]}
      />
      {note ? <p className={styles.note}>{note}</p> : null}
    </div>
  );
}

// The card info rows: a card's details as label and value rows. A row
// without a value holds its place while the card is read.
function infoRows(card: PublicCard | null, view: CardView | null, t: Strings, lang: "ar" | "en"): InfoRow[] {
  if (card === null || view === null) {
    return [
      { label: t.voiceCard.infoName },
      { label: t.voiceCard.place },
      { label: t.voiceCard.infoPublished },
      { label: t.voiceCard.infoLink },
    ];
  }
  const link: InfoRow = {
    label: t.voiceCard.infoLink,
    value: cardAddress(view.cardUrl),
    valueLang: "en",
    copy: view.cardUrl,
    oneLine: true,
  };
  const texts = cardTexts(card, t);
  // A stall card starts with the business, what it sells and the place.
  const stallRows: InfoRow[] =
    texts.offer !== null
      ? [
          { label: t.voiceCard.infoBusiness, value: texts.name, valueLang: scriptLang(texts.name) },
          { label: t.voiceCard.infoOffer, value: texts.offer, valueLang: scriptLang(texts.offer) },
          ...(texts.place ? [{ label: t.voiceCard.place, value: texts.place, valueLang: scriptLang(texts.place) }] : []),
        ]
      : [];
  if (card.example) {
    const rows: InfoRow[] = [
      ...stallRows,
      { label: t.voiceCard.infoVoice, value: card.voice ?? "", valueLang: "en" },
    ];
    if (view.captionsSavedOn) {
      rows.push({ label: t.common.savedCaptions, value: formatDay(view.captionsSavedOn, lang) });
    }
    rows.push(link);
    return rows;
  }
  const rows: InfoRow[] =
    texts.offer !== null
      ? stallRows
      : [{ label: t.voiceCard.infoName, value: texts.name, valueLang: scriptLang(texts.name) }];
  if (texts.offer === null && texts.place) {
    rows.push({ label: t.voiceCard.place, value: texts.place, valueLang: scriptLang(texts.place) });
  }
  if (card.whatsapp) {
    rows.push({
      label: t.voiceCard.infoWhatsapp,
      value: displayWhatsAppNumber(card.whatsapp),
      valueLang: "en",
      copy: `+${card.whatsapp}`,
    });
  }
  if (card.published_at) {
    rows.push({ label: t.voiceCard.infoPublished, value: formatDay(card.published_at, lang) });
  }
  rows.push(link);
  return rows;
}
