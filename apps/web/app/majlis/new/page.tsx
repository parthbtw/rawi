import type { Metadata } from "next";
import { StartRoom } from "../_components/StartRoom";

export const metadata: Metadata = { title: "Start a Majlis" };

export default function NewMajlisPage() {
  return <StartRoom />;
}
