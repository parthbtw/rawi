import type { Metadata } from "next";
import { Suspense } from "react";
import { MajlisLoading } from "../../../_components/Loading";
import { PosterRoom } from "../../../_components/PosterRoom";

// The poster of one room, to print for a wall or a table: the QR code and
// the code that join the room. Opened from the host page, and of use only
// on the device that started the room, like the host page itself.

export const metadata: Metadata = {
  title: "Majlis poster",
  robots: { index: false, follow: false },
};

async function PosterWithRoom({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  return <PosterRoom roomId={roomId} />;
}

export default function MajlisPosterPage({ params }: PageProps<"/majlis/host/[roomId]/poster">) {
  return (
    <Suspense fallback={<MajlisLoading />}>
      <PosterWithRoom params={params} />
    </Suspense>
  );
}
