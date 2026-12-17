"use client";

import { EmptyState, InfoRows, ListGroup, ListRow } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { analyse, formatMean, type ScaleSummary } from "@/lib/study/analysis";
import type { Session } from "@/lib/study/session";
import { GENERAL_MODEL } from "@/lib/study/settings";
import { clipNumber, fill } from "@/lib/study/text";
import styles from "./Results.module.css";

type StudyResultProps = {
  sessions: readonly Session[];
  /** results: the published page. collect: the page that joins the files. */
  mode: "results" | "collect";
};

/**
 * The count of the listener study, by the rules in lib/study/analysis.ts:
 * right answers to question 1 under each kind of captions, per person, the
 * averages of questions 2 and 3, every counted answer, and the sessions that
 * do not count with the reason.
 */
export function StudyResult({ sessions, mode }: StudyResultProps) {
  const { t, plural, number, lang } = useLanguage();
  const result = analyse(sessions);
  const { byKind, better } = result;

  const notCounted =
    result.notCounted.length > 0 ? (
      <ListGroup label={t.results.notCountedTitle}>
        {result.notCounted.map(({ session, reason }) => (
          <ListRow
            key={session.id}
            icon="person"
            title={fill(reason === "repeat" ? t.results.repeat : t.results.unfinished, { n: session.person })}
          />
        ))}
      </ListGroup>
    ) : null;

  if (result.counted.length === 0) {
    return (
      <>
        {mode === "results" ? (
          <EmptyState title={t.results.studyPendingTitle} text={t.results.studyPending} />
        ) : (
          <EmptyState title={t.study.noAnswers} text={t.study.noAnswersText} />
        )}
        {notCounted}
      </>
    );
  }

  // Arabic joins with its own comma, as the story player does.
  const spread = (summary: ScaleSummary) =>
    summary.counts.map((count) => number(count)).join(lang === "ar" ? "، " : ", ");
  const mean = (summary: ScaleSummary) => fill(t.results.averageOf, { mean: formatMean(summary.mean) });

  return (
    <div className={styles.study}>
      <p className={`type-body-long ${styles.text}`}>{fill(t.results.studyAbout, { model: GENERAL_MODEL.label })}</p>
      <p className={`type-small ${styles.note}`}>
        {t.results.studyDraw} {plural(t.results.scope, result.counted.length)}
      </p>
      <InfoRows
        title={t.results.q1Title}
        rows={[
          {
            label: t.results.rightRawi,
            value: fill(t.results.rightOf, { right: number(byKind.rawi.right), total: number(byKind.rawi.answered) }),
          },
          {
            label: t.results.rightGeneral,
            value: fill(t.results.rightOf, {
              right: number(byKind.general.right),
              total: number(byKind.general.answered),
            }),
          },
        ]}
      />
      <InfoRows
        title={t.results.perPersonTitle}
        rows={[
          { label: t.results.moreRawi, value: plural(t.results.people, better.rawi) },
          { label: t.results.moreGeneral, value: plural(t.results.people, better.general) },
          { label: t.results.same, value: plural(t.results.people, better.same) },
        ]}
      />
      <InfoRows
        title={t.results.q2Title}
        rows={[
          { label: t.results.averageRawi, value: mean(byKind.rawi.understood) },
          { label: t.results.averageGeneral, value: mean(byKind.general.understood) },
          { label: t.results.spreadRawi, value: spread(byKind.rawi.understood) },
          { label: t.results.spreadGeneral, value: spread(byKind.general.understood) },
        ]}
      />
      <InfoRows
        title={t.results.q3Title}
        rows={[
          { label: t.results.averageRawi, value: mean(byKind.rawi.trust) },
          { label: t.results.averageGeneral, value: mean(byKind.general.trust) },
          { label: t.results.spreadRawi, value: spread(byKind.rawi.trust) },
          { label: t.results.spreadGeneral, value: spread(byKind.general.trust) },
        ]}
      />
      <details className={styles.details}>
        <summary className={`type-link ${styles.summary}`}>{t.results.everyAnswer}</summary>
        <div className={styles.tableWrap}>
          <table className={`type-small ${styles.table}`}>
            <thead>
              <tr>
                <th scope="col">{t.results.columns.person}</th>
                <th scope="col">{t.results.columns.clip}</th>
                <th scope="col">{t.results.columns.captions}</th>
                <th scope="col">{t.results.columns.q1}</th>
                <th scope="col">{t.results.columns.q2}</th>
                <th scope="col">{t.results.columns.q3}</th>
              </tr>
            </thead>
            <tbody>
              {result.answers.map((answer) => (
                <tr key={`${answer.person}-${answer.clip}`}>
                  <td>{number(answer.person)}</td>
                  <td dir="ltr">{clipNumber(answer.clip)}</td>
                  <td>{answer.kind === "rawi" ? t.results.kindRawi : t.results.kindGeneral}</td>
                  <td>{answer.right ? t.results.right : t.results.wrong}</td>
                  <td>{number(answer.understood)}</td>
                  <td>{number(answer.trust)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {notCounted}
    </div>
  );
}
