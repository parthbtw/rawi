import type { Metadata } from "next";
import { en } from "@/i18n/strings.en";
import { CardMaker } from "./CardMaker";

// Making a Voice card. The page is static; recording, the speech model
// and publishing all start from the person's taps.

export const metadata: Metadata = {
  title: en.voiceCard.makeTitle,
  robots: { index: false, follow: false },
};

function publicSetting(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export default function NewCardPage() {
  const asrUrl = publicSetting(process.env.NEXT_PUBLIC_ASR_URL);
  // Preview builds are not on the speech service's list of allowed
  // addresses, so they caption with placeholder sentences, as /listen/check does.
  const preview = process.env.NEXT_PUBLIC_VERCEL_ENV === "preview";
  return <CardMaker asrUrl={asrUrl} savedCaptions={preview || asrUrl === null} />;
}
