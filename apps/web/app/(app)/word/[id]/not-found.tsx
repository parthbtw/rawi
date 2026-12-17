import { WordScreen } from "@/components/app/WordScreen";

// A link to a word that is not in the glossary gets Rawi's own page, in the
// app's language, in place of the framework's plain English one.
export default function WordNotFound() {
  return <WordScreen id={null} />;
}
