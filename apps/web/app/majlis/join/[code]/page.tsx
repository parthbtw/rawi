import type { Metadata } from "next";
import { Suspense } from "react";
import { JoinFlow } from "../../_components/JoinFlow";
import { MajlisLoading } from "../../_components/Loading";

// The address in a room's QR code: the code is filled in and the phone
// joins at once.

// A room's address lives for a day, so search engines keep out of it.
export const metadata: Metadata = {
  title: "Join a Majlis",
  robots: { index: false, follow: false },
};

async function JoinWithCode({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <JoinFlow initialCode={code} />;
}

export default function JoinCodePage({ params }: PageProps<"/majlis/join/[code]">) {
  return (
    <Suspense fallback={<MajlisLoading />}>
      <JoinWithCode params={params} />
    </Suspense>
  );
}
