import { HomeScreen } from "@/components/app/HomeScreen";
import { asrUrl, samplesBaseUrl, savedCaptionsOnly } from "@/lib/app/config";

export default function HomePage() {
  return <HomeScreen asrUrl={asrUrl()} savedCaptions={savedCaptionsOnly()} samplesBaseUrl={samplesBaseUrl()} />;
}
