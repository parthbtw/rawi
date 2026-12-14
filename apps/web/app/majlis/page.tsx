import type { Metadata } from "next";
import { MajlisHome } from "./_components/MajlisHome";

export const metadata: Metadata = { title: "Majlis" };

export default function MajlisPage() {
  return <MajlisHome />;
}
