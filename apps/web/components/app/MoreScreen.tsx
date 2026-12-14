"use client";

import {
  Band,
  CaptionLine,
  ChoiceGroup,
  FloatingPill,
  IconButton,
  ListGroup,
  ListRow,
  Segmented,
  swapInPlace,
} from "@/components/ui";
import { findTermSpans } from "@/lib/glossary/match";
import { firstReady, hrefOf } from "@/lib/app/screens";
import { type ReadingLang, storeReadingLang, type TextSize, useReadingLang, useTextSize } from "@/lib/app/settings";
import { useBack } from "@/lib/app/navigation";
import { STORIES } from "@/lib/stories";
import { type Lang, useLanguage } from "@/i18n/LanguageProvider";
import styles from "./MoreScreen.module.css";

// The preview line is the first line of the first saved story.
const PREVIEW = STORIES[0]?.segments[0];

/** More: the app language, the reading language and the caption size. */
export function MoreScreen() {
  const { t, lang, setLang } = useLanguage();
  const [readingLang, setReadingLang] = useReadingLang();
  const [textSize, setTextSize] = useTextSize();
  const back = useBack("/home");
  const clip = hrefOf("clip");
  const searchHref = hrefOf("search");
  const passport = hrefOf("passport");
  const results = hrefOf("results");

  return (
    <main className={styles.screen}>
      <header className={styles.bar}>
        <IconButton name="back" label={t.common.back} tone="onLight" onClick={back} />
        <h1 className={styles.title}>{t.more.title}</h1>
        <span className={styles.barEnd} aria-hidden="true" />
      </header>

      <section className={styles.section} aria-labelledby="more-app-language">
        <h2 id="more-app-language" className={styles.heading}>
          {t.language.appLanguage}
        </h2>
        <p className={styles.hint}>{t.more.appLanguageHint}</p>
        <Segmented
          label={t.language.appLanguage}
          options={[
            { value: "en", label: "English", lang: "en" },
            { value: "ar", label: "العربية", lang: "ar" },
          ]}
          value={lang}
          onChange={(value) => setLang(value as Lang)}
        />
      </section>

      <section className={styles.section} aria-labelledby="more-reading">
        <h2 id="more-reading" className={styles.heading}>
          {t.language.readingLanguage}
        </h2>
        <p className={styles.hint}>{t.more.readingHint}</p>
        <Segmented
          label={t.language.readingLanguage}
          options={[
            { value: "en", label: "English", lang: "en" },
            { value: "hi", label: "हिन्दी", lang: "hi" },
            { value: "ur", label: "اردو", lang: "ur" },
            { value: "ar", label: t.more.arabicOnly },
          ]}
          value={readingLang}
          onChange={(value) => {
            const next = value as ReadingLang;
            // Kept at once, then the preview's line under the caption
            // crossfades in place.
            storeReadingLang(next);
            swapInPlace(() => setReadingLang(next));
          }}
        />
        <p className={styles.note}>{t.more.readingNote}</p>
      </section>

      <section className={styles.section} aria-labelledby="more-size">
        <h2 id="more-size" className={styles.heading}>
          {t.language.textSize}
        </h2>
        <p className={styles.hint}>{t.more.textSizeHint}</p>
        <ChoiceGroup
          label={t.language.textSize}
          options={[
            { value: "normal", label: t.more.sizeNormal },
            { value: "large", label: t.more.sizeLarge },
            { value: "larger", label: t.more.sizeLarger },
          ]}
          value={textSize}
          onChange={(value) => setTextSize(value as TextSize)}
        />
      </section>

      {PREVIEW ? (
        <Band>
          <div className={styles.preview} aria-label={t.more.preview} role="group">
            <p className={styles.previewLabel}>{t.more.preview}</p>
            <div className={styles.previewCard}>
              <CaptionLine
                text={PREVIEW.text}
                final
                animate={false}
                marks={findTermSpans(PREVIEW.text).map((span) => ({ start: span.start, end: span.end, id: span.termId }))}
                translation={PREVIEW.en ?? undefined}
                translationState={readingLang === "ar" ? "none" : PREVIEW.en ? "ready" : "failed"}
              />
            </div>
          </div>
        </Band>
      ) : null}

      <section className={styles.section} aria-labelledby="more-screens">
        <h2 id="more-screens" className={styles.heading}>
          {t.more.otherScreens}
        </h2>
        <div className={styles.bleed}>
          <ListGroup>
          {clip ? <ListRow icon="upload" title={t.nav.clip} href={clip} /> : null}
          {searchHref ? <ListRow icon="search" title={t.nav.search} href={searchHref} /> : null}
          {passport ? <ListRow icon="passport" title={t.nav.passport} href={passport} /> : null}
          {results ? <ListRow icon="story" title={t.nav.results} href={results} /> : null}
          <ListRow icon="home" title={t.nav.home} href="/home" />
          </ListGroup>
        </div>
      </section>
      <div className={styles.pillSpace} />
      <FloatingPill
        label={t.pill.navigation}
        homeLabel={t.pill.home}
        recordLabel={t.pill.record}
        moreLabel={t.pill.more}
        homeHref="/home"
        recordHref={firstReady("listen", "clip")}
        moreHref="/more"
        current="more"
      />
    </main>
  );
}
