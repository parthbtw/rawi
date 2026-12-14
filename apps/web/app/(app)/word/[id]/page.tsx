import { notFound } from "next/navigation";
import { WordScreen } from "@/components/app/WordScreen";
import { GLOSSARY_TERMS, termById } from "@/lib/glossary/terms";

// Every heritage word has its own page, built ahead.
export function generateStaticParams() {
  return GLOSSARY_TERMS.map((term) => ({ id: term.id }));
}

export default async function WordPage({ params }: PageProps<"/word/[id]">) {
  const { id } = await params;
  const term = termById(decodeURIComponent(id));
  if (!term) notFound();
  return <WordScreen id={term.id} />;
}
