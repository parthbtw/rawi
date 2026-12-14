import { HomeScreen } from "@/components/app/HomeScreen";
import { asrUrl, savedCaptionsOnly } from "@/lib/app/config";

export default function HomePage() {
  return <HomeScreen asrUrl={asrUrl()} savedCaptions={savedCaptionsOnly()} />;
}
