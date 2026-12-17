import type { Metadata } from "next";
import { headers } from "next/headers";
import { cache, Suspense } from "react";
import { en } from "@/i18n/strings.en";
import { originFrom } from "@/lib/voicecard/origin";
import { cardHandlers } from "@/lib/voicecard/server";
import { CardScreen, CardScreenLoading } from "./CardScreen";

// A Voice card's public page, where its QR code leads. It reads the card
// from the database (or the built-in examples) and never wakes the speech
// model. Cards are shared by link and QR code only, so search engines are
// asked to leave them out.

const lookupCard = cache((id: string) => cardHandlers().findCard(id));

// The address of this site as the visitor reached it, for the card's QR
// code and the WhatsApp message.
async function siteOrigin(): Promise<string> {
  const list = await headers();
  return originFrom((name) => list.get(name));
}

export async function generateMetadata({ params }: PageProps<"/card/[id]">): Promise<Metadata> {
  const { id } = await params;
  const lookup = await lookupCard(id);
  const title = lookup.found
    ? (lookup.card.kind === "stall" ? en.voiceCard.stallHeading : en.homeScreen.voiceCardLabel).replace(
        "{name}",
        lookup.card.example ? en.common.exampleComputerVoice : lookup.card.speaker_name,
      )
    : en.home.voiceCard;
  return { title, robots: { index: false, follow: false } };
}

async function CardLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [lookup, origin] = await Promise.all([lookupCard(id), siteOrigin()]);
  return <CardScreen lookup={lookup} origin={origin} />;
}

export default function CardPage({ params }: PageProps<"/card/[id]">) {
  return (
    <Suspense fallback={<CardScreenLoading />}>
      <CardLoader params={params} />
    </Suspense>
  );
}
