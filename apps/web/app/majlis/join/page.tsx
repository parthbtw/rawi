import type { Metadata } from "next";
import { JoinFlow } from "../_components/JoinFlow";

export const metadata: Metadata = { title: "Join a Majlis" };

export default function JoinPage() {
  return <JoinFlow initialCode={null} />;
}
