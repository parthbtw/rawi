import glossary from "@rawi/glossary";

export type GlossaryTerm = {
  id: string;
  term: string;
  variants: string[];
  transliteration: string;
  explanation_en: string;
  category: string;
  al_dhafra_connection: string;
  source_url: string;
  status: string;
};

export const GLOSSARY_TERMS: GlossaryTerm[] = glossary.terms;

const TERMS_BY_ID = new Map(GLOSSARY_TERMS.map((term) => [term.id, term]));

export function termById(id: string): GlossaryTerm | undefined {
  return TERMS_BY_ID.get(id);
}
