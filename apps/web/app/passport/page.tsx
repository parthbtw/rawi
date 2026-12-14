import type { Metadata } from "next";
import { PassportScreen } from "./PassportScreen";

export const metadata: Metadata = {
  title: "Word passport",
  description: "The Al Dhafra heritage words you heard in Rawi, kept on this phone, with where and when to meet them.",
};

export default function PassportPage() {
  return <PassportScreen />;
}
