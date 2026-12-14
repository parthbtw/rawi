import type { Metadata, Viewport } from "next";
import { ServiceWorkerRegistration } from "@/components/ServiceWorkerRegistration";
import { LANGUAGE_BOOT_SCRIPT, LanguageProvider } from "@/i18n/LanguageProvider";
import { albertSans, readexPro } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Rawi",
  description:
    "Captions Emirati Arabic speech, translates each line to English and explains Al Dhafra heritage terms.",
  applicationName: "Rawi",
  appleWebApp: {
    capable: true,
    title: "Rawi",
    statusBarStyle: "black",
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // lang and dir change before first paint when the visitor reads Arabic,
    // so the server's values are allowed to differ from the client's.
    <html
      lang="en"
      dir="ltr"
      className={`${albertSans.variable} ${readexPro.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: LANGUAGE_BOOT_SCRIPT }} />
      </head>
      <body>
        <LanguageProvider>{children}</LanguageProvider>
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
