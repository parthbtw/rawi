import type { Metadata, Viewport } from "next";
import { ServiceWorkerRegistration } from "@/components/ServiceWorkerRegistration";
import "./globals.css";

export const metadata: Metadata = {
  title: "Rawi",
  description:
    "Captions Emirati Arabic speech, translates each line to English and explains Al Dhafra heritage terms.",
  applicationName: "Rawi",
  appleWebApp: {
    capable: true,
    title: "Rawi",
  },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
