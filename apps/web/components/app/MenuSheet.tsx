"use client";

import { DragSheet, type IconName, ListGroup, ListRow, Segmented } from "@/components/ui";
import { hrefOf, type ScreenId } from "@/lib/app/screens";
import { type Lang, useLanguage } from "@/i18n/LanguageProvider";
import styles from "./MenuSheet.module.css";

type MenuItem = { id: ScreenId; icon: IconName; label: (t: ReturnType<typeof useLanguage>["t"]) => string };

// Every screen the menu can lead to. A screen shows here only once it is
// finished (lib/app/screens.ts).
const ITEMS: MenuItem[] = [
  { id: "home", icon: "home", label: (t) => t.nav.home },
  { id: "listen", icon: "listen", label: (t) => t.nav.listen },
  { id: "clip", icon: "upload", label: (t) => t.nav.clip },
  { id: "majlisStart", icon: "majlis", label: (t) => t.nav.startMajlis },
  { id: "majlisJoin", icon: "keypad", label: (t) => t.nav.joinMajlis },
  { id: "voiceCardNew", icon: "voiceCard", label: (t) => t.nav.voiceCard },
  { id: "passport", icon: "passport", label: (t) => t.nav.passport },
  { id: "results", icon: "story", label: (t) => t.nav.results },
  { id: "search", icon: "search", label: (t) => t.nav.search },
  { id: "more", icon: "more", label: (t) => t.nav.more },
];

/** The two-line menu of Welcome: the finished screens and the app language. */
export function MenuSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang, setLang } = useLanguage();
  return (
    <DragSheet open={open} onClose={onClose} label={t.menu.title}>
      <div className={styles.menu}>
        <h2 className={`type-title-2 ${styles.title}`}>{t.menu.title}</h2>
        <div className={styles.language}>
          <Segmented
            label={t.language.appLanguage}
            options={[
              { value: "en", label: "English", lang: "en" },
              { value: "ar", label: "العربية", lang: "ar" },
            ]}
            value={lang}
            onChange={(value) => setLang(value as Lang)}
          />
        </div>
        <nav aria-label={t.menu.title}>
          <ListGroup>
            {ITEMS.flatMap((item) => {
              const href = hrefOf(item.id);
              return href ? [<ListRow key={item.id} icon={item.icon} title={item.label(t)} href={href} />] : [];
            })}
          </ListGroup>
        </nav>
      </div>
    </DragSheet>
  );
}
