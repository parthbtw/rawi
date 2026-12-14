"use client";

import { useState } from "react";
import {
  Band,
  Button,
  ChoiceGroup,
  CodeField,
  type CodeState,
  Icon,
  IconButton,
  Keypad,
  SearchField,
  SearchRow,
  Segmented,
  SwapText,
  type TabItem,
  Tabs,
} from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import styles from "../Gallery.module.css";
import { Section, Specimen } from "./frame";

export function ButtonSection() {
  const { t } = useLanguage();
  return (
    <Section id="buttons" title="Buttons" note="Pressed: press and hold any button. Loading shows the folding mark and blocks presses.">
      <Specimen label="light: default, with icon, disabled, loading" ground="dark" wide>
        <div className={styles.column}>
          <Button variant="light" block>
            {t.welcome.start}
          </Button>
          <Button variant="light" icon="majlis" block>
            {t.welcome.join}
          </Button>
          <Button variant="light" disabled block>
            {t.welcome.join}
          </Button>
          <Button variant="light" loading block>
            {t.welcome.join}
          </Button>
        </div>
      </Specimen>
      <Specimen label="dark: default, with icon, disabled, loading" wide>
        <div className={styles.column}>
          <Button variant="dark" block>
            {t.voiceCard.publish}
          </Button>
          <Button variant="dark" icon="share" block>
            {t.common.share}
          </Button>
          <Button variant="dark" disabled block>
            {t.voiceCard.publish}
          </Button>
          <Button variant="dark" loading block>
            {t.voiceCard.publish}
          </Button>
        </div>
      </Specimen>
      <Specimen label="textLight: default and disabled" ground="dark">
        <div className={styles.column}>
          <Button variant="textLight">{t.home.viewAll}</Button>
          <Button variant="textLight" disabled>
            {t.home.viewAll}
          </Button>
        </div>
      </Specimen>
      <Specimen label="textDark: default and disabled">
        <div className={styles.column}>
          <Button variant="textDark">{t.home.viewAll}</Button>
          <Button variant="textDark" disabled>
            {t.home.viewAll}
          </Button>
        </div>
      </Specimen>
      <Specimen label="IconButton plain and filled on dark, then disabled" ground="dark">
        <div className={styles.row}>
          <IconButton name="majlis" label={t.home.joinMajlis} tone="onDark" />
          <IconButton name="passport" label={t.home.passport} tone="onDark" variant="filled" />
          <IconButton name="share" label={t.common.share} tone="onDark" disabled />
        </div>
      </Specimen>
      <Specimen label="IconButton plain and filled on light, then disabled">
        <div className={styles.row}>
          <IconButton name="close" label={t.common.close} tone="onLight" />
          <IconButton name="more" label={t.common.more} tone="onLight" variant="filled" />
          <IconButton name="copy" label={t.common.copy} tone="onLight" disabled />
        </div>
      </Specimen>
    </Section>
  );
}

export function IconSection({ names }: { names: readonly string[] }) {
  return (
    <Section id="icons" title="Icons" note="One stroke weight on a 24 grid, square ends. Arrows turn round in Arabic.">
      <Specimen label="Every icon at 24 px" wide>
        <div className={styles.iconGrid}>
          {names.map((name) => (
            <span key={name} className={styles.iconCell}>
              <Icon name={name as Parameters<typeof Icon>[0]["name"]} size={24} />
              <span lang="en" dir="ltr">
                {name}
              </span>
            </span>
          ))}
        </div>
      </Specimen>
    </Section>
  );
}

const READING = ["en", "hi", "ur", "none"] as const;
const LENGTHS = ["15", "30", "60"] as const;

