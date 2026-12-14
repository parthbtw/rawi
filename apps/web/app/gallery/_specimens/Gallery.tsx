"use client";

import { useSyncExternalStore } from "react";
import { ICON_NAMES, Mark, Segmented, SheetHost, TapRing } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "./Gallery.module.css";
import { CaptionSection, CardSection, InfoSection, ListSection, NumberSection, QrSection, StampSection } from "./gallery/Content";
import { ButtonSection, ChoiceSection, IconSection, KeypadSection, SearchTabsSection } from "./gallery/Controls";
import { ColourSection, GroundSection, MarkSection, TypeSection } from "./gallery/Foundations";
import { PillSection, ScreenSection, SheetSection, StageSection, StatusSection } from "./gallery/Surfaces";

const CONTENTS = [
  ["mark", "Mark"],
  ["colours", "Colours"],
  ["type", "Type"],
  ["grounds", "Grounds"],
  ["buttons", "Buttons"],
  ["icons", "Icons"],
  ["choices", "Choices"],
  ["search-tabs", "Search and tabs"],
  ["keypad", "Keypad"],
  ["lists", "Lists"],
  ["cards", "Cards"],
  ["numbers", "Numbers"],
  ["info", "Info rows"],
  ["captions", "Captions"],
  ["qr", "QR code"],
  ["stamps", "Passport stamps"],
  ["status", "Status"],
  ["sheets", "Sheets"],
  ["pills", "Pills"],
  ["stage", "Stage"],
  ["screens", "Screens"],
] as const;

function subscribeMotion(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * Every shared component in every state, in English or Arabic. The page is
 * not linked from the app; it is where the design is checked and shown.
 */
export function GallerySpecimen() {
  const { lang, setLang } = useLanguage();
  const reduced = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
  return (
    <SheetHost>
      <TapRing />
      <div className={styles.page}>
        <header className={styles.header}>
          <div className={styles.brand}>
            <Mark width={64} decorative />
            <h1 className={styles.title} lang="en" dir="ltr">
              Rawi design system
            </h1>
          </div>
          <Segmented
            label="Language of the components"
            options={[
              { value: "en", label: "English", lang: "en" },
              { value: "ar", label: "العربية", lang: "ar" },
            ]}
            value={lang}
            onChange={(value) => setLang(value === "ar" ? "ar" : "en")}
          />
          <p className={styles.motion} lang="en" dir="ltr">
            {reduced
              ? "Reduced motion is on: the content stays, the travel goes."
              : "Motion is on. Turn on reduced motion in the system settings to see the calm version."}
          </p>
          <nav aria-label="Sections" className={styles.contents} lang="en" dir="ltr">
            {CONTENTS.map(([id, label]) => (
              <a key={id} href={`#${id}`}>
                {label}
              </a>
            ))}
          </nav>
        </header>
        <main className={styles.main}>
          <MarkSection />
          <ColourSection />
          <TypeSection />
          <GroundSection />
          <ButtonSection />
          <IconSection names={ICON_NAMES} />
          <ChoiceSection />
          <SearchTabsSection />
          <KeypadSection />
          <ListSection />
          <CardSection />
          <NumberSection />
          <InfoSection />
          <CaptionSection />
          <QrSection />
          <StampSection />
          <StatusSection />
          <SheetSection />
          <PillSection />
          <StageSection />
          <ScreenSection />
        </main>
      </div>
    </SheetHost>
  );
}
