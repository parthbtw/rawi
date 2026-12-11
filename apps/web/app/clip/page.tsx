import Link from "next/link";
import { ClipWorkspace } from "@/components/clip/ClipWorkspace";

function publicSetting(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export default function ClipPage() {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="text-2xl font-bold">Clip</h1>
      <p>
        Captions for a recorded clip of Emirati Arabic, with an English line
        under each caption and explanations of Al Dhafra heritage terms.
      </p>
      <ClipWorkspace
        asrUrl={publicSetting(process.env.NEXT_PUBLIC_ASR_URL)}
        samplesBaseUrl={publicSetting(process.env.NEXT_PUBLIC_SAMPLES_BASE_URL)}
      />
      <p className="mt-6">
        <Link className="underline" href="/">
          Back to home
        </Link>
      </p>
    </main>
  );
}
