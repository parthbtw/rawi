import type { Metadata } from "next";
import { ResultsScreen } from "./_parts/ResultsScreen";

export const metadata: Metadata = {
  title: "Rawi results",
  description:
    "How well Rawi and general speech models write down Emirati Arabic, with every number from the benchmark.",
};

export default function ResultsPage() {
  return <ResultsScreen />;
}
