"use client";

import { useState } from "react";
import {
  ActionTile,
  Backdrop,
  Banner,
  ErrorState,
  IconButton,
  InfoRows,
  ListGroup,
  ListRow,
  SectionHeader,
  Sheet,
  type TabItem,
  Tabs,
  TileRow,
} from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import {
  BENCHMARK_URL,
  GO_NO_GO,
  HERITAGE,
  LATIN_LETTERS,
  RAWI,
  RAWI_REVISION,
  rowsOf,
  SECOND_REFERENCE,
  TEST_SETS,
  type TestSetId,
  VERSION_0,
} from "@/lib/study/benchmark";
import type { Session } from "@/lib/study/session";
import { fill } from "@/lib/study/text";
import { useOnline } from "@/lib/study/useOnline";
import styles from "./Results.module.css";
import { StudyResult } from "./StudyResult";

const SETS: readonly TestSetId[] = ["mixat", "casablanca", "heritage"];

/** Home, where the results are opened from (SCREENS.home in lib/app/screens.ts). */
const HOME_HREF = "/home";

/**
 * Model names too long for one row on a 360 point phone. The part after the
 * split moves to the start of the row's second line, so no name is cut.
 */
const LONG_NAMES: Record<string, { title: string; rest: string }> = {
  "Cohere Transcribe Arabic 07-2026": { title: "Cohere Transcribe Arabic", rest: "07-2026" },
};
const TONES = { mixat: "words", casablanca: "stories", heritage: "places" } as const;

type ResultsScreenProps = {
  /** The joined answers of the listener study, from lib/study/result.json. */
  sessions: Session[];
  /** Set when result.json could not be read. */
  problem: string | null;
};

/**
 * The results page: every number from docs/benchmark.md, the row where Rawi
 * is weaker, the heritage set's caution, the rule for keeping Rawi and its
 * one result, and the listener study once it has run.
 */
