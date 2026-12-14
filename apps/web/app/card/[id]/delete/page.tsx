import type { Metadata } from "next";
import { cache, Suspense } from "react";
import { en } from "@/i18n/strings.en";
import { cardHandlers } from "@/lib/voicecard/server";
import { DeleteCard, DeleteCardLoading } from "./DeleteCard";

// The owner's private page for deleting a card. The token is in the part
// of the address after #, which browsers never send to a server; only the
// delete request carries it, in its Authorization header.

export const metadata: Metadata = {
  title: en.voiceCard.deleteTitle,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const lookupCard = cache((id: string) => cardHandlers().findCard(id));

async function DeleteLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const lookup = await lookupCard(id);
  return <DeleteCard id={id} lookup={lookup} />;
}

export default function DeleteCardPage({ params }: PageProps<"/card/[id]/delete">) {
  return (
    <Suspense fallback={<DeleteCardLoading />}>
      <DeleteLoader params={params} />
    </Suspense>
  );
}
