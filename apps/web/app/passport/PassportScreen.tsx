"use client";

import { Suspense, use, useEffect, useMemo, useState } from "react";
import { browser } from "react-dom";
import {
  Backdrop,
  Banner,
  EmptyState,
  FloatingPill,
  IconButton,
  ListGroup,
  ListRow,
  ListRowSkeleton,
  RollingNumber,
  SectionHeader,
  Sheet,
  SheetHost,
} from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { useBack } from "@/lib/app/navigation";
import { firstReady, hrefOf } from "@/lib/app/screens";
import { GLOSSARY_TERMS } from "@/lib/glossary/terms";
import {
  type PassportGroup,
  type PassportWord,
  newStamps,
  passportGroups,
  shortTransliteration,
} from "@/lib/passport/groups";
import { canKeepWords, getSeenIds, markSeen } from "@/lib/passport/store";
import { usePassport } from "@/lib/passport/usePassport";
import { formatMonths } from "@/lib/passport/visit";
import { ClearPassport } from "./ClearPassport";
import { NewStamps } from "./NewStamps";
import styles from "./Passport.module.css";
import { SharePassport } from "./SharePassport";
import { WordSheet } from "./WordSheet";

const TOTAL = GLOSSARY_TERMS.length;

// The words live in this browser's localStorage, so the parts that show
// them render only in the browser. The server sends the frame and quiet
// placeholders in their place.
const BROWSER_ONLY = "The Word passport is kept in this browser's localStorage.";

/** The Word passport: every heritage word heard on this phone, by category. */
export function PassportScreen() {
  const { t } = useLanguage();
  const back = useBack("/home");
  return (
    <SheetHost>
      <div className={styles.screen}>
        <header className={`${styles.top} on-dark`}>
          <Backdrop gradient="homeTop" grain="dark" />
          <div className={styles.topContent}>
            <div className={styles.bar}>
              <IconButton name="back" label={t.common.back} tone="onDark" onClick={back} />
              <h1 className={styles.title}>{t.passport.title}</h1>
            </div>
            <Suspense fallback={<CountPlaceholder />}>
              <PassportCount />
            </Suspense>
          </div>
        </header>
        <Sheet as="main" className={styles.sheet} labelledBy="passport-words-title">
          <SectionHeader id="passport-words-title" title={t.home.words} />
          <p className={styles.intro}>{t.passport.intro}</p>
          <Suspense fallback={<WordsPlaceholder label={t.passport.loading} />}>
            <PassportWords />
          </Suspense>
          <div className={styles.pillSpace} />
        </Sheet>
        <FloatingPill
          label={t.pill.navigation}
          homeLabel={t.pill.home}
          recordLabel={t.pill.record}
          moreLabel={t.pill.more}
          homeHref="/home"
          recordHref={firstReady("listen", "clip")}
          moreHref={hrefOf("more") ?? undefined}
          current={null}
        />
      </div>
    </SheetHost>
  );
}

function PassportCount() {
  use(browser(BROWSER_ONLY));
  const { t, number } = useLanguage();
  const { words } = usePassport();
  const ofTotal = t.passport.ofTotal.replace("{total}", number(TOTAL));
  return (
    <div className={styles.count}>
      <p className={`type-number-xl ${styles.big}`}>
        <RollingNumber value={words.length} label={`${number(words.length)} ${ofTotal}`} />
      </p>
      <p className={styles.ofTotal} aria-hidden="true">
        {ofTotal}
      </p>
    </div>
  );
}

function CountPlaceholder() {
  return (
    <div className={styles.countPlaceholder} aria-hidden="true">
      <span className={styles.countBar} />
    </div>
  );
}

function WordsPlaceholder({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label}>
      <ListGroup>
        <ListRowSkeleton />
        <ListRowSkeleton />
        <ListRowSkeleton />
        <ListRowSkeleton />
      </ListGroup>
    </div>
  );
}

function PassportWords() {
  use(browser(BROWSER_ONLY));
  const { t, number } = useLanguage();
  const passport = usePassport();
  const [kept] = useState(canKeepWords);
  const [openId, setOpenId] = useState<string | null>(null);
  // The words seen before this visit, read once: a word heard after that,
  // even while the passport is open, presses in as a new stamp.
  const [seenBefore] = useState(getSeenIds);
  // Kept while the passport is the same, so the share picture is made once.
  const groups = useMemo(() => passportGroups(passport), [passport]);
  const heard = useMemo(() => groups.filter((group) => group.words.length > 0), [groups]);
  const stamps = useMemo(() => newStamps(heard, seenBefore), [heard, seenBefore]);

  useEffect(() => {
    markSeen(passport.words.map((word) => word.id));
  }, [passport]);
  const toFind = groups.filter((group) => group.words.length === 0);
  const open = openId === null ? undefined : findWord(heard, openId);
  const count = passport.words.length;
  const progress = (group: PassportGroup) =>
    t.passport.categoryProgress
      .replace("{n}", number(group.words.length))
      .replace("{total}", number(group.total));
  const categoryName = (category: string) =>
    (t.categories as Record<string, string>)[category] ?? category;

  return (
    <>
      {kept ? null : (
        <div className={styles.banner}>
          <Banner tone="info">{t.passport.notSaved}</Banner>
        </div>
      )}
      <NewStamps stamps={stamps} onOpen={setOpenId} />
      {count === 0 ? (
        <EmptyState
          title={t.passport.empty.title}
          text={t.passport.empty.body}
          action={{ label: t.passport.empty.action, href: firstReady("clip") }}
        />
      ) : null}
      {/* The rows arrive in turn on their own (ListRow). */}
      {heard.map((group) => (
        <ListGroup key={group.category} label={`${categoryName(group.category)} · ${progress(group)}`}>
          {group.words.map((word) => (
            <WordRow key={word.id} word={word} onOpen={() => setOpenId(word.id)} />
          ))}
        </ListGroup>
      ))}
      {toFind.length > 0 ? (
        <ListGroup label={t.passport.stillToFind}>
          {toFind.map((group) => (
            <ListRow key={group.category} icon="word" title={categoryName(group.category)} meta={progress(group)} />
          ))}
        </ListGroup>
      ) : null}
      <div className={styles.actions}>
        {count > 0 ? <SharePassport groups={heard} count={count} /> : null}
        <ClearPassport show={count > 0} />
      </div>
      <p className={styles.privacy}>{t.passport.privacy}</p>
      <WordSheet word={open} onClose={() => setOpenId(null)} />
    </>
  );
}

function findWord(groups: PassportGroup[], id: string): PassportWord | undefined {
  for (const group of groups) {
    const word = group.words.find((candidate) => candidate.id === id);
    if (word) return word;
  }
  return undefined;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function WordRow({ word, onOpen }: { word: PassportWord; onOpen: () => void }) {
  const { lang } = useLanguage();
  const place = word.visit.place;
  const event = word.visit.events[0];
  const where = place ? (lang === "ar" ? place.nameAr : place.name) : undefined;
  const when = event ? formatMonths(event.months, lang === "ar" ? "ar-AE" : "en") : undefined;
  const subtitle = [where, when].filter(Boolean).join(" · ") || undefined;
  if (lang === "ar") {
    return (
      <ListRow
        icon="word"
        title={word.term}
        subtitle={subtitle}
        meta={shortTransliteration(word.transliteration)}
        metaLang="en"
        onClick={onOpen}
      />
    );
  }
  return (
    <ListRow
      icon="word"
      title={capitalise(shortTransliteration(word.transliteration))}
      subtitle={subtitle}
      meta={word.term}
      metaLang="ar"
      onClick={onOpen}
    />
  );
}
