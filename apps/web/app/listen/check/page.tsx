import type { Metadata } from "next";
import { LiveCheck } from "./LiveCheck";

// A plain test page for the live caption engine (lib/live). Nothing links
// here and search engines are asked to leave it out. It is how the engine
// is tried on a real phone before the Listen screen is designed.

export const metadata: Metadata = {
  title: "Live captions check",
  robots: { index: false, follow: false },
};

function publicSetting(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export default function LiveCheckPage() {
  const asrUrl = publicSetting(process.env.NEXT_PUBLIC_ASR_URL);
  // Vercel sets this on its builds. Preview builds are not on the speech
  // service's list of allowed addresses.
  const preview = process.env.NEXT_PUBLIC_VERCEL_ENV === "preview";
  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="text-2xl font-bold">Live captions check</h1>
      <p>
        A test page for live captions. It records the microphone, cuts the speech at pauses,
        captions each phrase and shows how long each caption took after the phrase ended.
      </p>
      <LiveCheck asrUrl={asrUrl} savedByDefault={preview || asrUrl === null} />
    </main>
  );
}
