"use client";

import { QrCode, TallCard } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { scriptLang } from "@/lib/voicecard/format";
import type { WovenPattern } from "@/lib/voicecard/pattern";
import { makeQrCode } from "@/lib/voicecard/qr";
import { PatternArt } from "./PatternArt";
import styles from "./CardFace.module.css";

type CardFaceProps = {
  speakerName: string;
  place: string | null;
  /**
   * What a stall sells, on a stall card. The card then shows it under the
   * business name, with the small label "Stall" at the top.
   */
  offer?: string | null;
  pattern: WovenPattern;
  example?: boolean;
  /** The card's own address, for the QR code on the back. */
  cardUrl?: string | null;
  flipped?: boolean;
  onFlip?: () => void;
  /** The QR code draws itself, as when a card is published. */
  drawQr?: boolean;
};

/** A Voice card: the woven pattern, the name and place, and its QR code on the back. */
export function CardFace({
  speakerName,
  place,
  offer = null,
  pattern,
  example = false,
  cardUrl = null,
  flipped = false,
  onFlip,
  drawQr = false,
}: CardFaceProps) {
  const { t } = useLanguage();
  const back = cardUrl ? (
    <div className={styles.back}>
      <QrCode code={makeQrCode(cardUrl)} label={t.voiceCard.scanToListen} width={180} draw={drawQr} />
      <p className={styles.scan}>{t.voiceCard.scanToListen}</p>
    </div>
  ) : undefined;
  return (
    <TallCard
      eyebrow={offer ? t.voiceCard.stallLabel : t.home.voiceCard}
      title={speakerName}
      subtitle={offer || place || undefined}
      art={<PatternArt pattern={pattern} />}
      badge={example ? t.common.exampleComputerVoice : undefined}
      back={back}
      flipped={flipped}
      onFlip={back ? onFlip : undefined}
      flipLabel={flipped ? t.voiceCard.showCard : t.voiceCard.showQr}
      lang={scriptLang(speakerName)}
    />
  );
}