export function ChoiceSection() {
  const { t, lang, setLang, plural } = useLanguage();
  const [reading, setReading] = useState<string>("en");
  const [length, setLength] = useState<string>("30");
  const [size, setSize] = useState<string>("normal");
  const [swapped, setSwapped] = useState(false);
  const readingLabels: Record<(typeof READING)[number], { label: string; lang?: string }> = {
    en: { label: "English", lang: "en" },
    hi: { label: "हिन्दी", lang: "hi" },
    ur: { label: "اردو", lang: "ur" },
    none: { label: t.more.arabicOnly },
  };
  return (
    <Section id="choices" title="Choices and the language switch" note="Arrow keys move the choice; in Arabic they follow the mirrored order.">
      <Specimen label="Segmented: the app language" wide>
        <Segmented
          label={t.language.appLanguage}
          options={[
            { value: "en", label: "English", lang: "en" },
            { value: "ar", label: "العربية", lang: "ar" },
          ]}
          value={lang}
          onChange={(value) => setLang(value === "ar" ? "ar" : "en")}
        />
      </Specimen>
      <Specimen label="Segmented with short labels: 44 point touch areas" wide>
        <Segmented
          label={t.language.readingLanguage}
          options={READING.map((value) => ({ value, label: readingLabels[value].label, lang: readingLabels[value].lang }))}
          value={reading}
          onChange={setReading}
        />
      </Specimen>
      <Specimen label="Segmented on dark: text size" ground="dark" wide>
        <Segmented
          label={t.language.textSize}
          options={[
            { value: "normal", label: t.more.sizeNormal },
            { value: "large", label: t.more.sizeLarge },
            { value: "larger", label: t.more.sizeLarger },
          ]}
          value={size}
          onChange={setSize}
          tone="onDark"
        />
      </Specimen>
      <Specimen label="ChoiceGroup pills, one disabled" wide>
        <ChoiceGroup
          label={t.language.readingLanguage}
          options={READING.map((value) => ({
            value,
            label: readingLabels[value].label,
            lang: readingLabels[value].lang,
            disabled: value === "hi" && reading === "none",
          }))}
          value={reading}
          onChange={setReading}
        />
      </Specimen>
      <Specimen label="ChoiceGroup pills with a title that names the group" ground="band" wide>
        <ChoiceGroup
          title={t.voiceCard.lengthTitle}
          options={LENGTHS.map((value) => ({ value, label: plural(t.voiceCard.lengthOption, Number(value)) }))}
          value={length}
          onChange={setLength}
        />
      </Specimen>
      <Specimen label="ChoiceGroup cards with a title inside the grey band" ground="band" wide>
        <ChoiceGroup
          title={t.voiceCard.lengthTitle}
          look="cards"
          options={LENGTHS.map((value) => ({ value, label: plural(t.voiceCard.lengthOption, Number(value)) }))}
          value={length}
          onChange={setLength}
          leading={() => <Icon name="timer" size={17} />}
        />
      </Specimen>
      <Specimen label="ChoiceGroup cards without a title, named by a label" ground="band" wide>
        <ChoiceGroup
          label={t.voiceCard.lengthTitle}
          look="cards"
          options={LENGTHS.map((value) => ({ value, label: plural(t.voiceCard.lengthOption, Number(value)) }))}
          value={length}
          onChange={setLength}
        />
      </Specimen>
      <Specimen label="Band on its own, for other content on the grey band" ground="band" wide>
        <Band>
          <p className={styles.bandNote}>{t.voiceCard.makeIntro}</p>
        </Band>
      </Specimen>
      <Specimen label="SwapText: a line changes language in place" wide>
        <div className={styles.column}>
          <SwapText swapKey={swapped ? "ar" : "en"}>
            {swapped ? (
              <span lang="ar" dir="rtl">
                {"لجنة المزاينة تشوف شكل الراس وطول الرقبة."}
              </span>
            ) : (
              <span lang="en">The mazayna judges look at the shape of the head and the length of the neck.</span>
            )}
          </SwapText>
          <Button variant="textDark" onClick={() => setSwapped((on) => !on)}>
            Swap the line
          </Button>
        </div>
      </Specimen>
    </Section>
  );
}

export function SearchTabsSection() {
  const { t } = useLanguage();
  const [tab, setTab] = useState("stories");
  const items: TabItem[] = [
    { id: "words", label: t.home.words, count: 138, icon: "word", tone: "words" },
    { id: "stories", label: t.home.stories, count: 5, icon: "story", tone: "stories" },
    { id: "places", label: t.home.places, count: 9, icon: "place", tone: "places" },
  ];
  return (
    <Section id="search-tabs" title="Search and tabs" note="The search field grows out of its place when focused. The underline slides to the chosen tab.">
      <Specimen label="SearchRow with two icon buttons" ground="dark" wide>
        <SearchRow field={<SearchField label={t.home.search} placeholder={t.home.search} />}>
          <IconButton name="majlis" label={t.home.joinMajlis} tone="onDark" />
          <IconButton name="passport" label={t.home.passport} tone="onDark" />
        </SearchRow>
      </Specimen>
      <Specimen label="SearchField disabled" ground="dark" wide>
        <SearchField label={t.home.search} placeholder={t.home.search} disabled />
      </Specimen>
      <Specimen label="Tabs with counts" ground="dark" wide>
        <Tabs label={t.home.tabs} items={items} value={tab} onChange={setTab} idPrefix="gallery-tab" />
      </Specimen>
    </Section>
  );
}

const ROOM_CODE = "418027";

export function KeypadSection() {
  const [value, setValue] = useState("");
  const [state, setState] = useState<CodeState>("typing");
  const update = (next: string) => {
    if (state === "checking" || state === "right") return;
    const code = next.replace(/\D/g, "").slice(0, 6);
    setValue(code);
    setState("typing");
    if (code.length === 6) {
      setState("checking");
      window.setTimeout(() => setState(code === ROOM_CODE ? "right" : "wrong"), 700);
    }
  };
  // After a wrong code, the next key starts a new one.
  const fresh = state === "wrong" ? "" : value;
  return (
    <Section id="keypad" title="Code and keypad" note={`Try any six digits: ${ROOM_CODE} is right, anything else is wrong. A hardware keyboard types too.`}>
      <Specimen label="CodeField with the keypad" wide>
        <div className={styles.keypadBox}>
          <CodeField
            value={value}
            state={state}
            label="Room code"
            message={state === "wrong" ? "Wrong code. Try again." : state === "right" ? "Right code." : undefined}
            onChange={(next) => update(state === "wrong" ? next.slice(value.length) : next)}
          />
          <Keypad
            onDigit={(digit) => update(fresh + digit)}
            onDelete={() => update(fresh.slice(0, -1))}
            extraKey={{ label: "Scan a QR code", icon: <Icon name="qr" size={20} />, onPress: () => undefined }}
            disabled={state === "checking"}
          />
          <Button
            variant="textDark"
            onClick={() => {
              setValue("");
              setState("typing");
            }}
          >
            Start again
          </Button>
        </div>
      </Specimen>
      <Specimen label="Typing">
        <CodeField value="418" label="Room code, typing" />
      </Specimen>
      <Specimen label="Checking">
        <CodeField value="418027" state="checking" label="Room code, checking" />
      </Specimen>
      <Specimen label="Wrong">
        <CodeField value="418021" state="wrong" label="Room code, wrong" />
      </Specimen>
      <Specimen label="Right">
        <CodeField value={ROOM_CODE} state="right" label="Room code, right" />
      </Specimen>
      <Specimen label="Keypad disabled">
        <Keypad onDigit={() => undefined} onDelete={() => undefined} disabled />
      </Specimen>
    </Section>
  );
}
