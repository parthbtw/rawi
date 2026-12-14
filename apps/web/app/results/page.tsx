import type { Metadata } from "next";
import result from "@/lib/study/result.json";
import { readAnswersFile } from "@/lib/study/transfer";
import { ResultsScreen } from "./_parts/ResultsScreen";

export const metadata: Metadata = {
  title: "Rawi results",
  description:
    "How well Rawi and general speech models write down Emirati Arabic, with every number from the benchmark, and the listener study.",
};

// The study result is read when the page is built. An unreadable file shows
// as an error on the page instead of a count.
export default function ResultsPage() {
  const read = readAnswersFile(JSON.stringify(result));
  return <ResultsScreen sessions={read.ok ? read.sessions : []} problem={read.ok ? null : read.problem} />;
}
