"use client";

import { type ReactNode, useMemo, useSyncExternalStore } from "react";
import {
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  ListGroup,
  ListRow,
  QrCode,
  Skeleton,
} from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { SCREENS } from "@/lib/app/screens";
import { formatDay, scriptLang } from "@/lib/voicecard/format";
import { OWNED_CARDS_KEY, ownedCards } from "@/lib/voicecard/owned";
import { MAX_PRINT_CARDS, printSheets } from "@/lib/voicecard/print";
import { makeQrCode } from "@/lib/voicecard/qr";
import type { PublicCard } from "@/lib/voicecard/types";
import { cardUrl } from "@/lib/voicecard/view";
import { PatternArt } from "../../card/_parts/PatternArt";
import styles from "./PrintCards.module.css";
import { StallPoster } from "./StallPoster";

// Voice cards laid out on A4 for printing: each card with its woven
// pattern, the name and place, and the QR code that opens it. A stall card
// prints as a poster instead, one upright A4 sheet each. On screen the
// sheets are a preview that fits the phone; the print button prints only
// the sheets.

type PrintCardsProps = {
  cards: PublicCard[];
  // How many ids the address asked for. None lists this phone's cards.
  asked: number;
  // Some cards could not be read, rather than not found.
  unavailable: boolean;
  origin: string;
};

export function PrintCards({ cards, asked, unavailable, origin }: PrintCardsProps) {
  const { t } = useLanguage();
  if (asked === 0) return <MyCards />;
  if (cards.length === 0) {
    return (
      <Page>
        {unavailable ? (
          <ErrorState
            title={t.common.error}
            action={{ label: t.common.tryAgain, onClick: () => window.location.reload() }}
          />
        ) : (
          <EmptyState title={t.voiceCard.notFound} action={{ label: t.home.addVoiceCard, href: "/card/new" }} />
        )}
      </Page>
    );
  }
  const people = cards.filter((card) => card.kind !== "stall");
  const stalls = cards.filter((card) => card.kind === "stall");
  const sheets = printSheets(people);
  // Only stall cards: the page is about their posters.
  const posters = people.length === 0;
  return (
    <Page>
      <header className={styles.intro}>
        <h1 className="type-title-1">{posters ? t.voiceCard.posterTitle : t.voiceCard.printTitle}</h1>
        <p className={styles.soft}>{posters ? t.voiceCard.posterHint : t.voiceCard.printHint}</p>
        <Button variant="dark" icon="download" onClick={() => window.print()}>
          {posters ? t.voiceCard.printPoster : t.voiceCard.printCards}
        </Button>
      </header>
      <div className={styles.sheets}>
        {sheets.map((sheet, index) => (
          <section key={index} className={styles.sheet}>
            {sheet.map((card, slot) => (
              <PrintCard key={slot} card={card} origin={origin} />
            ))}
          </section>
        ))}
        {stalls.map((card) => (
          <StallPoster key={card.id} card={card} origin={origin} />
        ))}
      </div>
    </Page>
  );
}

function Page({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        <IconButton name="home" label={t.nav.home} href={SCREENS.home.href} tone="onLight" />
      </div>
      <main className={styles.main}>{children}</main>
    </div>
  );
}

function PrintCard({ card, origin }: { card: PublicCard; origin: string }) {
  const { t } = useLanguage();
  const sampleTitles: Record<string, string> = t.sampleTitles;
  const name = card.example
    ? (sampleTitles[card.id.replace(/^example-/, "")] ?? t.common.example)
    : card.speaker_name;
  const code = useMemo(() => makeQrCode(cardUrl(origin, card.id)), [origin, card.id]);
  return (
    <article className={styles.card}>
      <p className={styles.eyebrow}>{t.home.voiceCard}</p>
      <div className={styles.pattern}>
        <PatternArt pattern={card.pattern} />
      </div>
      <div className={styles.who}>
        <p className={styles.name} dir="auto">
          {name}
        </p>
        {card.place ? (
          <p className={styles.place} dir="auto">
            {card.place}
          </p>
        ) : null}
        {card.example ? <p className={styles.badge}>{t.common.exampleComputerVoice}</p> : null}
      </div>
      <div className={styles.qr}>
        <QrCode code={code} label={t.voiceCard.scanToListen} width={160} quiet={2} />
      </div>
      <p className={styles.scan}>{t.voiceCard.scanToListen}</p>
    </article>
  );
}

function readOwned(): string | null {
  try {
    return window.localStorage.getItem(OWNED_CARDS_KEY);
  } catch {
    return null;
  }
}

// Without ids: the cards made on this phone, to choose from.
function MyCards() {
  const { t, lang } = useLanguage();
  const raw = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("storage", onChange);
      return () => window.removeEventListener("storage", onChange);
    },
    readOwned,
    () => undefined,
  );
  const cards = useMemo(
    () => (raw === undefined ? null : ownedCards({ getItem: () => raw, setItem: () => {} })),
    [raw],
  );
  if (cards === null) return <PrintLoading />;
  if (cards.length === 0) {
    return (
      <Page>
        <EmptyState title={t.common.empty} action={{ label: t.home.addVoiceCard, href: "/card/new" }} />
      </Page>
    );
  }
  const all = cards.slice(0, MAX_PRINT_CARDS).map((card) => card.id);
  return (
    <Page>
      <header className={styles.intro}>
        <h1 className="type-title-1">{t.voiceCard.printTitle}</h1>
        <p className={styles.soft}>{t.voiceCard.printHint}</p>
        {all.length > 1 ? (
          <Button variant="dark" icon="download" href={`/cards/print?ids=${all.join(",")}`}>
            {t.voiceCard.printCards}
          </Button>
        ) : null}
      </header>
      <ListGroup>
        {cards.map((card) => (
          <ListRow
            key={card.id}
            icon="voiceCard"
            title={card.speakerName}
            titleLang={scriptLang(card.speakerName)}
            subtitle={formatDay(card.createdAt, lang)}
            href={`/cards/print?ids=${card.id}`}
          />
        ))}
      </ListGroup>
    </Page>
  );
}

export function PrintLoading() {
  return (
    <div className={styles.page}>
      <main className={styles.main} aria-busy="true">
        <div className={styles.intro}>
          <Skeleton width="60%" height={28} />
          <Skeleton width="85%" />
        </div>
        <div className={styles.sheetPlaceholder} />
      </main>
    </div>
  );
}
