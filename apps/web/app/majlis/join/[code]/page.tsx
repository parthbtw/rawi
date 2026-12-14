import type { Metadata } from "next";
import { Suspense } from "react";
import { JoinFlow } from "../../_components/JoinFlow";
import { MajlisLoading } from "../../_components/Loading";

// The address in a room's QR code: the code is filled in and the phone
// joins at once.

export const metadata: Metadata = { title: "Join a Majlis" };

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
