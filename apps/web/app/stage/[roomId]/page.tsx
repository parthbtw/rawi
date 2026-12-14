import type { Metadata } from "next";
import { Suspense } from "react";
import { MajlisLoading } from "../../majlis/_components/Loading";
import { StageRoom } from "../_components/StageRoom";
import { stageLanguage } from "@/lib/majlis/stage";

// The big screen of one room, opened from the host page on the laptop that
// drives the projector.

export const metadata: Metadata = {
  title: "Stage",
  robots: { index: false, follow: false },
};

async function StageWithRoom({
  params,
  searchParams,
}: {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { roomId } = await params;
  const { lang } = await searchParams;
  return <StageRoom roomId={roomId} lang={stageLanguage(lang)} />;
}

export default function StageRoomPage({ params, searchParams }: PageProps<"/stage/[roomId]">) {
  return (
    <Suspense fallback={<MajlisLoading onDark />}>
      <StageWithRoom params={params} searchParams={searchParams} />
    </Suspense>
  );
}
