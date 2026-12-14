import type { Metadata } from "next";
import { Suspense } from "react";
import { HostRoom } from "../../_components/HostRoom";
import { MajlisLoading } from "../../_components/Loading";

// The host's page for one room. Only the device that started the room has
// its host token, so the page is of no use to anyone else.

export const metadata: Metadata = {
  title: "Majlis host",
  robots: { index: false, follow: false },
};

function publicSetting(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

async function HostWithRoom({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  const asrUrl = publicSetting(process.env.NEXT_PUBLIC_ASR_URL);
  // Preview builds are not on the speech service's list of allowed
  // addresses, so they practise with saved captions.
  const practice = process.env.NEXT_PUBLIC_VERCEL_ENV === "preview" || asrUrl === null;
  return <HostRoom roomId={roomId} asrUrl={asrUrl} practice={practice} />;
}

export default function MajlisHostPage({ params }: PageProps<"/majlis/host/[roomId]">) {
  return (
    <Suspense fallback={<MajlisLoading />}>
      <HostWithRoom params={params} />
    </Suspense>
  );
}
