"use client";

import {
  Backdrop,
  IconButton,
  ListGroup,
  ListRow,
  MiniCard,
  MiniCardRow,
  Morph,
  Sheet,
  TallCard,
} from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./Motion.module.css";

// The names both ends of a shared element carry. A screen uses the card or
// story id in the name, such as `card-${id}` or `story-${id}`.
const CARD = "gallery-card";
const STORY = "gallery-story";

/**
 * Shared elements between two screens, at phone size: the small card grows
 * into the tall card, and a story row opens into its player. Each end is a
 * real route, so the morph runs on a real navigation, as it will in the app.
 */
export function MotionSpecimen() {
  const { t } = useLanguage();
  return (
    <main className={styles.screen}>
      <div className={styles.top}>
        <Backdrop gradient="homeTop" grain="dark" />
        <div className={styles.topContent}>
          <h1 className={styles.heading} lang="en" dir="ltr">
            Shared elements
          </h1>
          <p className={styles.note} lang="en" dir="ltr">
            Tap the first small card or the story row. Use the back button on the next screen to see the way back.
          </p>
          <div className={styles.cards}>
            <MiniCardRow label={t.home.voiceCards}>
              <Morph name={CARD}>
                <MiniCard label={`${t.home.voiceCard}: ${t.common.example}`} href="/gallery/motion/card" />
              </Morph>
              <MiniCard label={`${t.common.example} 2`} />
            </MiniCardRow>
          </div>
        </div>
      </div>
      <Sheet className={styles.sheet}>
        <ListGroup label={t.common.exampleComputerVoice}>
          <Morph name={STORY}>
            <ListRow
              icon="story"
              title={t.common.example}
              subtitle={t.common.savedCaptions}
              meta="0:10"
              href="/gallery/motion/story"
            />
          </Morph>
        </ListGroup>
      </Sheet>
    </main>
  );
}

/** The far end of the small card: the tall card on its own screen. */
export function MotionCardSpecimen() {
  const { t } = useLanguage();
  return (
    <main className={styles.cardScreen}>
      <div className={styles.cardHeader}>
        <Backdrop gradient="sheetHeader" grain="dark" />
      </div>
      <div className={styles.bar}>
        <IconButton name="back" label={t.common.back} href="/gallery/motion" tone="onDark" />
      </div>
      <div className={styles.cardBox}>
        <Morph name={CARD}>
          <TallCard
            eyebrow={t.home.voiceCard.toUpperCase()}
            title={t.common.example}
            subtitle={t.home.region}
            badge={t.common.exampleComputerVoice}
          />
        </Morph>
      </div>
    </main>
  );
}

/** The far end of the story row: the top of its player. */
export function MotionStorySpecimen() {
  const { t } = useLanguage();
  return (
    <main className={styles.storyScreen}>
      <Morph name={STORY}>
        <header className={styles.player}>
          <Backdrop gradient="homeTop" grain="dark" className={styles.playerGround} />
          <div className={styles.playerContent}>
            <IconButton name="back" label={t.common.back} href="/gallery/motion" tone="onDark" />
            <p className={styles.playerTitle}>{t.common.example}</p>
            <p className={styles.playerNote}>{t.common.savedCaptions}</p>
          </div>
        </header>
      </Morph>
    </main>
  );
}
