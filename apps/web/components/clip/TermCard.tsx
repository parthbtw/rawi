import type { GlossaryTerm } from "@/lib/glossary/terms";

type TermCardProps = {
  term: GlossaryTerm;
  onClose: () => void;
};

// The explanation of one heritage term. Every sentence here is copied from
// packages/glossary/glossary.json. Nothing is written by a model.
export function TermCard({ term, onClose }: TermCardProps) {
  return (
    <aside
      dir="ltr"
      data-testid="term-card"
      aria-label={`About ${term.transliteration}`}
      className="my-2 border p-3 text-base font-normal"
    >
      <p className="font-bold">
        <span lang="ar" dir="rtl">
          {term.term}
        </span>{" "}
        ({term.transliteration})
      </p>
      <p data-testid="term-explanation">{term.explanation_en}</p>
      <p>{term.al_dhafra_connection}</p>
      {term.status !== "verified" && (
        <p className="text-sm">This explanation is still being checked.</p>
      )}
      <p className="text-sm">
        <a
          className="underline"
          href={term.source_url}
          target="_blank"
          rel="noreferrer noopener"
        >
          Source
        </a>
      </p>
      <button type="button" className="min-h-11 underline" onClick={onClose}>
        Close
      </button>
    </aside>
  );
}
