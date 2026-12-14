import { ClipScreen } from "@/components/app/ClipScreen";
import { asrUrl } from "@/lib/app/config";

export default function ClipPage() {
  return <ClipScreen asrUrl={asrUrl()} />;
}
