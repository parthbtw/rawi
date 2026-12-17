import type { Metadata } from "next";
import { CollectScreen } from "../_parts/CollectScreen";

export const metadata: Metadata = {
  title: "Join the study answers",
  description: "Reads the answers files of the listener study on this device and counts them.",
  robots: { index: false, follow: false },
};

export default function CollectPage() {
  return <CollectScreen />;
}
