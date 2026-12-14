"use client";

import { useState, useSyncExternalStore } from "react";
import { Backdrop, Button, EmptyState, ErrorState, IconButton, Skeleton } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { SCREENS } from "@/lib/app/screens";
import { deleteCard } from "@/lib/voicecard/client";
import type { CardLookup } from "@/lib/voicecard/handlers";
import { forgetOwnedCard, tokenFromHash } from "@/lib/voicecard/owned";
import { useOwnedCards } from "@/lib/voicecard/useOwnedCards";
import { CardFace } from "../../_parts/CardFace";
import styles from "./DeleteCard.module.css";

type Phase = "ready" | "deleting" | "deleted" | "broken" | "failed";

// The token from the address, read only in the browser.
function useHashToken(): string | null {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("hashchange", onChange);
      return () => window.removeEventListener("hashchange", onChange);
    },
    () => tokenFromHash(window.location.hash),
    () => null,
  );
}

export function DeleteCardLoading() {
  return (
    <div className={styles.screen} aria-busy="true">
      <div className={styles.header}>
        <Backdrop gradient="sheetHeader" grain="dark" />
      </div>
      <div className={styles.content}>
        <Skeleton height={22} width="70%" />
        <Skeleton height={14} width="90%" />
      </div>
    </div>
  );
}

const noSubscription = () => () => {};

export function DeleteCard({ id, lookup }: { id: string; lookup: CardLookup }) {
  const { t } = useLanguage();
  // The token from the link, or else the one this phone kept when it made
  // the card. The address can lose it on the way here: when a new version of
  // Rawi goes live while the card page is open, Next.js loads this page again
  // without the part after #.
  const linkToken = useHashToken();
  const keptToken = useOwnedCards().find((card) => card.id === id)?.ownerToken ?? null;
  const token = linkToken ?? keptToken;
  // False on the server and while the page hydrates, so both render the same.
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const [phase, setPhase] = useState<Phase>("ready");

  const remove = async () => {
    if (token === null) return;
    setPhase("deleting");
    const result = await deleteCard(id, token);
    if (!result.ok) {
      setPhase("failed");
      return;
    }
    try {
      forgetOwnedCard(window.localStorage, id);
    } catch {
      // Storage may be blocked; the card is deleted either way.
    }
    // The link has done its work: take the token out of the address.
    window.history.replaceState(null, "", window.location.pathname);
    setPhase(result.value === "deleted" ? "deleted" : "broken");
  };

  // A card that is already gone, or a link without its token, cannot be
  // deleted from here. The same words cover both, on purpose.
  const broken =
    phase === "broken" || (phase === "ready" && (!lookup.found || (hydrated && token === null)));
  const unavailable = !lookup.found && lookup.reason === "unavailable";

  return (
    <div className={styles.screen}>
      <div className={styles.header}>
        <Backdrop gradient="sheetHeader" grain="dark" />
      </div>
      <div className={styles.topBar}>
        <IconButton name="home" label={t.nav.home} href={SCREENS.home.href} tone="onDark" />
      </div>
      <main className={styles.content}>
        {phase === "deleted" ? (
          <EmptyState title={t.voiceCard.deleted} action={{ label: t.nav.home, href: SCREENS.home.href }} />
        ) : phase === "failed" ? (
          <ErrorState
            title={t.common.error}
            action={{ label: t.common.tryAgain, onClick: () => void remove() }}
          />
        ) : unavailable ? (
          <EmptyState title={t.voiceCard.errors.unavailable} action={{ label: t.nav.home, href: SCREENS.home.href }} />
        ) : broken ? (
          <EmptyState title={t.voiceCard.deleteLinkBroken} action={{ label: t.nav.home, href: SCREENS.home.href }} />
        ) : lookup.found ? (
          <>
            <h1 className={`type-title-1 ${styles.title}`}>{t.voiceCard.deleteTitle}</h1>
            <p className={styles.text}>{t.voiceCard.deleteText}</p>
            <div className={styles.card}>
              <CardFace
                speakerName={lookup.card.speaker_name}
                place={lookup.card.place}
                pattern={lookup.card.pattern}
                example={lookup.card.example}
              />
            </div>
            <Button
              variant="dark"
              icon="trash"
              block
              loading={phase === "deleting"}
              disabled={token === null}
              onClick={() => void remove()}
            >
              {t.voiceCard.deleteButton}
            </Button>
          </>
        ) : null}
      </main>
    </div>
  );
}
