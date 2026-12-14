import { useSyncExternalStore } from "react";
import {
  getPassport,
  getServerPassport,
  subscribe,
  type Passport,
} from "@/lib/passport/store";

// The words collected on this phone. The server and the first render in the
// browser see an empty passport, then the stored words appear, so the page
// hydrates without a mismatch.
export function usePassport(): Passport {
  return useSyncExternalStore(subscribe, getPassport, getServerPassport);
}
