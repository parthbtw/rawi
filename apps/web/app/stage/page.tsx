import type { Metadata } from "next";
import { StageStart } from "./_components/StageStart";

export const metadata: Metadata = {
  title: "Stage",
};

export default function StagePage() {
  return <StageStart />;
}
