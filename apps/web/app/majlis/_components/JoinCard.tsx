"use client";

import { useMemo, useSyncExternalStore } from "react";
import { Button, InfoRows, QrCode } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { subscribeNothing } from "@/lib/majlis/clientOnly";
import { joinUrl, shortJoinAddress, stagePath } from "@/lib/majlis/joinLink";
import { formatCodeEnd, inInstalledApp, posterPath } from "@/lib/majlis/poster";
import { makeQrCode } from "@/lib/voicecard/qr";
import styles from "./Host.module.css";
import { WithAddress } from "./WithAddress";

function currentOrigin(): string {
  return window.location.origin;
}

/** A link as a row shows it: without the scheme. The copy button copies it whole. */
function shownLink(link: string): string {
  return link.replace(/^https?:\/\//, "");
}

/**
 * How people join: the code in large digits, the QR code that opens the
 * room on a phone, the links, the big screen, and a poster to print. The
 * code stops working 24 hours after the start, so the card says when. The
 * big screen and the poster open in a tab of their own: leaving this page
 * would stop its microphone or clip, and the room's captions with it. In
 * the installed app the poster stays in this tab (see inInstalledApp).
 */
export function JoinCard({
  code,
  codeExpiresAt,
  roomId,
  stageLang,
}: {
  code: string | null;
  codeExpiresAt: string | null;
  roomId: string;
  stageLang: string;
}) {
  const { t, lang } = useLanguage();
  const origin = useSyncExternalStore(subscribeNothing, currentOrigin, () => "");
  const installed = useSyncExternalStore(subscribeNothing, inInstalledApp, () => false);
  const url = code !== null && origin !== "" ? joinUrl(origin, code) : null;
  const qr = useMemo(() => (url === null ? null : makeQrCode(url, "M")), [url]);
  const stage = stagePath(roomId, stageLang === "en" ? undefined : stageLang);
  const stageUrl = origin === "" ? stage : `${origin}${stage}`;
  const codeEnd = code !== null && codeExpiresAt !== null ? formatCodeEnd(new Date(codeExpiresAt), lang) : null;

  return (
    <section className={styles.card} aria-labelledby="majlis-invite">
      <h2 id="majlis-invite" className={styles.cardTitle}>
        {t.majlis.invite}
      </h2>
      <div className={styles.invite}>
        {qr !== null && url !== null ? (
          <div className={styles.qr}>
            <QrCode code={qr} label={url} width={168} draw />
          </div>
        ) : null}
        <div className={styles.codeBox}>
          <p className={styles.codeLabel}>{t.majlis.code}</p>
          {/* The digits keep their order inside their own box, while the line
              follows the page, so in Arabic the code ends at the right edge. */}
          <p className={styles.code}>
            <span dir="ltr">{code === null ? "------" : `${code.slice(0, 3)} ${code.slice(3)}`}</span>
          </p>
          {origin !== "" ? (
            <p className={styles.goTo}>
              <WithAddress text={t.majlis.goTo} address={shortJoinAddress(origin)} />
            </p>
          ) : null}
        </div>
      </div>
      <InfoRows
        flush
        rows={[
          ...(url !== null ? [{ label: t.majlis.joinLink, value: shownLink(url), copy: url, oneLine: true }] : []),
          { label: t.majlis.stageLink, value: shownLink(stageUrl), copy: stageUrl, oneLine: true },
        ]}
      />
      <div className={styles.cardActions}>
        <Button variant="dark" icon="share" href={stage} target="_blank" rel="noopener">
          {t.majlis.openStage}
        </Button>
        <p className={styles.hint}>{t.majlis.stageHint}</p>
      </div>
      {code !== null ? (
        <div className={styles.cardActions}>
          <Button
            variant="dark"
            icon="download"
            href={posterPath(roomId)}
            target={installed ? undefined : "_blank"}
            rel={installed ? undefined : "noopener"}
          >
            {t.majlis.printPoster}
          </Button>
          {codeEnd !== null ? <p className={styles.hint}>{t.majlis.codeEndsAt.replace("{time}", codeEnd)}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
