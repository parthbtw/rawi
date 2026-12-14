import localFont from "next/font/local";

// The two typefaces of the design system, self hosted so they work offline.
// Albert Sans (Latin) and Readex Pro (Arabic) are under the SIL Open Font
// License; the licence texts sit next to the files in app/fonts.
//
// Neither call adds fallback fonts: the full stack lives in --font-sans
// (design/tokens.ts). A fallback such as Arial inside --font-albert-sans
// would draw Arabic letters before Readex Pro is reached.

export const albertSans = localFont({
  src: "./fonts/AlbertSans-latin.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-albert-sans",
  adjustFontFallback: false,
});

export const readexPro = localFont({
  src: "./fonts/ReadexPro-arabic.woff2",
  weight: "160 700",
  style: "normal",
  display: "swap",
  variable: "--font-readex-pro",
  adjustFontFallback: false,
});
