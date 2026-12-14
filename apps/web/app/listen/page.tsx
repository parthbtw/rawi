import type { Metadata } from "next";
import { Listen } from "./Listen";

export const metadata: Metadata = {
  title: "Listen",
};

function publicSetting(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export default function ListenPage() {
  const asrUrl = publicSetting(process.env.NEXT_PUBLIC_ASR_URL);
  // Vercel sets this on its builds. Preview builds are not on the speech
  // service's list of allowed addresses, so they show saved captions.
  const preview = process.env.NEXT_PUBLIC_VERCEL_ENV === "preview";
  return <Listen asrUrl={asrUrl} saved={preview || asrUrl === null} />;
}
