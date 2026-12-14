import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { en } from "@/i18n/strings.en";
import { originFrom } from "@/lib/voicecard/origin";
import { printIds } from "@/lib/voicecard/print";
import { cardHandlers } from "@/lib/voicecard/server";
import { PrintCards, PrintLoading } from "./PrintCards";

// Voice cards on an A4 sheet, each with its QR code, to print and cut out
// for a stall. /cards/print?ids=a,b prints those cards; without ids the
// page lists the cards made on this phone.

export const metadata: Metadata = {
  title: en.voiceCard.printTitle,
  robots: { index: false, follow: false },
};

async function PrintLoader({ searchParams }: { searchParams: PageProps<"/cards/print">["searchParams"] }) {
  const query = await searchParams;
  const ids = printIds(query.ids);
  const handlers = cardHandlers();
  const [lookups, list] = await Promise.all([Promise.all(ids.map((id) => handlers.findCard(id))), headers()]);
  const cards = lookups.flatMap((lookup) => (lookup.found ? [lookup.card] : []));
  const unavailable = lookups.some((lookup) => !lookup.found && lookup.reason !== "not_found");
  return (
    <PrintCards
      cards={cards}
      asked={ids.length}
      unavailable={unavailable}
      origin={originFrom((name) => list.get(name))}
    />
  );
}

export default function PrintPage({ searchParams }: PageProps<"/cards/print">) {
  return (
    <Suspense fallback={<PrintLoading />}>
      <PrintLoader searchParams={searchParams} />
    </Suspense>
  );
}
