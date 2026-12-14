"use client";

import { usePathname } from "next/navigation";
import {
  createContext,
  type ReactNode,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { swapInPlace } from "@/components/ui/swapInPlace";
import { ENGLISH_ONLY_PATHS, isEnglishOnly } from "./englishOnly";
import { ar } from "./strings.ar";
import { en, type Plural, type Strings } from "./strings.en";

export type Lang = "en" | "ar";

export const LANG_STORAGE_KEY = "rawi.lang";
const CHANGE_EVENT = "rawi:lang";

const STRINGS: Record<Lang, Strings> = { en, ar };

export function directionOf(lang: Lang): "ltr" | "rtl" {
  return lang === "ar" ? "rtl" : "ltr";
}

/** The language a visitor gets before choosing: Arabic phones start in Arabic. */
export function defaultLang(navigatorLanguage: string | undefined): Lang {
  return (navigatorLanguage ?? "").toLowerCase().startsWith("ar") ? "ar" : "en";
}

/** A choice made on this page that storage would not keep: it wins until the page closes. */
let unsaved: Lang | null = null;

function readLang(): Lang {
  if (unsaved) return unsaved;
  try {
    const stored = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (stored === "en" || stored === "ar") return stored;
  } catch {
    // Storage can be blocked; fall back to the phone's language.
  }
  return defaultLang(window.navigator.language);
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * Runs in the page head before first paint: sets lang and dir on <html> so a
 * right to left layout never flashes left to right, and hides the text until
 * React has swapped in the right language (at most 1.5 s, in case scripts fail).
 * Pages that are still English only stay left to right.
 */
export const LANGUAGE_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,l=null,p=location.pathname,e=${JSON.stringify(ENGLISH_ONLY_PATHS)};for(var i=0;i<e.length;i++){if(e[i]==="/"?p==="/":p===e[i]||p.indexOf(e[i]+"/")===0)return}try{l=localStorage.getItem("${LANG_STORAGE_KEY}")}catch(x){}if(l!=="en"&&l!=="ar"){l=(navigator.language||"").toLowerCase().indexOf("ar")===0?"ar":"en"}if(l==="ar"){d.lang="ar";d.dir="rtl";d.setAttribute("data-lang-pending","");setTimeout(function(){d.removeAttribute("data-lang-pending")},1500)}}catch(x){}})();`;

/**
 * Keeps lang and dir on <html> in step with the chosen language and the
 * page: an English-only page stays English and left to right. It reads the
 * path, so it sits in its own Suspense boundary and the rest of the layout
 * still prerenders.
 */
function DocumentLanguage({ lang }: { lang: Lang }) {
  // Outside the app router (tests, other tools) there is no path from Next,
  // so the browser's own address stands in.
  const pathname = usePathname() ?? (typeof window === "undefined" ? "/" : window.location.pathname);
  const pageLang: Lang = isEnglishOnly(pathname) ? "en" : lang;
  useEffect(() => {
    const root = document.documentElement;
    root.lang = pageLang;
    root.dir = directionOf(pageLang);
    root.removeAttribute("data-lang-pending");
  }, [pageLang]);
  return null;
}

type LanguageContextValue = {
  lang: Lang;
  dir: "ltr" | "rtl";
  t: Strings;
  setLang: (lang: Lang) => void;
  /** Picks the plural form for n and fills in {n}. */
  plural: (forms: Plural, n: number) => string;
  /** Formats a number with Western digits, as used across the UAE. */
  number: (n: number) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const lang = useSyncExternalStore<Lang>(subscribe, readLang, () => "en");
  const dir = directionOf(lang);

  // The whole page swaps to the new language in one short crossfade, so no
  // line jumps (see components/ui/swapInPlace).
  const setLang = useCallback((next: Lang) => {
    swapInPlace(() => {
      try {
        window.localStorage.setItem(LANG_STORAGE_KEY, next);
        unsaved = null;
      } catch {
        // Without storage the choice lasts until the page closes.
        unsaved = next;
      }
      window.dispatchEvent(new Event(CHANGE_EVENT));
    });
  }, []);

  const value = useMemo<LanguageContextValue>(() => {
    const rules = new Intl.PluralRules(lang);
    const fmt = new Intl.NumberFormat(lang === "ar" ? "ar-AE-u-nu-latn" : "en-AE");
    return {
      lang,
      dir,
      t: STRINGS[lang],
      setLang,
      plural: (forms, n) => {
        const category = (n === 0 && forms.zero ? "zero" : rules.select(n)) as keyof Plural;
        const text = forms[category] ?? forms.other;
        return text.replace("{n}", fmt.format(n));
      },
      number: (n) => fmt.format(n),
    };
  }, [lang, dir, setLang]);

  return (
    <LanguageContext.Provider value={value}>
      <Suspense fallback={null}>
        <DocumentLanguage lang={lang} />
      </Suspense>
      {children}
    </LanguageContext.Provider>
  );
}

/** The current language, its strings and helpers. English outside a provider. */
export function useLanguage(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (value) return value;
  return {
    lang: "en",
    dir: "ltr",
    t: en,
    setLang: () => undefined,
    plural: (forms, n) => (n === 1 && forms.one ? forms.one : forms.other).replace("{n}", String(n)),
    number: (n) => String(n),
  };
}
