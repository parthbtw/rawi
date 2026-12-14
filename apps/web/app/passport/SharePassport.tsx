"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { GLOSSARY_TERMS } from "@/lib/glossary/terms";
import { type PassportGroup, shortTransliteration } from "@/lib/passport/groups";
import { makePicture, PICTURE_LINK, type PictureText, pictureWords } from "@/lib/passport/picture";
import { sharePicture } from "@/lib/passport/sharePicture";
import styles from "./Passport.module.css";

// The picture made for one text, kept by the text as JSON so a new render
// with the same words does not draw it again.
type Made = { key: string; blob: Blob | null };
type Outcome = "shared" | "saved" | "failed" | null;

/**
 * The share picture: the visitor's words, the Rawi mark and the link. It is
 * made as soon as the words are known, so a press can share it at once;
 * phones only open the share sheet straight after a press.
 */
export function SharePassport({ groups, count }: { groups: PassportGroup[]; count: number }) {
  const { t, lang, plural, number } = useLanguage();
  const [made, setMade] = useState<Made | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);

  const { shown, more } = pictureWords(groups.flatMap((group) => group.words));
  const text: PictureText = {
    dir: lang === "ar" ? "rtl" : "ltr",
    title: t.passport.share.pictureTitle,
    count: number(count),
    countLine: t.passport.ofTotal.replace("{total}", number(GLOSSARY_TERMS.length)),
    more: more > 0 ? plural(t.passport.share.pictureMore, more) : null,
    words: shown.map((word) => ({ term: word.term, transliteration: shortTransliteration(word.transliteration) })),
    link: PICTURE_LINK,
  };
  const key = JSON.stringify(text);

  useEffect(() => {
    let live = true;
    makePicture(JSON.parse(key) as PictureText).then(
      (blob) => live && setMade({ key, blob }),
      () => live && setMade({ key, blob: null }),
    );
    return () => {
      live = false;
    };
  }, [key]);

  const current = made?.key === key ? made : null;
  const making = current === null;
  const failed = current !== null && current.blob === null;

  const share = async () => {
    if (!current?.blob) return;
    const result = await sharePicture(current.blob, {
      fileName: "rawi-word-passport.png",
      title: t.passport.share.pictureTitle,
      text: `${plural(t.passport.share.text, count)} https://${PICTURE_LINK}`,
    });
    setOutcome(result === "cancelled" ? null : result);
  };

  const note =
    failed || outcome === "failed"
      ? t.passport.share.failed
      : outcome === "saved"
        ? t.passport.share.savedInstead
        : making
          ? t.passport.share.making
          : "";

  return (
    <>
      <Button variant="dark" icon="share" block loading={making} disabled={failed} onClick={share}>
        {t.passport.share.button}
      </Button>
      <p
        className={[styles.status, failed || outcome === "failed" ? styles.statusError : ""].join(" ").trim()}
        role="status"
      >
        {note}
      </p>
    </>
  );
}
