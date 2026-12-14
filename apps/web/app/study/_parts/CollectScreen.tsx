"use client";

import { type ChangeEvent, useRef, useState } from "react";
import { Banner, Button, IconButton, ListGroup, ListRow, SectionHeader } from "@/components/ui";
import { StudyResult } from "@/app/results/_parts/StudyResult";
import { useLanguage } from "@/i18n/LanguageProvider";
import { jsonFile, saveFile } from "@/lib/study/files";
import type { Session } from "@/lib/study/session";
import { fill } from "@/lib/study/text";
import { makeResultFile, mergeSessions, readAnswersFile } from "@/lib/study/transfer";
import { useOnline } from "@/lib/study/useOnline";
import { useStoredSessions } from "@/lib/study/useStudyStore";
import { StudyFrame } from "./StudyFrame";
import styles from "./Study.module.css";

type Source = { key: string; name: string; sessions: Session[] | null; problem: string | null };

/**
 * Joins the answers files of several phones on this device and shows the
 * count by the study's rules. The files are read here and sent nowhere; the
 * joined file is saved for Parth to put into lib/study/result.json.
 */
export function CollectScreen() {
  const { t, plural } = useLanguage();
  const online = useOnline();
  const stored = useStoredSessions();
  const input = useRef<HTMLInputElement>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const added = useRef(0);

  const add = (source: Omit<Source, "key">) => {
    added.current += 1;
    const key = `${added.current}-${source.name}`;
    setSources((list) => [...list, { ...source, key }]);
  };

  const onFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    for (const file of files) {
      const read = readAnswersFile(await file.text());
      add(
        read.ok
          ? { name: file.name, sessions: read.sessions, problem: null }
          : { name: file.name, sessions: null, problem: read.problem },
      );
    }
  };

  const joined = mergeSessions(...sources.map((source) => source.sessions ?? []));

  const saveJoined = () => {
    const now = new Date();
    saveFile(jsonFile(makeResultFile(joined, now.toISOString()), "result.json"));
  };

  return (
    <StudyFrame
      stepKey="collect"
      title={t.study.collectTitle}
      text={t.study.collectHint}
      mark={null}
      barStart={<IconButton name="back" label={t.common.back} tone="onDark" href="/study" />}
    >
      {!online ? (
        <div className={styles.stack}>
          <Banner tone="offline">{t.results.offline}</Banner>
        </div>
      ) : null}
      <div className={styles.actions}>
        <Button variant="dark" icon="upload" block onClick={() => input.current?.click()}>
          {t.study.addFiles}
        </Button>
        <Button
          variant="textDark"
          icon="phone"
          block
          disabled={stored.length === 0}
          onClick={() => add({ name: t.study.thisPhone, sessions: [...stored], problem: null })}
        >
          {t.study.addThisPhone}
        </Button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          multiple
          hidden
          onChange={(event) => void onFiles(event)}
        />
      </div>

      {sources.length > 0 ? (
        <ListGroup label={t.study.filesLabel}>
          {sources.map((source) => (
            <ListRow
              key={source.key}
              icon={source.problem ? "warning" : "download"}
              title={source.name}
              subtitle={
                source.problem
                  ? fill(t.study.fileRefused, { problem: source.problem })
                  : plural(t.study.sessions, source.sessions?.length ?? 0)
              }
            />
          ))}
        </ListGroup>
      ) : null}

      <section className={styles.section} aria-labelledby="collect-result">
        <SectionHeader id="collect-result" title={t.results.studyTitle} />
        <StudyResult sessions={joined} mode="collect" />
      </section>

      {joined.length > 0 ? (
        <div className={styles.next}>
          <Button variant="dark" icon="download" block onClick={saveJoined}>
            {t.study.saveJoined}
          </Button>
          <p className={`type-small ${styles.note}`}>{t.study.joinedHint}</p>
        </div>
      ) : null}
      <div className={styles.end} />
    </StudyFrame>
  );
}