export function ResultsScreen({ sessions, problem }: ResultsScreenProps) {
  const { t, plural, number, lang } = useLanguage();
  const online = useOnline();
  const [set, setSet] = useState<TestSetId>("mixat");
  // Arabic joins with its own comma, as the story player does.
  const comma = lang === "ar" ? "، " : ", ";
  const rows = rowsOf(set);
  const rawi = rows.find((row) => row.model === RAWI);
  const version0 = rows.find((row) => row.model === VERSION_0);

  const items: TabItem[] = SETS.map((id) => ({
    id,
    label: t.results.sets[id],
    count: TEST_SETS[id].clips,
    icon: id === "heritage" ? "word" : "listen",
    tone: TONES[id],
    countLabel: `${t.results.sets[id]}${comma}${plural(t.results.clips, TEST_SETS[id].clips)}`,
  }));

  const nameOf = (model: string) => (model === RAWI ? t.results.rawiName : (LONG_NAMES[model]?.title ?? model));
  const withRest = (model: string, line: string) => (LONG_NAMES[model] ? `${LONG_NAMES[model].rest}. ${line}` : line);
  const secondRawi = SECOND_REFERENCE.find((row) => row.model === RAWI);
  const secondVersion0 = SECOND_REFERENCE.find((row) => row.model === VERSION_0);
  const L = LATIN_LETTERS;

  return (
    <main className={styles.screen}>
      <div className={styles.top}>
        <Backdrop gradient="homeTop" grain="dark" />
        <div className={`${styles.topContent} on-dark`}>
          <header className={styles.bar}>
            <IconButton name="back" label={t.common.back} tone="onDark" href={HOME_HREF} />
            <h1 className={`type-title-1 ${styles.title}`}>{t.results.title}</h1>
            <span aria-hidden="true" />
          </header>
          <div className={styles.tabs}>
            <Tabs label={t.results.testSets} items={items} value={set} onChange={(id) => setSet(id as TestSetId)} idPrefix="results" />
          </div>
          <p className={`type-caps ${styles.bigLabel}`}>{t.results.bigLabel}</p>
          <p className={`type-number-xl ${styles.big}`} dir="ltr">
            {rawi?.wer}%
          </p>
          <p className={`type-small ${styles.compare}`}>{fill(t.results.bigCompare, { v0: version0?.wer ?? "" })}</p>
          {set === "heritage" ? <p className={`type-small ${styles.compare}`}>{t.results.bigSynthetic}</p> : null}
          <div className={styles.tiles}>
            <TileRow label={t.results.sections}>
              <ActionTile icon="warning" label={t.results.tiles.weaker} href="#results-weaker" />
              <ActionTile icon="word" label={t.results.tiles.heritage} href="#results-heritage" />
              <ActionTile icon="check" label={t.results.tiles.rule} href="#results-rule" />
              <ActionTile icon="person" label={t.results.tiles.study} href="#results-study" />
              <ActionTile icon="story" label={t.results.tiles.limits} href="#results-limits" />
            </TileRow>
          </div>
        </div>
      </div>

      <Sheet className={styles.sheet} labelledBy="results-wer">
        {!online ? (
          <div className={styles.banner}>
            <Banner tone="offline">{t.results.offline}</Banner>
          </div>
        ) : null}

        <div id={`results-panel-${set}`} role="tabpanel" aria-labelledby={`results-${set}`}>
          <SectionHeader id="results-wer" title={fill(t.results.werTitle, { set: t.results.sets[set] })} />
          <ListGroup note={t.results.setNotes[set]}>
            {rows.map((row) => (
                <ListRow
                  key={row.model}
                  icon={row.model === RAWI ? "check" : "listen"}
                  title={nameOf(row.model)}
                  subtitle={withRest(row.model, fill(t.results.rowDetail, { plain: row.werPlain, cer: row.cer }))}
                  meta={`${row.wer}%`}
                  detail={
                    set === "heritage"
                      ? fill(t.results.termsOf, {
                          matched: row.heritage.split(" of ")[0],
                          total: row.heritage.split(" of ")[1],
                        })
                      : undefined
                  }
                />
            ))}
          </ListGroup>
          <p className={`type-small ${styles.note}`}>{t.results.werExplain}</p>
          <p className={`type-small ${styles.note}`}>{fill(t.results.modelsNote, { revision: RAWI_REVISION })}</p>
        </div>

        <section id="results-weaker" className={styles.section} aria-labelledby="results-weaker-title">
          <SectionHeader id="results-weaker-title" title={t.results.weakerTitle} />
          <p className={`type-body-long ${styles.text}`}>
            {fill(t.results.weakerText, { rawi: secondRawi?.cer ?? "", v0: secondVersion0?.cer ?? "" })}
          </p>
          <ListGroup label={t.results.secondReference}>
            {SECOND_REFERENCE.map((row) => (
              <ListRow
                key={row.model}
                icon={row.model === RAWI ? "check" : "listen"}
                title={nameOf(row.model)}
                subtitle={withRest(row.model, fill(t.results.werOnly, { wer: row.wer }))}
                meta={`${row.cer}%`}
              />
            ))}
          </ListGroup>
          <p className={`type-small ${styles.note}`}>
            {fill(t.results.weakerWhy, {
              words: number(L.words),
              clips: number(L.clips),
              rawiLatin: number(L.rawiInLatin),
              v0Latin: number(L.version0InLatin),
              rawiSecond: L.cerSecond.rawi,
              v0Second: L.cerSecond.version0,
              rawiFirst: L.cerFirst.rawi,
              v0First: L.cerFirst.version0,
              other: number(L.otherClips),
              rawiOther: L.cerOther.rawi,
              v0Other: L.cerOther.version0,
            })}
          </p>
        </section>

        <section id="results-heritage" className={styles.section} aria-labelledby="results-heritage-title">
          <SectionHeader id="results-heritage-title" title={t.results.heritageTitle} />
          <p className={`type-body-long ${styles.text}`}>
            {fill(t.results.heritageText, {
              clips: number(HERITAGE.clips),
              rawi: number(HERITAGE.rawi),
              total: number(HERITAGE.terms),
              v0: number(HERITAGE.version0),
            })}
          </p>
          <InfoRows
            rows={[
              {
                label: t.results.rawiName,
                value: fill(t.results.termsOf, { matched: number(HERITAGE.rawi), total: number(HERITAGE.terms) }),
              },
              {
                label: t.results.version0Name,
                value: fill(t.results.termsOf, { matched: number(HERITAGE.version0), total: number(HERITAGE.terms) }),
              },
            ]}
          />
          <div className={styles.banner}>
            <Banner tone="info">{fill(t.results.heritageCaution, { training: number(HERITAGE.trainingClips) })}</Banner>
          </div>
        </section>

        <section id="results-rule" className={styles.section} aria-labelledby="results-rule-title">
          <SectionHeader id="results-rule-title" title={t.results.ruleTitle} />
          <p className={`type-body-long ${styles.text}`}>{t.results.ruleText}</p>
          <InfoRows
            rows={(["mixat", "casablanca"] as const).flatMap((id) => {
              const go = GO_NO_GO[id];
              return [
                { label: t.results.sets[id], value: fill(t.results.ruleValue, { rawi: go.rawi, v0: go.version0 }) },
                {
                  label: fill(t.results.ruleErrors, { set: t.results.sets[id] }),
                  value: fill(t.results.ruleErrorsValue, {
                    rawi: number(go.rawiErrors),
                    v0: number(go.version0Errors),
                    words: number(go.words),
                  }),
                },
              ];
            })}
          />
        </section>

        <section id="results-study" className={styles.section} aria-labelledby="results-study-title">
          <SectionHeader id="results-study-title" title={t.results.studyTitle} />
          {problem ? (
            <ErrorState title={t.common.error} text={problem} />
          ) : (
            <StudyResult sessions={sessions} mode="results" />
          )}
        </section>

        <section id="results-limits" className={styles.section} aria-labelledby="results-limits-title">
          <SectionHeader id="results-limits-title" title={t.results.limitsTitle} />
          <ul className={styles.limits}>
            {Object.entries(t.results.limits).map(([key, text]) => (
              <li key={key} className="type-body-long">
                {text}
              </li>
            ))}
          </ul>
          <ListGroup>
            <ListRow icon="link" title={t.results.readAll} subtitle={t.results.readAllHint} href={BENCHMARK_URL} />
          </ListGroup>
        </section>
        <div className={styles.end} />
      </Sheet>
    </main>
  );
}
